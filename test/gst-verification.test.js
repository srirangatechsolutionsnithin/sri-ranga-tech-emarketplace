import test from 'node:test'; import assert from 'node:assert/strict';
import { createAudit } from '../src/logging/audit.js';
import { createGstService, nameMatches, normName } from '../src/integrations/gst/service.js';
import { mockGstProvider, httpGstProvider, gstConfigured, selectGstProvider } from '../src/integrations/gst/provider.js';
import { createHttpClient } from '../src/integrations/http.js';
import { ProviderError } from '../src/integrations/status.js';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
const skip = !psqlAvailable() && 'psql/PostgreSQL not available';
const G = '29AVWPN4693B1ZW';
const ACTIVE = { legalName: 'SRI RANGA TECH SOLUTIONS', tradeName: 'Sri Ranga Tech', registrationStatus: 'Active', constitution: 'Proprietorship', registrationDate: '2025-12-10', principalPlace: 'Bengaluru', jurisdiction: 'State' };
async function env(table, o = {}) {
  const db = createTestDb(); const audit = createAudit({ db, environment: 'test' });
  const uid = (await db.query(`INSERT INTO users(email,password_hash,organisation) VALUES('c@x.com','h','Sri Ranga Tech Solutions Pvt Ltd') RETURNING id`)).rows[0].id;
  const calls = []; const base = mockGstProvider(table); const provider = { ...base, lookup: async a => { calls.push(a); return base.lookup(a); } };
  return { db, audit, uid, calls, svc: createGstService({ db, audit, provider, ...o }) };
}
test('name matching is tolerant of company suffixes and punctuation, strict otherwise', () => {
  assert.equal(normName('Sri Ranga Tech Solutions Pvt. Ltd.'), 'SRI RANGA TECH SOLUTIONS');
  assert.ok(nameMatches('Sri Ranga Tech Solutions Pvt Ltd', { legalName: 'SRI RANGA TECH SOLUTIONS' })); assert.ok(nameMatches('SRI RANGA TECH', { tradeName: 'Sri Ranga Tech' }));
  assert.ok(!nameMatches('Acme Traders', { legalName: 'SRI RANGA TECH SOLUTIONS' })); assert.ok(!nameMatches('ab', { legalName: 'AB' })); assert.ok(!nameMatches('', { legalName: 'X' }));
});
test('valid active GSTIN with matching name -> VERIFIED; association confirmation is separate, once, and owner-only', { skip }, async () => {
  const { db, svc, uid, audit } = await env({ [G]: ACTIVE }); try {
    const { verification: v } = await svc.verify({ userId: uid, gstin: ' ' + G.toLowerCase() + ' ' });
    assert.equal(v.verificationStatus, 'VERIFIED'); assert.equal(v.nameMatch, 'match'); assert.equal(v.legalName, 'SRI RANGA TECH SOLUTIONS'); assert.equal(v.needsConfirmation, true); assert.equal(v.userConfirmed, false);
    const other = (await db.query(`INSERT INTO users(email,password_hash) VALUES('o@x.com','h') RETURNING id`)).rows[0].id;
    await assert.rejects(() => svc.confirm({ userId: other, id: v.id }), { code: 'not_found' });
    const c = await svc.confirm({ userId: uid, id: v.id }); assert.equal(c.userConfirmed, true); await assert.rejects(() => svc.confirm({ userId: uid, id: v.id }), { code: 'not_confirmable' });
    assert.equal(db.sql(`select role from users where id='${uid}'`), 'customer', 'no privilege change');
    const ev = (await db.query(`SELECT event_type, detail, provider_ref FROM audit_events WHERE category='gst_verification' ORDER BY id`)).rows.map(r => r.event_type);
    assert.deepEqual(ev, ['gst.initiated', 'gst.completed', 'gst.user_confirmed_association']);
    assert.ok(!JSON.stringify((await db.query(`SELECT detail FROM audit_events WHERE category='gst_verification'`)).rows).includes(G), 'full GSTIN never written to audit detail');
    assert.equal((await db.query(`SELECT status, attempts FROM integration_transactions`)).rows[0].status, 'VERIFIED');
  } finally { db.drop(); }
});
test('invalid format is rejected before any provider call or record', { skip }, async () => {
  const { db, svc, uid, calls } = await env({}); try {
    for (const g of ['', '29AVWPN4693B1', '99XXXXX0000X0ZX', "29AVWPN4693B1ZW'; DROP TABLE users;--", null]) await assert.rejects(() => svc.verify({ userId: uid, gstin: g }), { code: 'invalid_gstin' });
    assert.equal(calls.length, 0); assert.equal(Number(db.sql('select count(*) from business_verifications')), 0); assert.equal(Number(db.sql('select count(*) from users')), 1);
  } finally { db.drop(); }
});
test('valid but inactive registration -> FAILED registration_not_active (details kept for review)', { skip }, async () => {
  const { db, svc, uid } = await env({ [G]: { ...ACTIVE, registrationStatus: 'Cancelled' } }); try {
    const { verification: v } = await svc.verify({ userId: uid, gstin: G }); assert.equal(v.verificationStatus, 'FAILED'); assert.equal(v.failureCode, 'registration_not_active'); assert.equal(v.registrationStatus, 'Cancelled');
  } finally { db.drop(); }
});
test('name mismatch -> manual review; staff approve or reject with a note; cannot review twice', { skip }, async () => {
  const { db, svc, uid } = await env({ [G]: { ...ACTIVE, legalName: 'OTHER BUSINESS LLP', tradeName: 'Other' } }); try {
    const { verification: v } = await svc.verify({ userId: uid, gstin: G }); assert.equal(v.verificationStatus, 'REQUIRES_MANUAL_REVIEW'); assert.equal(v.nameMatch, 'mismatch'); assert.equal(v.failureCode, 'name_mismatch');
    const q = await svc.queue(); assert.equal(q.length, 1); assert.match(q[0].gstin, /^29\*{10}1ZW$/);
    const staff = (await db.query(`INSERT INTO users(email,password_hash,role) VALUES('s@x.com','h','super_admin') RETURNING id`)).rows[0].id;
    await assert.rejects(() => svc.review({ id: v.id, reviewerId: staff, decision: 'approve', note: '' }), { code: 'note_required' }); await assert.rejects(() => svc.review({ id: v.id, reviewerId: staff, decision: 'maybe', note: 'whatever note' }), { code: 'invalid_decision' });
    const a = await svc.review({ id: v.id, reviewerId: staff, decision: 'approve', note: 'Checked incorporation papers' }); assert.equal(a.verificationStatus, 'VERIFIED');
    await assert.rejects(() => svc.review({ id: v.id, reviewerId: staff, decision: 'reject', note: 'changed my mind' }), { code: 'not_in_review' });
    assert.ok((await db.query(`SELECT 1 FROM audit_events WHERE event_type='gst.manual_approved' AND actor_id=$1`, [staff])).rowCount);
  } finally { db.drop(); }
});
test('provider timeout / outage -> manual review, never VERIFIED; bad credentials -> FAILED with error event; malformed -> manual review', { skip }, async () => {
  for (const [exc, status, code] of [[new ProviderError('timeout', { retryable: true }), 'REQUIRES_MANUAL_REVIEW', 'provider_unavailable'], [new ProviderError('circuit_open', { retryable: true }), 'REQUIRES_MANUAL_REVIEW', 'provider_unavailable'],
    [new ProviderError('provider_auth_failed', { httpStatus: 401 }), 'FAILED', 'provider_auth_failed'], [new ProviderError('malformed_response'), 'REQUIRES_MANUAL_REVIEW', 'malformed_response'], [new Error('weird'), 'REQUIRES_MANUAL_REVIEW', 'provider_unavailable']]) {
    const { db, svc, uid } = await env({ [G]: exc }); try { const { verification: v } = await svc.verify({ userId: uid, gstin: G }); assert.equal(v.verificationStatus, status, code); assert.equal(v.failureCode, code); assert.notEqual(v.verificationStatus, 'VERIFIED');
      if (code === 'provider_auth_failed') assert.equal((await db.query(`SELECT severity FROM audit_events WHERE event_type='gst.failed'`)).rows[0].severity, 'error'); } finally { db.drop(); }
  }
});
test('unknown GSTIN, incomplete or mismatching provider answers are not VERIFIED', { skip }, async () => {
  for (const [table, status, code] of [[{}, 'FAILED', 'gstin_not_found'], [{ [G]: { ...ACTIVE, legalName: null } }, 'REQUIRES_MANUAL_REVIEW', 'incomplete_response'], [{ [G]: { ...ACTIVE, gstin: '27AAAAA0000A1Z5' } }, 'REQUIRES_MANUAL_REVIEW', 'gstin_mismatch']]) {
    const { db, svc, uid } = await env(table); try { const { verification: v } = await svc.verify({ userId: uid, gstin: G }); assert.equal(v.verificationStatus, status); assert.equal(v.failureCode, code); } finally { db.drop(); }
  }
});
test('duplicate request inside the window reuses the record; daily cap enforced and audited', { skip }, async () => {
  const { db, svc, uid, calls } = await env({ [G]: ACTIVE }, { dailyLimit: 2, dedupeSeconds: 0 }); try {
    await svc.verify({ userId: uid, gstin: G }); await svc.verify({ userId: uid, gstin: G }); await assert.rejects(() => svc.verify({ userId: uid, gstin: G }), { code: 'rate_limited', http: 429 }); assert.equal(calls.length, 2);
    assert.ok((await db.query(`SELECT 1 FROM audit_events WHERE event_type='gst.rate_limited' AND outcome='denied'`)).rowCount);
  } finally { db.drop(); }
  const e2 = await env({ [G]: ACTIVE }); try { await e2.svc.verify({ userId: e2.uid, gstin: G }); const again = await e2.svc.verify({ userId: e2.uid, gstin: G }); assert.equal(again.duplicate, true); assert.equal(e2.calls.length, 1); assert.equal(Number(e2.db.sql('select count(*) from business_verifications')), 1); } finally { e2.db.drop(); }
});
test('integration not configured: no records, no outbound call, clear error', { skip }, async () => {
  const db = createTestDb(); try {
    const audit = createAudit({ db }); const uid = (await db.query(`INSERT INTO users(email,password_hash,organisation) VALUES('c@x.com','h','X Co') RETURNING id`)).rows[0].id;
    const provider = selectGstProvider({ env: 'production', cfg: {}, http: null }); assert.equal(provider.enabled, false);
    await assert.rejects(() => createGstService({ db, audit, provider }).verify({ userId: uid, gstin: G }), { code: 'integration_not_enabled', http: 503 }); assert.equal(Number(db.sql('select count(*) from business_verifications')), 0);
    assert.throws(() => selectGstProvider({ env: 'production', cfg: { provider: 'mock' } }), /not allowed in production/);
  } finally { db.drop(); }
});
test('HTTP adapter maps configured fields, sends the configured auth header, and classifies responses', async () => {
  const cfg = { providerName: 'approved-gst', apiVersion: 'v1', baseUrl: 'https://gst.example.test/', pathTemplate: '/lookup/{gstin}', apiKey: 'k-123', authHeader: 'X-Api-Key', map: { gstin: 'data.id', legalName: 'data.names.legal', tradeName: 'data.names.trade', registrationStatus: 'data.status', providerRef: 'meta.ref' } };
  assert.ok(gstConfigured(cfg)); assert.ok(!gstConfigured({ ...cfg, apiKey: '' })); const seen = [];
  const mkp = body => httpGstProvider({ cfg, http: createHttpClient({ name: 'g', allowedHosts: ['gst.example.test'], retries: 0, fetchImpl: async (u, o) => { seen.push({ u, o }); return body; } }) });
  const ok = await mkp({ status: 200, headers: new Map(), text: async () => JSON.stringify({ data: { id: G, names: { legal: 'ACME', trade: { nested: 1 } }, status: 'Active' }, meta: { ref: 'R9' } }) }).lookup({ gstin: G, correlationId: 'c-1' });
  assert.equal(ok.found, true); assert.equal(ok.data.legalName, 'ACME'); assert.equal(ok.data.tradeName, null, 'objects are never copied into text fields'); assert.equal(ok.providerRef, 'R9');
  assert.equal(seen[0].u, `https://gst.example.test/lookup/${G}`); assert.equal(seen[0].o.headers['X-Api-Key'], 'k-123'); assert.equal(seen[0].o.headers['X-Correlation-Id'], 'c-1');
  assert.equal((await mkp({ status: 404, headers: new Map(), text: async () => '' }).lookup({ gstin: G })).found, false);
  await assert.rejects(() => mkp({ status: 401, headers: new Map(), text: async () => '' }).lookup({ gstin: G }), { code: 'provider_auth_failed' });
  await assert.rejects(() => mkp({ status: 200, headers: new Map(), text: async () => '<html>' }).lookup({ gstin: G }), { code: 'malformed_response' });
  await assert.rejects(() => mkp({ status: 200, headers: new Map(), text: async () => 'null' }).lookup({ gstin: G }), { code: 'malformed_response' });
  await assert.rejects(() => httpGstProvider({ cfg: {}, http: null }).lookup({ gstin: G }), { code: 'provider_not_configured' });
});
