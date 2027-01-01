// HTTP coverage for the consent, session, audit-search and compliance-summary routes (src/routes/integrations.js).
// Customers manage their own consent one purpose at a time; only staff holding audit/compliance permissions reach the evidence routes.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const C = () => new Client(app.base), P = '/api/v1';

test('session route returns the CSRF token and role to a signed-in caller only', async () => {
  assert.equal((await C().req('GET', P + '/auth/session')).status, 401);
  const c = C(); const login = await c.loginCustomer('cmp-sess@x.in', 'Cmp Sess');
  const r = await c.req('GET', P + '/auth/session');
  assert.equal(r.status, 200); assert.equal(r.body.role, 'customer'); assert.equal(r.body.csrfToken, login.body.csrfToken);
});

test('consent: list, grant, decline and withdraw per purpose; unknown purposes and bundled bodies are refused', async () => {
  assert.equal((await C().req('GET', P + '/consents')).status, 401);
  const c = C(); await c.loginCustomer('cmp-consent@x.in', 'Cmp Consent');
  const list = await c.req('GET', P + '/consents'); assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body.current) || typeof list.body.current === 'object');
  assert.ok(list.body.notices, 'the exact notice wording is offered with the list');
  const g = await c.req('POST', P + '/consents', { purpose: 'marketing', status: 'granted' }); assert.equal(g.status, 201);
  const w = await c.req('POST', P + '/consents/marketing/withdraw'); assert.equal(w.status, 200);
  assert.equal((await c.req('POST', P + '/consents', { purpose: 'esign', status: 'declined' })).status, 201);
  assert.equal((await c.req('POST', P + '/consents/not-a-purpose/withdraw')).status, 404);
  assert.equal((await c.req('POST', P + '/consents', { purpose: 'not-a-purpose', status: 'granted' })).status, 400);
  assert.equal((await c.req('POST', P + '/consents', { purpose: 'marketing', status: 'granted', extra: 1 })).status, 400, 'strict body: no bundling');
  assert.equal((await c.req('POST', P + '/consents', { purpose: 'marketing', status: 'maybe' })).status, 400);
});

test('consent history is append-only and visible in the compliance summary for staff', async () => {
  const c = C(); await c.loginCustomer('cmp-hist@x.in', 'Cmp Hist');
  await c.req('POST', P + '/consents', { purpose: 'marketing', status: 'granted' }); await c.req('POST', P + '/consents/marketing/withdraw');
  const s = C(); await s.loginStaff('cmp-super@x.in', 'super_admin');
  const sum = await s.req('GET', P + '/admin/compliance/summary'); assert.equal(sum.status, 200);
  for (const k of ['providers', 'providerActivity24h', 'gstVerifications', 'esignRequests', 'consents', 'security', 'logExports', 'retention']) assert.ok(k in sum.body, 'summary has ' + k);
  assert.ok(sum.body.consents.some(x => x.purpose === 'marketing'));
});

test('audit search and chain verification: staff with audit:read only; filters validated; searching is itself audited', async () => {
  const cust = C(); await cust.loginCustomer('cmp-aud-c@x.in', 'Cmp Aud');
  for (const p of ['/admin/audit/events', '/admin/audit/verify', '/admin/compliance/summary', '/admin/log-requests']) {
    assert.equal((await C().req('GET', P + p)).status, 401, p + ' anonymous'); assert.equal((await cust.req('GET', P + p)).status, 403, p + ' customer');
  }
  const aud = C(); await aud.loginStaff('cmp-auditor@x.in', 'auditor');
  const ev = await aud.req('GET', P + '/admin/audit/events?limit=5'); assert.equal(ev.status, 200); assert.ok(Array.isArray(ev.body.items)); assert.ok(ev.body.items.length <= 5);
  assert.equal((await aud.req('GET', P + '/admin/audit/events?category=not-a-category')).status, 400);
  assert.equal((await aud.req('GET', P + '/admin/audit/events?requestId=' + encodeURIComponent('bad id;'))).status, 400);
  const again = await aud.req('GET', P + '/admin/audit/events?limit=50'); assert.ok(again.body.items.some(e => e.event_type === 'audit.searched'), 'the search is recorded');
  const v = await aud.req('GET', P + '/admin/audit/verify'); assert.equal(v.status, 200);
  assert.equal((await aud.req('GET', P + '/admin/compliance/summary')).status, 200);
  assert.equal((await aud.req('GET', P + '/admin/log-requests')).status, 403, 'an auditor can read but not export logs');
});

test('log export requests: validated creation, listing, step order and unknown ids', async () => {
  const s = C(); await s.loginStaff('cmp-exp@x.in', 'super_admin');
  const scope = { from: new Date(Date.now() - 86400e3).toISOString(), to: new Date(Date.now() + 3600e3).toISOString() };
  assert.equal((await s.req('POST', P + '/admin/log-requests', { reference: 'x', authority: 'y', legalBasis: 'z', scope })).status, 400, 'too-short fields refused');
  assert.equal((await s.req('POST', P + '/admin/log-requests', { reference: 'CERT-IN/2027/1', authority: 'CERT-In', legalBasis: 'Sec 70B direction', scope, extra: 1 })).status, 400);
  const mk = await s.req('POST', P + '/admin/log-requests', { reference: 'CERT-IN/2027/1', authority: 'CERT-In', legalBasis: 'Sec 70B direction', scope });
  assert.equal(mk.status, 201); assert.equal(mk.body.status, 'received');
  assert.equal(new Date(mk.body.deadline_at) - new Date(mk.body.received_at), 4 * 3600e3, 'four-hour deadline');
  const list = await s.req('GET', P + '/admin/log-requests'); assert.equal(list.status, 200); assert.ok(list.body.items.length >= 1);
  const one = await s.req('GET', P + '/admin/log-requests/' + mk.body.id); assert.equal(one.status, 200); assert.equal(one.body.reference, 'CERT-IN/2027/1');
  assert.notEqual((await s.req('POST', P + `/admin/log-requests/${mk.body.id}/generate`)).status, 200, 'cannot generate before authorisation');
  assert.equal((await s.req('POST', P + `/admin/log-requests/${mk.body.id}/deliver`, { deliveredTo: 'x' })).status >= 400, true);
  assert.equal((await s.req('POST', P + `/admin/log-requests/${mk.body.id}/reject`, { reason: 'ab' })).status, 400, 'reason too short');
  assert.equal((await s.req('GET', P + '/admin/log-requests/not-a-uuid')).status, 404);
  assert.equal((await s.req('GET', P + `/admin/log-requests/${mk.body.id}/files/..%2f..%2fetc%2fpasswd`)).status, 404, 'files are only served by manifest name');
  const rej = await s.req('POST', P + `/admin/log-requests/${mk.body.id}/reject`, { reason: 'Request withdrawn by authority' }); assert.equal(rej.status, 200); assert.equal(rej.body.status, 'rejected');
});

test('solution-engineering sub-steps are closed to anonymous callers, customers and under-privileged staff', async () => {
  const A = P + '/admin/solution', F = P + '/admin/framework', ID = '00000000-0000-4000-8000-000000000001';
  const staffOnly = [['POST', `${A}/requirements/${ID}/facts`], ['POST', `${A}/requirements/${ID}/crs/${ID}/offline-decision`], ['POST', `${A}/requirements/${ID}/solutions/${ID}/customer-decision`], ['POST', `${F}/versions/${ID}/mappings`], ['GET', `${F}/versions/${ID}/validate`], ['PUT', `${F}/versions/${ID}/parameters`]];
  const cust = C(); await cust.loginCustomer('cmp-sol@x.in', 'Cmp Sol'); const pm = C(); await pm.loginStaff('cmp-pm@x.in', 'product_manager');
  for (const [m, p] of staffOnly) {
    assert.equal((await C().req(m, p, m === 'GET' ? undefined : {})).status, 401, m + ' ' + p + ' anonymous');
    assert.equal((await cust.req(m, p, m === 'GET' ? undefined : {})).status, 403, m + ' ' + p + ' customer');
  }
  // product_manager can read frameworks but cannot record customer decisions or facts
  assert.equal((await pm.req('POST', `${A}/requirements/${ID}/facts`, {})).status, 403);
  assert.equal((await pm.req('POST', `${A}/requirements/${ID}/solutions/${ID}/customer-decision`, {})).status, 403);
  assert.equal((await pm.req('PUT', `${F}/versions/${ID}/parameters`, {})).status, 403);
});

test('customer discovery questions are customer-only and the clarification answer route refuses other roles', async () => {
  const Cs = P + '/solution', ID = '00000000-0000-4000-8000-000000000001';
  assert.equal((await C().req('GET', Cs + '/discovery-questions')).status, 401);
  const staff = C(); await staff.loginStaff('cmp-dq@x.in', 'sales_manager');
  assert.equal((await staff.req('GET', Cs + '/discovery-questions')).status, 403);
  assert.equal((await staff.req('POST', `${Cs}/requirements/${ID}/clarifications/${ID}/answer`, { answer: 'x' })).status, 403);
  const cust = C(); await cust.loginCustomer('cmp-dq-c@x.in', 'Cmp Dq');
  const q = await cust.req('GET', Cs + '/discovery-questions'); assert.equal(q.status, 200); assert.ok(q.body && typeof q.body === 'object');
  const miss = await cust.req('POST', `${Cs}/requirements/${ID}/clarifications/${ID}/answer`, { answer: 'x' }); assert.ok([400, 404].includes(miss.status), 'unknown requirement: ' + miss.status);
});
