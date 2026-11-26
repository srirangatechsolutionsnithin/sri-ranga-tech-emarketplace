import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import crypto from 'node:crypto';
process.env.WEBHOOK = 'x'; process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client, PW } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const SKUS = async n => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT $1`, [n])).rows.map(r => r.sku);

test('catalogue loaded from SKU master; search is typo tolerant and injection-safe', async () => {
  const c = A(); const all = await c.req('GET', '/api/v1/catalogue?limit=50'); assert.equal(all.status, 200); assert.ok(all.body.items.length > 0);
  const typo = await c.req('GET', '/api/v1/catalogue?q=ubiquity'); assert.equal(typo.status, 200);
  const inj = await c.req('GET', `/api/v1/catalogue?q=${encodeURIComponent("'; DROP TABLE products;--")}`); assert.equal(inj.status, 200);
  assert.ok((await pool.query('SELECT count(*) FROM products')).rows[0].count > 80);
});
test('weak password is rejected; unverified account cannot sign in', async () => {
  const c = A(); assert.equal((await c.req('POST', '/api/v1/auth/register', { email: 'w@x.in', password: 'short', organisation: 'W' })).status, 400);
  await c.req('POST', '/api/v1/auth/register', { email: 'unv@x.in', password: PW, organisation: 'U' });
  assert.equal((await c.req('POST', '/api/v1/auth/login', { email: 'unv@x.in', password: PW })).status, 401);
});
test('registration does not reveal whether an email exists', async () => {
  const c = A(); const a = await c.req('POST', '/api/v1/auth/register', { email: 'dup@x.in', password: PW, organisation: 'D' }); const b = await c.req('POST', '/api/v1/auth/register', { email: 'dup@x.in', password: PW, organisation: 'D' });
  assert.equal(a.status, 202); assert.equal(b.status, 202); assert.deepEqual(a.body, b.body);
});
test('password hashes use argon2id; session cookie is HttpOnly + SameSite', async () => {
  const c = A(); const r = await c.loginCustomer('h@x.in');
  assert.match((await pool.query(`SELECT password_hash FROM users WHERE email='h@x.in'`)).rows[0].password_hash, /^\$argon2id\$/);
  const sc = r.headers.get('set-cookie'); assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=Lax/i);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.ok(r.headers.get('strict-transport-security'));
});
test('CSRF token is required for authenticated writes', async () => {
  const c = A(); await c.loginCustomer('csrf@x.in'); const [s] = await SKUS(1);
  const body = { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru office', place_of_supply: '29' };
  assert.equal((await c.req('POST', '/api/v1/rfqs', body, { 'x-csrf-token': 'wrong' })).status, 403);
  assert.equal((await c.req('POST', '/api/v1/rfqs', body)).status, 201);
});
test('customer A cannot read customer B RFQ or quotation (IDOR)', async () => {
  const a = A(), b = A(); await a.loginCustomer('a@x.in'); await b.loginCustomer('b@x.in'); const [s] = await SKUS(1);
  const rfq = await a.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 2 }], delivery_location: 'Indiranagar', place_of_supply: '29' });
  assert.equal((await b.req('GET', `/api/v1/rfqs/${rfq.body.id}`)).status, 404);
  assert.equal((await a.req('GET', `/api/v1/rfqs/${rfq.body.id}`)).status, 200);
  assert.match(rfq.body.number, /^SRTS-RFQ-\d{4}-\d{5}$/); // new RFQ number format
  assert.equal((await b.req('GET', '/api/v1/rfqs')).body.items.length, 0);
});
test('RBAC: anonymous 401, customer 403 on admin routes, auditor cannot write', async () => {
  assert.equal((await A().req('GET', '/api/v1/admin/rfqs')).status, 401);
  const c = A(); await c.loginCustomer('plain@x.in'); assert.equal((await c.req('GET', '/api/v1/admin/rfqs')).status, 403);
  const au = A(); await au.loginStaff('aud@sri.in', 'auditor'); assert.equal((await au.req('GET', '/api/v1/admin/audit')).status, 200);
  assert.equal((await au.req('POST', `/api/v1/admin/rfqs/${crypto.randomUUID()}/quotations`, { lines: [{ sku: 'x', qty: 1, unit_price_paise: 1 }] })).status, 403);
});
test('staff must present a valid TOTP code', async () => {
  const { hashPassword, newMfaSecret } = await import('../src/security.js');
  await pool.query(`INSERT INTO users(email,password_hash,role,email_verified,mfa_secret) VALUES('mfa@sri.in',$1,'super_admin',true,$2)`, [await hashPassword(PW), newMfaSecret()]);
  const c = A(); assert.equal((await c.req('POST', '/api/v1/auth/login', { email: 'mfa@sri.in', password: PW })).body.error, 'mfa_required');
  assert.equal((await c.req('POST', '/api/v1/auth/login', { email: 'mfa@sri.in', password: PW, totp: '000000' })).status, 401);
});
test('RFQ -> quotation (server-side GST) -> accept -> order -> payment webhook', async () => {
  const cust = A(), mgr = A(); await cust.loginCustomer('buy@x.in'); await mgr.loginStaff('q@sri.in', 'quotation_manager'); const [s1, s2] = await SKUS(2);
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s1, qty: 2 }, { sku: s2, qty: 1 }], delivery_location: 'Whitefield', place_of_supply: '29', installation: true })).body;
  const bodyIn = { lines: [{ sku: s1, qty: 2, unit_price_paise: 1000000 }, { sku: s2, qty: 1, unit_price_paise: 500000 }], discount_paise: 50000, installation_charge_paise: 200000 };
  assert.equal((await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { ...bodyIn, lines: [{ ...bodyIn.lines[0], gst_bps: 0 }] })).status, 400); // client cannot set tax rate
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, bodyIn)).body;
  // goods taxable 2,450,000 + install 200,000 = 2,650,000 paise; 18% = 477,000; total 3,127,000
  assert.equal(q.total_paise, 3127000); assert.equal(q.intra_state, true);
  const full = (await mgr.req('GET', `/api/v1/quotations/${q.id}`)).body; assert.equal(full.cgst_paise, 238500); assert.equal(full.sgst_paise, 238500); assert.equal(full.igst_paise, 0);
  assert.equal((await cust.req('GET', `/api/v1/quotations/${q.id}`)).status, 404); // drafts are invisible to customers
  assert.equal((await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`)).status, 200);
  const rev = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, bodyIn)).body; assert.match(rev.number, /-R2$/);
  assert.equal((await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).status, 404); // superseded
  assert.equal((await mgr.req('POST', `/api/v1/admin/quotations/${rev.id}/send`)).status, 200);
  const acc = await cust.req('POST', `/api/v1/quotations/${rev.id}/respond`, { decision: 'accept' }); assert.equal(acc.status, 200);
  const sign = raw => crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(raw).digest('hex');
  const hook = (obj, sig) => { const raw = JSON.stringify(obj); return fetch(app.base + '/api/v1/payments/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': sig ?? sign(raw) }, body: raw }); };
  assert.equal((await hook({ id: 'e0', event: 'payment.captured', order_id: acc.body.order_id, amount_paise: 3127000 }, 'bad')).status, 401);
  await hook({ id: 'e1', event: 'payment.captured', order_id: acc.body.order_id, amount_paise: 1 }); // wrong amount: ignored
  assert.equal((await pool.query('SELECT payment_status FROM orders WHERE id=$1', [acc.body.order_id])).rows[0].payment_status, 'unpaid');
  const ok = await (await hook({ id: 'e2', event: 'payment.captured', order_id: acc.body.order_id, amount_paise: 3127000 })).json(); assert.equal(ok.duplicate, false);
  const dup = await (await hook({ id: 'e2', event: 'payment.captured', order_id: acc.body.order_id, amount_paise: 3127000 })).json(); assert.equal(dup.duplicate, true);
  assert.deepEqual((await pool.query('SELECT status,payment_status FROM orders WHERE id=$1', [acc.body.order_id])).rows[0], { status: 'confirmed', payment_status: 'paid' });
});
test('inter-state RFQ (GSTIN from Maharashtra) gets IGST', async () => {
  const cust = A(), mgr = A(); await cust.loginCustomer('mh@x.in'); await mgr.loginStaff('q2@sri.in', 'quotation_manager'); const [s] = await SKUS(1);
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Pune', gstin: '27AAPFU0939F1ZV' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body;
  assert.equal(q.intra_state, false); assert.equal(q.total_paise, 118000);
});
test('account locks after 5 failed sign-ins, even with the right password', async () => {
  const c = A(); await c.loginCustomer('lock@x.in'); const l = A();
  for (let i = 0; i < 5; i++) assert.equal((await l.req('POST', '/api/v1/auth/login', { email: 'lock@x.in', password: 'Wrong-Password-123' })).status, 401);
  assert.equal((await l.req('POST', '/api/v1/auth/login', { email: 'lock@x.in', password: PW })).status, 423);
});
test('locking a staff account after repeated failed sign-ins raises a security alert (customers do not)', async () => {
  await A().loginStaff('alert-staff@x.in', 'order_manager'); const l = A();
  for (let i = 0; i < 5; i++) assert.equal((await l.req('POST', '/api/v1/auth/login', { email: 'alert-staff@x.in', password: 'Wrong-Password-123' })).status, 401);
  const n = async () => Number((await pool.query(`SELECT count(*) c FROM outbox WHERE subject LIKE 'Security alert: staff account locked%'`)).rows[0].c);
  assert.equal(await n(), 1); assert.ok((await pool.query(`SELECT 1 FROM audit_log WHERE action='auth.account_locked'`)).rowCount >= 1);
  const body = (await pool.query(`SELECT body FROM outbox WHERE subject LIKE 'Security alert: staff account locked%'`)).rows[0].body; assert.doesNotMatch(body, /Correct-Horse|Wrong-Password/);
  await A().loginCustomer('alert-cust@x.in'); for (let i = 0; i < 5; i++) await l.req('POST', '/api/v1/auth/login', { email: 'alert-cust@x.in', password: 'Wrong-Password-123' });
  assert.equal(await n(), 1);
});
test('a locked account is not distinguishable from an unknown email unless the password is right (no account enumeration)', async () => {
  const c = A(); await c.loginCustomer('lock2@x.in'); const l = A();
  for (let i = 0; i < 5; i++) await l.req('POST', '/api/v1/auth/login', { email: 'lock2@x.in', password: 'Wrong-Password-123' });
  const locked = await l.req('POST', '/api/v1/auth/login', { email: 'lock2@x.in', password: 'Another-Wrong-Pass-1' });
  const unknown = await l.req('POST', '/api/v1/auth/login', { email: 'nobody-here@x.in', password: 'Another-Wrong-Pass-1' });
  assert.equal(locked.status, 401); assert.deepEqual(locked.body, unknown.body); assert.equal(unknown.status, 401);
  assert.equal((await l.req('POST', '/api/v1/auth/login', { email: 'lock2@x.in', password: PW })).status, 423); // the real owner still sees why
});
test('password reset is single-use and revokes existing sessions', async () => {
  const c = A(); await c.loginCustomer('rs@x.in'); const o = A(); await o.req('POST', '/api/v1/auth/password-reset/request', { email: 'rs@x.in' });
  const t = (await pool.query(`SELECT body FROM outbox WHERE to_email='rs@x.in' AND subject LIKE 'Reset%'`)).rows[0].body.split(': ')[1];
  assert.equal((await o.req('POST', '/api/v1/auth/password-reset/confirm', { token: t, password: 'Brand-New-Passw0rd!' })).status, 200);
  assert.equal((await o.req('POST', '/api/v1/auth/password-reset/confirm', { token: t, password: 'Another-New-Passw0rd!' })).status, 400);
  assert.equal((await c.req('GET', '/api/v1/me')).status, 401);
});
