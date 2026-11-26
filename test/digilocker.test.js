import test from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
import { createAudit } from '../src/logging/audit.js';
import { createConsentService } from '../src/compliance/consent.js';
import { createDigilockerService } from '../src/integrations/digilocker/service.js';
import { mockDigilockerProvider, httpDigilockerProvider, dlConfigured, selectDigilockerProvider } from '../src/integrations/digilocker/provider.js';
import { createHttpClient } from '../src/integrations/http.js';
import { ProviderError } from '../src/integrations/status.js';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
const skip = !psqlAvailable() && 'psql/PostgreSQL not available';
const KEY = crypto.randomBytes(32), SKEY = crypto.randomBytes(32), qs = u => new URL(u).searchParams;
async function env(pOpts = {}, sOpts = {}) {
  const db = createTestDb(), audit = createAudit({ db, environment: 'test' }), consent = createConsentService({ db, audit });
  const mk = async (email, role = 'customer') => (await db.query(`INSERT INTO users(email,password_hash,role) VALUES($1,'h',$2) RETURNING id`, [email, role])).rows[0].id;
  const provider = mockDigilockerProvider(pOpts); let t = new Date('2026-11-12T10:00:00Z'); const clock = { set: d => { t = d; } };
  const svc = createDigilockerService({ db, audit, consent, provider, dataKey: KEY, subjectKey: SKEY, trustedIssuers: { GSTIN_CERT: ['in.gov.gstn'] }, now: () => t, ...sOpts });
  return { db, audit, consent, provider, svc, mk, clock };
}
const begin = async (svc, a) => { const s = await svc.start(a); return { ...s, state: qs(s.authorizeUrl).get('state'), challenge: qs(s.authorizeUrl).get('code_challenge') }; };
const evs = async (db, like) => (await db.query(`SELECT event_type, outcome, severity, error_code FROM audit_events WHERE event_type LIKE $1 ORDER BY id`, [like])).rows;

test('authorize URL carries PKCE S256 + random state; state and verifier are never stored in clear', { skip }, async () => {
  const { db, svc, mk, consent } = await env({ subjects: {} }); try {
    const u = await mk('a@x.com'); await consent.record({ userId: u, purpose: 'digilocker_authentication', status: 'granted' });
    const s = await begin(svc, { purpose: 'link', userId: u }); assert.ok(s.state.length >= 40); assert.equal(s.challenge.length, 43);
    const row = (await db.query('SELECT * FROM digilocker_transactions WHERE id=$1', [s.transactionId])).rows[0]; assert.equal(row.state_hash, crypto.createHash('sha256').update(s.state).digest('hex')); assert.ok(!JSON.stringify(row).includes(s.state));
    assert.equal(row.status, 'PENDING'); assert.equal(new Date(row.expires_at) - new Date('2026-11-12T10:00:00Z'), 600_000);
    const s2 = await begin(svc, { purpose: 'link', userId: u }); assert.notEqual(s2.state, s.state);
  } finally { db.drop(); }
});
test('start preconditions: consent per purpose, authentication, valid doc types', { skip }, async () => {
  const { db, svc, mk, consent } = await env({}); try {
    const u = await mk('a@x.com');
    await assert.rejects(() => svc.start({ purpose: 'link', userId: u }), { code: 'consent_required' }); await assert.rejects(() => svc.start({ purpose: 'link' }), { code: 'unauthenticated' });
    await consent.record({ userId: u, purpose: 'digilocker_authentication', status: 'granted' });
    await assert.rejects(() => svc.start({ purpose: 'documents', userId: u, docTypes: ['X'] }), { code: 'consent_required' }); // authentication consent is not document consent
    await consent.record({ userId: u, purpose: 'digilocker_document_retrieval', status: 'granted' });
    for (const d of [[], null, ["x'; drop"], new Array(11).fill('A')]) await assert.rejects(() => svc.start({ purpose: 'documents', userId: u, docTypes: d }), { code: 'invalid_doc_types' });
    await assert.rejects(() => svc.start({ purpose: 'nope' }), { code: 'invalid_purpose' }); await assert.rejects(() => svc.start({ purpose: 'login', userId: u }), { code: 'invalid_purpose' });
  } finally { db.drop(); }
});
test('link then login: success path, own session user only, replay refused, verifier reaches provider', { skip }, async () => {
  const { db, svc, mk, consent, provider } = await env({ subjects: { c1: { subject: 'dl-subject-1' }, c2: { subject: 'dl-subject-1' } } }); try {
    const u = await mk('a@x.com'); await consent.record({ userId: u, purpose: 'digilocker_authentication', status: 'granted' });
    const l = await begin(svc, { purpose: 'link', userId: u }); const r = await svc.callback({ state: l.state, code: 'c1' });
    assert.equal(r.status, 'VERIFIED'); assert.equal(r.userId, u); assert.equal(crypto.createHash('sha256').update(provider.lastVerifier()).digest('base64url'), l.challenge, 'PKCE verifier matches the challenge sent');
    assert.ok(await svc.linked(u)); assert.equal(db.sql(`select count(*) from digilocker_links where subject_hash like '%dl-subject%'`), '0', 'raw subject id not stored');
    await assert.rejects(() => svc.callback({ state: l.state, code: 'c1' }), { code: 'invalid_callback' });  // replay
    assert.ok((await evs(db, 'digilocker.callback_replay%')).length === 1); assert.equal(provider.revoked.length, 1, 'token discarded and revoked');
    const lg = await begin(svc, { purpose: 'login' }); const r2 = await svc.callback({ state: lg.state, code: 'c2' }); assert.equal(r2.status, 'VERIFIED'); assert.equal(r2.userId, u);
    assert.deepEqual((await evs(db, 'digilocker.login_succeeded')).length, 1);
  } finally { db.drop(); }
});
test('login never auto-creates or auto-links; staff and locked accounts cannot use it', { skip }, async () => {
  const { db, svc, mk, consent, clock } = await env({ subjects: { n: { subject: 'new-person' }, s: { subject: 'staff-person' }, l: { subject: 'locked-person' } } }); try {
    let x = await begin(svc, { purpose: 'login' }); let r = await svc.callback({ state: x.state, code: 'n' }); assert.equal(r.status, 'FAILED'); assert.equal(r.reason, 'not_linked'); assert.equal(Number(db.sql('select count(*) from users')), 0);
    const staff = await mk('st@x.com', 'super_admin'), locked = await mk('lk@x.com');
    for (const [uid, code] of [[staff, 's'], [locked, 'l']]) { await consent.record({ userId: uid, purpose: 'digilocker_authentication', status: 'granted' }); const lk = await begin(svc, { purpose: 'link', userId: uid }); assert.equal((await svc.callback({ state: lk.state, code })).status, 'VERIFIED'); }
    db.sql(`update users set locked_until = '2027-01-01' where id='${locked}'`);
    for (const code of ['s', 'l']) { x = await begin(svc, { purpose: 'login' }); r = await svc.callback({ state: x.state, code }); assert.equal(r.status, 'FAILED'); assert.equal(r.reason, 'not_permitted'); assert.equal(r.userId, undefined); }
  } finally { db.drop(); }
});
test('account-link conflicts: same DigiLocker identity on two accounts, and one account with two identities', { skip }, async () => {
  const { db, svc, mk, consent } = await env({ subjects: { a: { subject: 'S1' }, b: { subject: 'S1' }, c: { subject: 'S2' } } }); try {
    const u1 = await mk('1@x.com'), u2 = await mk('2@x.com'); for (const u of [u1, u2]) await consent.record({ userId: u, purpose: 'digilocker_authentication', status: 'granted' });
    let s = await begin(svc, { purpose: 'link', userId: u1 }); assert.equal((await svc.callback({ state: s.state, code: 'a' })).status, 'VERIFIED');
    s = await begin(svc, { purpose: 'link', userId: u2 }); let r = await svc.callback({ state: s.state, code: 'b' }); assert.equal(r.status, 'FAILED'); assert.equal(r.reason, 'conflict');
    s = await begin(svc, { purpose: 'link', userId: u1 }); r = await svc.callback({ state: s.state, code: 'c' }); assert.equal(r.reason, 'conflict');
    assert.equal(Number(db.sql('select count(*) from digilocker_links')), 1); assert.equal((await evs(db, 'digilocker.account_link_conflict')).length, 2);
  } finally { db.drop(); }
});
test('invalid state, unknown state, expired transaction, bad code, consent denied, provider outage', { skip }, async () => {
  const { db, svc, mk, consent, clock, provider } = await env({ subjects: { ok: { subject: 'S' } } }); try {
    const u = await mk('a@x.com'); await consent.record({ userId: u, purpose: 'digilocker_authentication', status: 'granted' });
    for (const st of [undefined, '', 'short', 'x'.repeat(200), crypto.randomBytes(32).toString('base64url')]) await assert.rejects(() => svc.callback({ state: st, code: 'ok' }), { code: 'invalid_callback' });
    let s = await begin(svc, { purpose: 'link', userId: u }); clock.set(new Date('2026-11-12T10:11:00Z')); await assert.rejects(() => svc.callback({ state: s.state, code: 'ok' }), { code: 'invalid_callback' });
    assert.equal(db.sql(`select status from digilocker_transactions where id='${s.transactionId}'`), 'EXPIRED'); clock.set(new Date('2026-11-12T10:12:00Z'));
    s = await begin(svc, { purpose: 'link', userId: u }); let r = await svc.callback({ state: s.state, code: 'expired-or-wrong' }); assert.equal(r.status, 'FAILED'); assert.equal(r.transaction.errorCode, 'code_invalid_or_expired');
    s = await begin(svc, { purpose: 'link', userId: u }); r = await svc.callback({ state: s.state, error: 'access_denied' }); assert.equal(r.status, 'CANCELLED'); assert.equal((await consent.latest(u, 'digilocker_authentication')).status, 'declined'); await assert.rejects(() => svc.start({ purpose: 'link', userId: u }), { code: 'consent_required' });
    await consent.record({ userId: u, purpose: 'digilocker_authentication', status: 'granted' }); // the decline above must have blocked new starts until the user grants again
    s = await begin(svc, { purpose: 'link', userId: u }); const orig = provider.exchangeCode; provider.exchangeCode = async () => { throw new ProviderError('timeout', { retryable: true }); }; r = await svc.callback({ state: s.state, code: 'ok' }); provider.exchangeCode = orig;
    assert.equal(r.status, 'FAILED'); assert.equal(r.transaction.errorCode, 'provider_unavailable'); assert.ok(!(await svc.linked(u)));
  } finally { db.drop(); }
});
test('nonce mismatch from the provider fails the transaction', { skip }, async () => {
  const { db, svc, mk, consent } = await env({ subjects: { ok: { subject: 'S', nonce: 'attacker-nonce' } } }); try {
    const u = await mk('a@x.com'); await consent.record({ userId: u, purpose: 'digilocker_authentication', status: 'granted' }); const s = await begin(svc, { purpose: 'link', userId: u });
    const r = await svc.callback({ state: s.state, code: 'ok' }); assert.equal(r.status, 'FAILED'); assert.equal(r.transaction.errorCode, 'nonce_mismatch'); assert.ok(!(await svc.linked(u))); assert.equal((await evs(db, 'digilocker.nonce_mismatch'))[0].severity, 'error');
  } finally { db.drop(); }
});
test('document retrieval: consent-based, identity must be the linked one, metadata only, issuer policy, partial failure', { skip }, async () => {
  const docs = { list: [{ docType: 'GSTIN_CERT', uri: 'u1', issuerId: 'in.gov.gstn', issuerName: 'GSTN' }, { docType: 'GSTIN_CERT', uri: 'u2', issuerId: 'evil.example', issuerName: 'Fake' }, { docType: 'OTHER', uri: 'u3', issuerId: 'x' }, { docType: 'UDYAM', uri: 'u4', issuerId: 'in.gov.udyam' }],
    files: { u1: '%PDF-gst', u2: '%PDF-fake', u4: new ProviderError('document_unavailable') } };
  const { db, svc, mk, consent, provider } = await env({ subjects: { l: { subject: 'S1' }, d: { subject: 'S1' }, o: { subject: 'S-other' } }, docs }); try {
    const u = await mk('a@x.com'), other = await mk('o@x.com'); for (const p of ['digilocker_authentication', 'digilocker_document_retrieval']) await consent.record({ userId: u, purpose: p, status: 'granted' });
    let s = await begin(svc, { purpose: 'link', userId: u }); await svc.callback({ state: s.state, code: 'l' });
    s = await begin(svc, { purpose: 'documents', userId: u, docTypes: ['GSTIN_CERT', 'UDYAM'] }); const r = await svc.callback({ state: s.state, code: 'd' });
    assert.equal(r.status, 'REQUIRES_MANUAL_REVIEW'); const by = Object.fromEntries(r.documents.map(d => [d.docType + ':' + d.issuerId, d]));
    assert.equal(by['GSTIN_CERT:in.gov.gstn'].status, 'VERIFIED'); assert.equal(by['GSTIN_CERT:evil.example'].status, 'REQUIRES_MANUAL_REVIEW'); assert.equal(by['GSTIN_CERT:evil.example'].failureCode, 'issuer_not_trusted'); assert.equal(by['UDYAM:in.gov.udyam'].status, 'FAILED');
    assert.equal(r.documents.length, 3, 'unrequested doc type OTHER is not fetched');
    const rows = (await db.query('SELECT * FROM digital_documents WHERE user_id=$1', [u])).rows; assert.ok(rows.every(x => !('content' in x))); assert.equal(rows.find(x => x.issuer_id === 'in.gov.gstn').doc_sha256, crypto.createHash('sha256').update('%PDF-gst').digest('hex'));
    assert.ok(rows.every(x => x.retention_until)); assert.ok((await evs(db, 'digilocker.document_%')).length >= 6);
    // someone else's DigiLocker identity cannot pull documents into this account
    await consent.record({ userId: other, purpose: 'digilocker_document_retrieval', status: 'granted' }); s = await begin(svc, { purpose: 'documents', userId: other, docTypes: ['GSTIN_CERT'] });
    const x = await svc.callback({ state: s.state, code: 'o' }); assert.equal(x.status, 'FAILED'); assert.equal(Number(db.sql(`select count(*) from digital_documents where user_id='${other}'`)), 0);
  } finally { db.drop(); }
});
test('withdrawing authentication consent revokes the link and blocks login; document consent withdrawal blocks new requests', { skip }, async () => {
  const { db, svc, mk, consent } = await env({ subjects: { a: { subject: 'S1' }, b: { subject: 'S1' } }, docs: { list: [], files: {} } }); try {
    const u = await mk('a@x.com'); for (const p of ['digilocker_authentication', 'digilocker_document_retrieval']) await consent.record({ userId: u, purpose: p, status: 'granted' });
    let s = await begin(svc, { purpose: 'link', userId: u }); await svc.callback({ state: s.state, code: 'a' });
    await svc.withdraw({ userId: u, purpose: 'digilocker_document_retrieval' }); await assert.rejects(() => svc.start({ purpose: 'documents', userId: u, docTypes: ['X'] }), { code: 'consent_required' });
    await assert.rejects(() => svc.withdraw({ userId: u, purpose: 'digilocker_document_retrieval' }), { code: 'nothing_to_withdraw' });
    await svc.withdraw({ userId: u, purpose: 'digilocker_authentication' }); assert.ok(!(await svc.linked(u)));
    s = await begin(svc, { purpose: 'login' }); assert.equal((await svc.callback({ state: s.state, code: 'b' })).reason, 'not_linked');
    assert.equal(Number(db.sql('select count(*) from consent_records')), 4, 'history is kept as new rows'); assert.throws(() => db.sql(`update consent_records set status='granted'`), /insert-only/);
  } finally { db.drop(); }
});
test('configuration & HTTP adapter: unconfigured is disabled, mock blocked in production, tokens parsed strictly', async () => {
  assert.equal(selectDigilockerProvider({ env: 'production', cfg: {}, http: null }).enabled, false); assert.throws(() => selectDigilockerProvider({ env: 'production', cfg: { provider: 'mock' } }), /not allowed in production/);
  const cfg = { authorizeUrl: 'https://auth.example.test/authorize', tokenUrl: 'https://auth.example.test/token', userinfoUrl: 'https://api.example.test/me', clientId: 'cid', clientSecret: 'csec', redirectUri: 'https://app.example.test/cb', scope: 'openid', map: { subject: 'sub' } };
  assert.ok(dlConfigured(cfg)); const calls = [];
  const http = createHttpClient({ name: 'd', allowedHosts: ['auth.example.test', 'api.example.test'], retries: 0, fetchImpl: async (u, o) => { calls.push({ u, o }); return u.endsWith('/token') ? { status: 200, headers: new Map(), text: async () => JSON.stringify({ access_token: 'AT', expires_in: 60 }) } : { status: 200, headers: new Map(), text: async () => JSON.stringify({ sub: 'abc' }) }; } });
  const p = httpDigilockerProvider({ http, cfg }); const url = new URL(p.buildAuthorizeUrl({ state: 's'.repeat(30), nonce: 'n', codeChallenge: 'ch' }));
  assert.equal(url.searchParams.get('redirect_uri'), cfg.redirectUri); assert.equal(url.searchParams.get('code_challenge_method'), 'S256'); assert.equal(url.searchParams.get('response_type'), 'code');
  const t = await p.exchangeCode({ code: 'c', codeVerifier: 'v' }); assert.equal(t.accessToken, 'AT'); const body = new URLSearchParams(calls[0].o.body); assert.equal(body.get('code_verifier'), 'v'); assert.equal(body.get('redirect_uri'), cfg.redirectUri); assert.equal(calls[0].o.method, 'POST');
  assert.equal((await p.fetchSubject({ accessToken: 'AT' })).subject, 'abc'); assert.equal(calls[1].o.headers.Authorization, 'Bearer AT');
  assert.throws(() => httpDigilockerProvider({ http, cfg: {} }).buildAuthorizeUrl({}), { code: 'provider_not_configured' });
  const bad = httpDigilockerProvider({ cfg, http: createHttpClient({ name: 'b', allowedHosts: ['auth.example.test'], fetchImpl: async () => ({ status: 200, headers: new Map(), text: async () => '{"nope":1}' }) }) });
  await assert.rejects(() => bad.exchangeCode({ code: 'c', codeVerifier: 'v' }), { code: 'malformed_response' });
});
