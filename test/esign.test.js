import test from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
import { createAudit } from '../src/logging/audit.js';
import { createConsentService } from '../src/compliance/consent.js';
import { createEsignService } from '../src/integrations/esign/service.js';
import { mockEsignProvider, httpEsignProvider, esignConfigured, selectEsignProvider } from '../src/integrations/esign/provider.js';
import { fakeSignedPdf, inspectSignedPdf } from '../src/integrations/esign/pdf.js';
import { createHttpClient } from '../src/integrations/http.js';
import { ProviderError } from '../src/integrations/status.js';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
const skip = !psqlAvailable() && 'psql/PostgreSQL not available';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
async function env(verifier = undefined, o = {}) {
  const db = createTestDb(), audit = createAudit({ db, environment: 'test' }), consent = createConsentService({ db, audit }), provider = mockEsignProvider();
  const mem = new Map(); const files = { put: async b => { const k = crypto.randomUUID(); mem.set(k, Buffer.from(b)); return k; }, get: async k => mem.get(k), scan: async () => 'not_scanned' };
  let t = new Date('2026-11-13T08:00:00Z'), clock = { set: d => { t = d; } };
  const svc = createEsignService({ db, audit, consent, provider, files, signatureVerifier: verifier, now: () => t, ...o });
  const mk = async (e, role = 'customer') => (await db.query(`INSERT INTO users(email,password_hash,role) VALUES($1,'h',$2) RETURNING id`, [e, role])).rows[0].id;
  const u = await mk('c@x.com'), staff = await mk('s@x.com', 'super_admin'); const ag = await svc.createAgreement({ kind: 'service', userId: u, title: 'Service Agreement 2026', pdf: PDF, createdBy: staff });
  const send = async (eventId, ref, outcome) => { const raw = provider.body(eventId, ref, outcome); return svc.callback({ headers: provider.headersFor(raw), rawBody: raw }); };
  return { db, audit, consent, provider, svc, files: mem, mk, u, staff, ag, send, clock };
}
const okVerifier = async () => ({ ok: true, chainOk: true, signerSubject: 'CN=Test Signer', certSerial: '01AB', signedAt: '2026-11-13T08:05:00Z' });
const evs = async (db, like) => (await db.query(`SELECT event_type, severity, outcome, error_code FROM audit_events WHERE event_type LIKE $1 ORDER BY id`, [like])).rows;

test('structural PDF checks: intact original, signature range, tampering, appended data, non-PDF', () => {
  const s = fakeSignedPdf(PDF); const i = inspectSignedPdf(s, PDF); assert.ok(i.isPdf && i.originalIntact && i.byteRangeOk && i.contentsPresent && i.signatures === 1 && !i.problems.length);
  assert.ok(inspectSignedPdf(fakeSignedPdf(PDF, { tamperOriginal: true }), PDF).problems.includes('original_content_changed'));
  assert.ok(inspectSignedPdf(Buffer.concat([s, Buffer.from('x')]), PDF).problems.includes('byte_range_does_not_cover_file'));
  assert.ok(inspectSignedPdf(Buffer.from('hello'), PDF).problems.includes('not_a_pdf')); assert.ok(inspectSignedPdf(Buffer.concat([PDF, Buffer.from('more')]), PDF).problems.includes('no_signature_found'));
  assert.ok(inspectSignedPdf(fakeSignedPdf(PDF, { contentsHex: '' }), PDF).problems.includes('empty_or_malformed_contents'));
});
test('agreement creation: validates input, hashes and stores privately, audits the hash', { skip }, async () => {
  const { db, svc, u, staff, ag, files } = await env(); try {
    assert.equal(ag.sha256, sha(PDF)); assert.equal(ag.status, 'final'); assert.equal(files.size, 1);
    for (const bad of [Buffer.from('not a pdf at all'), Buffer.alloc(0), 'str']) await assert.rejects(() => svc.createAgreement({ kind: 'service', userId: u, title: 'Valid title', pdf: bad, createdBy: staff }), { code: 'invalid_pdf' });
    await assert.rejects(() => svc.createAgreement({ kind: 'bogus', userId: u, title: 'Valid title', pdf: PDF, createdBy: staff }), { code: 'invalid_kind' });
    assert.equal((await evs(db, 'esign.document_hash_generated')).length, 1);
  } finally { db.drop(); }
});
test('happy path: consent -> initiate -> authentic callback -> fetch -> verify -> signed; VERIFIED only with a real verifier', { skip }, async () => {
  const { db, svc, provider, u, ag, send } = await env(okVerifier); try {
    await assert.rejects(() => svc.start({ agreementId: ag.id, userId: u, consentAccepted: false }), { code: 'consent_required' });
    const s = await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); assert.match(s.redirectUrl, /^https:\/\/esp\.example\.test\/sign\//); assert.equal(provider.initiated[0].documentSha256, ag.sha256);
    assert.equal(db.sql(`select status from agreements where id='${ag.id}'`), 'signing'); assert.equal(db.sql(`select count(*) from consent_records where purpose='esign' and status='granted'`), '1');
    await assert.rejects(() => svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }), { code: 'signing_in_progress' });
    provider.sign(provider.initiated[0].ref, fakeSignedPdf(PDF)); const r = await send('evt-1', provider.initiated[0].ref, 'signed');
    assert.equal(r.status, 'VERIFIED'); assert.equal(db.sql(`select status from agreements where id='${ag.id}'`), 'signed');
    const sd = (await db.query('SELECT * FROM signed_documents')).rows[0]; assert.equal(sd.verification_status, 'VERIFIED'); assert.equal(sd.signature_checked, true); assert.equal(sd.signer_subject, 'CN=Test Signer');
    const t = (await evs(db, 'esign.%')).map(x => x.event_type); for (const need of ['esign.request_created', 'esign.consent_obtained', 'esign.initiated', 'esign.signed_document_retrieved', 'esign.signature_verification_completed', 'esign.signing_successful']) assert.ok(t.includes(need), need);
    assert.equal((await svc.listOwn(u))[0].status, 'signed');
  } finally { db.drop(); }
});
test('callback authenticity: bad/missing signature rejected, nothing recorded, security event written', { skip }, async () => {
  const { db, svc, provider, u, ag } = await env(okVerifier); try {
    await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); const ref = provider.initiated[0].ref; const raw = provider.body('evt-x', ref, 'signed');
    await assert.rejects(() => svc.callback({ headers: {}, rawBody: raw }), { code: 'invalid_callback', http: 401 });
    await assert.rejects(() => svc.callback({ headers: { 'x-signature': 'deadbeef' }, rawBody: raw }), { code: 'invalid_callback' });
    await assert.rejects(() => svc.callback({ headers: provider.headersFor(Buffer.from('other body')), rawBody: raw }), { code: 'invalid_callback' }); // signature of a different body
    assert.equal(Number(db.sql('select count(*) from esign_callbacks')), 0); assert.equal(db.sql(`select status from esign_requests`), 'PENDING'); assert.equal((await evs(db, 'esign.callback_validation_failed')).length, 3);
  } finally { db.drop(); }
});
test('duplicate callback is idempotent; late callback after completion changes nothing; unknown transaction ignored', { skip }, async () => {
  const { db, svc, provider, u, ag, send } = await env(okVerifier); try {
    await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); const ref = provider.initiated[0].ref; provider.sign(ref, fakeSignedPdf(PDF));
    assert.equal((await send('evt-1', ref, 'signed')).status, 'VERIFIED'); assert.equal((await send('evt-1', ref, 'signed')).duplicate, true);
    assert.equal((await send('evt-2', ref, 'cancelled')).already, true); assert.equal(db.sql(`select status from esign_requests`), 'VERIFIED'); assert.equal(Number(db.sql('select count(*) from signed_documents')), 1);
    assert.equal((await send('evt-3', 'esp-unknown', 'signed')).ignored, true);
  } finally { db.drop(); }
});
test('cancel, OTP failure, generic failure, expiry: each ends in the right status and re-opens the agreement', { skip }, async () => {
  for (const [outcome, status, code] of [['cancelled', 'CANCELLED', 'user_cancelled'], ['otp_failed', 'FAILED', 'otp_failed'], ['failed', 'FAILED', 'signing_failed']]) {
    const { db, svc, provider, u, ag, send } = await env(okVerifier); try { await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); const r = await send('e1', provider.initiated[0].ref, outcome); assert.equal(r.status, status);
      assert.equal(db.sql(`select error_code from esign_requests`), code); assert.equal(db.sql(`select status from agreements where id='${ag.id}'`), 'final'); await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); } finally { db.drop(); }
  }
  const e = await env(okVerifier); try {
    await e.svc.start({ agreementId: e.ag.id, userId: e.u, consentAccepted: true }); e.clock.set(new Date('2026-11-14T08:00:01Z')); assert.equal((await e.send('e9', e.provider.initiated[0].ref, 'signed')).status, 'EXPIRED');
    assert.equal(e.db.sql(`select count(*) from signed_documents`), '0'); assert.equal(e.db.sql(`select status from agreements where id='${e.ag.id}'`), 'final');
  } finally { e.db.drop(); }
  const f = await env(okVerifier); try { await f.svc.start({ agreementId: f.ag.id, userId: f.u, consentAccepted: true }); f.clock.set(new Date('2026-11-15T00:00:00Z')); assert.equal(await f.svc.expireStale(), 1); assert.equal(f.db.sql(`select status from agreements`), 'final'); } finally { f.db.drop(); }
  const g = await env(okVerifier); try { const s = await g.svc.start({ agreementId: g.ag.id, userId: g.u, consentAccepted: true }); const other = await g.mk('o@x.com');
    await assert.rejects(() => g.svc.cancel({ userId: other, requestId: s.request.id }), { code: 'not_found' }); assert.equal((await g.svc.cancel({ userId: g.u, requestId: s.request.id })).status, 'CANCELLED'); } finally { g.db.drop(); }
});
test('tampered document, appended data, invalid PDF, bad signature and bad certificate are all FAILED and never mark the agreement signed', { skip }, async () => {
  const cases = [['tampered', () => fakeSignedPdf(PDF, { tamperOriginal: true }), okVerifier, 'document_tampered'], ['appended', () => Buffer.concat([fakeSignedPdf(PDF), Buffer.from('x')]), okVerifier, 'invalid_signature_structure'],
    ['not pdf', () => Buffer.from('<html>no</html>'), okVerifier, 'invalid_pdf'], ['unsigned pdf', () => PDF, okVerifier, 'invalid_signature_structure'],
    ['bad signature', () => fakeSignedPdf(PDF), async () => ({ ok: false, reason: 'invalid_signature' }), 'invalid_signature'], ['bad certificate', () => fakeSignedPdf(PDF), async () => ({ ok: false, reason: 'invalid_certificate' }), 'invalid_certificate'],
    ['chain not ok', () => fakeSignedPdf(PDF), async () => ({ ok: true, chainOk: false }), 'invalid_certificate']];
  for (const [name, mkPdf, verifier, code] of cases) {
    const { db, svc, provider, u, ag, send } = await env(verifier); try { await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); provider.sign(provider.initiated[0].ref, mkPdf()); const r = await send('e1', provider.initiated[0].ref, 'signed');
      assert.equal(r.status, 'FAILED', name); assert.equal(r.errorCode, code, name); assert.notEqual(db.sql(`select status from agreements where id='${ag.id}'`), 'signed', name);
      assert.equal(Number(db.sql(`select count(*) from signed_documents where verification_status='VERIFIED'`)), 0, name);
      if (code === 'document_tampered') assert.equal((await evs(db, 'esign.document_integrity_mismatch'))[0].severity, 'critical'); } finally { db.drop(); }
  }
});
test('no signature verifier wired, verifier crash, or fetch failure -> REQUIRES_MANUAL_REVIEW (never VERIFIED); staff decision needs a note and is audited', { skip }, async () => {
  for (const [verifier, fetchErr, code] of [[null, null, 'signature_verifier_not_configured'], [async () => { throw new Error('boom'); }, null, 'verifier_error'], [okVerifier, new ProviderError('timeout', { retryable: true }), 'timeout']]) {
    const { db, svc, provider, u, ag, send, staff } = await env(verifier ?? undefined); try {
      await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); const ref = provider.initiated[0].ref; provider.sign(ref, fakeSignedPdf(PDF)); provider.failFetch = fetchErr;
      const r = await send('e1', ref, 'signed'); assert.equal(r.status, 'REQUIRES_MANUAL_REVIEW'); assert.equal(r.errorCode, code); assert.equal(db.sql(`select status from agreements`), 'signing');
      assert.equal((await svc.reviewQueue()).length, 1); const rid = (await svc.reviewQueue())[0].id;
      if (!fetchErr) { // a reviewer must be able to read the unverified signed copy; the customer must not get it through this path
        const doc = await svc.getDocument({ agreementId: ag.id, which: 'review', actor: { id: staff, role: 'super_admin' }, staffAllowed: true }); assert.ok(doc.buf.length > 0); assert.match(doc.name, /UNVERIFIED/);
        await assert.rejects(() => svc.getDocument({ agreementId: ag.id, which: 'review', actor: { id: u, role: 'customer' }, staffAllowed: false }), { code: 'not_found' });
        await assert.rejects(() => svc.getDocument({ agreementId: ag.id, which: 'signed', actor: { id: u, role: 'customer' }, staffAllowed: false }), { code: 'not_found' }); }
      await assert.rejects(() => svc.manualReview({ requestId: rid, reviewerId: staff, decision: 'approve', note: '' }), { code: 'note_required' });
      if (fetchErr) { await assert.rejects(() => svc.manualReview({ requestId: rid, reviewerId: staff, decision: 'approve', note: 'looked at it' }), { code: 'no_signed_document' }); continue; }
      assert.equal((await svc.manualReview({ requestId: rid, reviewerId: staff, decision: 'approve', note: 'Verified externally in Adobe' })).status, 'VERIFIED'); assert.equal(db.sql(`select status from agreements`), 'signed');
      assert.equal(db.sql(`select signature_checked from signed_documents`), 'f', 'a manual approval does not claim the signature was checked by the system');
      assert.equal((await evs(db, 'esign.manual_approved')).length, 1); await assert.rejects(() => svc.manualReview({ requestId: rid, reviewerId: staff, decision: 'reject', note: 'second time' }), { code: 'not_in_review' });
    } finally { db.drop(); }
  }
});
test('provider failure at initiation: request FAILED, agreement re-opened, retryable vs not', { skip }, async () => {
  for (const [exc, code] of [[new ProviderError('timeout', { retryable: true }), 'provider_unavailable'], [new ProviderError('provider_auth_failed'), 'signing_unavailable']]) {
    const { db, svc, provider, u, ag } = await env(okVerifier); try { provider.failInitiate = exc; await assert.rejects(() => svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }), { code, http: 502 });
      assert.equal(db.sql(`select status from agreements`), 'final'); assert.equal(db.sql(`select status from esign_requests`), 'FAILED'); provider.failInitiate = null; await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); } finally { db.drop(); }
  }
});
test('stored original changed after hashing: signing refused with a critical event', { skip }, async () => {
  const { db, svc, u, ag, files } = await env(okVerifier); try {
    const key = db.sql(`select file_id from agreements where id='${ag.id}'`); files.set(key, Buffer.concat([PDF, Buffer.from('edited')]));
    await assert.rejects(() => svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }), { code: 'document_integrity_failure' }); assert.equal((await evs(db, 'esign.document_integrity_mismatch'))[0].severity, 'critical'); assert.equal(Number(db.sql('select count(*) from esign_requests')), 0);
  } finally { db.drop(); }
});
test('document access: owner or authorised staff only, audited, integrity re-checked; foreign users get 404', { skip }, async () => {
  const { db, svc, provider, u, ag, send, mk, staff, files } = await env(okVerifier); try {
    await svc.start({ agreementId: ag.id, userId: u, consentAccepted: true }); const ref = provider.initiated[0].ref; provider.sign(ref, fakeSignedPdf(PDF)); await send('e1', ref, 'signed');
    const other = await mk('o@x.com'); await assert.rejects(() => svc.getDocument({ agreementId: ag.id, actor: { id: other, role: 'customer' } }), { code: 'not_found', http: 404 });
    assert.ok((await evs(db, 'esign.document_access_denied')).length === 1);
    const own = await svc.getDocument({ agreementId: ag.id, actor: { id: u }, which: 'signed' }); assert.ok(own.buf.length > PDF.length); assert.match(own.name, /signed\.pdf$/);
    await svc.getDocument({ agreementId: ag.id, actor: { id: staff }, staffAllowed: true }); assert.equal((await evs(db, 'esign.document_downloaded')).length, 2);
    files.set(db.sql(`select file_id from agreements where id='${ag.id}'`), Buffer.from('%PDF-swapped')); await assert.rejects(() => svc.getDocument({ agreementId: ag.id, actor: { id: u } }), { code: 'document_integrity_failure' });
  } finally { db.drop(); }
});
test('HTTP adapter: configuration gate, redirect host allowlist, HMAC callback verification with timestamp window, mock blocked in production', async () => {
  const cfg = { providerName: 'esp', baseUrl: 'https://esp.example.test', initiatePath: '/v1/sign', fetchSignedPathTemplate: '/v1/doc/{providerRef}', apiKey: 'K', callbackSecret: 'S3CRET', callbackUrl: 'https://app.example.test/api/v1/esign/callback', redirectHosts: ['sign.example.test'],
    initiateBodyTemplate: '{"ref":"{requestId}","hash":"{documentSha256}","cb":"{callbackUrl}","nested":{"n":"{nonce}"}}', map: { providerRef: 'id', redirectUrl: 'url' }, callbackMap: { eventId: 'e', providerRef: 'r', outcome: 's', outcomeValues: { signed: 'OK', cancelled: 'CX' } },
    callbackSignatureHeader: 'X-Sig', callbackTimestampHeader: 'X-Ts', callbackToleranceSeconds: 60 };
  assert.ok(esignConfigured(cfg)); assert.ok(!esignConfigured({ ...cfg, callbackSecret: '' })); assert.equal(selectEsignProvider({ env: 'production', cfg: {}, http: null }).enabled, false); assert.throws(() => selectEsignProvider({ env: 'production', cfg: { provider: 'mock' } }), /not allowed in production/);
  const sent = []; const resp = { value: { id: 'R1', url: 'https://sign.example.test/s/R1' } };
  const http = createHttpClient({ name: 'e', allowedHosts: ['esp.example.test'], retries: 0, fetchImpl: async (u, o) => { sent.push({ u, o }); return u.includes('/doc/') ? { status: 200, headers: new Map(), arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer } : { status: 200, headers: new Map(), text: async () => JSON.stringify(resp.value) }; } });
  let clock = 1_800_000_000_000; const p = httpEsignProvider({ http, cfg, now: () => clock });
  const i = await p.initiate({ requestId: 'rq1', agreementId: 'a1', documentSha256: 'h'.repeat(64), nonce: 'n1' }); assert.equal(i.providerRef, 'R1'); const body = JSON.parse(sent[0].o.body); assert.deepEqual(body, { ref: 'rq1', hash: 'h'.repeat(64), cb: cfg.callbackUrl, nested: { n: 'n1' } }); assert.equal(sent[0].o.headers.Authorization, 'K');
  resp.value = { id: 'R2', url: 'https://evil.test/phish' }; await assert.rejects(() => p.initiate({ requestId: 'x', agreementId: 'a', documentSha256: 'h', nonce: 'n' }), { code: 'redirect_host_not_allowed' });
  resp.value = { id: 'R3', url: 'http://sign.example.test/plain' }; await assert.rejects(() => p.initiate({ requestId: 'x', agreementId: 'a', documentSha256: 'h', nonce: 'n' }), { code: 'redirect_host_not_allowed' });
  resp.value = { nope: 1 }; await assert.rejects(() => p.initiate({ requestId: 'x', agreementId: 'a', documentSha256: 'h', nonce: 'n' }), { code: 'malformed_response' });
  const raw = Buffer.from(JSON.stringify({ e: 'ev1', r: 'R1', s: 'OK' })), sig = crypto.createHmac('sha256', 'S3CRET').update(raw).digest('hex'), ts = String(clock / 1000);
  assert.deepEqual(p.verifyCallback({ headers: { 'x-sig': sig, 'x-ts': ts }, rawBody: raw }), { valid: true, eventId: 'ev1', providerRef: 'R1', outcome: 'signed' });
  assert.equal(p.verifyCallback({ headers: { 'x-sig': sig, 'x-ts': String(clock / 1000 - 600) }, rawBody: raw }).reason, 'stale_or_missing_timestamp'); assert.equal(p.verifyCallback({ headers: { 'x-sig': sig }, rawBody: raw }).reason, 'stale_or_missing_timestamp');
  assert.equal(p.verifyCallback({ headers: { 'x-sig': sig.replace(/.$/, '0'), 'x-ts': ts }, rawBody: raw }).reason, 'bad_signature'); assert.equal(p.verifyCallback({ headers: { 'x-ts': ts }, rawBody: raw }).reason, 'missing_signature');
  const raw2 = Buffer.from('not json'); assert.equal(p.verifyCallback({ headers: { 'x-sig': crypto.createHmac('sha256', 'S3CRET').update(raw2).digest('hex'), 'x-ts': ts }, rawBody: raw2 }).reason, 'malformed_body');
  assert.equal((await p.fetchSigned({ providerRef: 'R1' })).bytes.toString(), '%PDF'); assert.ok(sent.at(-1).u.endsWith('/v1/doc/R1'));
});
