// Email preferences: defaults unchanged, opt-outs apply to optional mail only, per person (including organisation members).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { queueMail } = await import('../src/notify.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const n = async (to, subj) => Number((await pool.query('SELECT count(*) n FROM outbox WHERE to_email=$1 AND subject=$2', [to, subj])).rows[0].n);

test('defaults are all on; saving changes only that customer; staff and anonymous are refused', async () => {
  const c = A(), d = A(), st = A(), anon = A(); await c.loginCustomer('ep-c@x.in', 'Ep Co'); await d.loginCustomer('ep-d@x.in', 'Ep Two'); await st.loginStaff('ep-s@sri.in', 'support_engineer');
  assert.deepEqual((await c.req('GET', '/api/v1/me/email-preferences')).body, { progress: true, reminders: true });
  assert.equal((await c.req('PUT', '/api/v1/me/email-preferences', { progress: false, reminders: true })).status, 200);
  assert.deepEqual((await c.req('GET', '/api/v1/me/email-preferences')).body, { progress: false, reminders: true });
  assert.deepEqual((await d.req('GET', '/api/v1/me/email-preferences')).body, { progress: true, reminders: true });
  assert.equal((await c.req('PUT', '/api/v1/me/email-preferences', { progress: 'no' })).status, 400);
  assert.equal((await c.req('PUT', '/api/v1/me/email-preferences', { progress: true, reminders: true, x: 1 })).status, 400);
  assert.equal((await st.req('GET', '/api/v1/me/email-preferences')).status, 403);
  assert.equal((await anon.req('GET', '/api/v1/me/email-preferences')).status, 401);
});

test('opt-outs skip only the matching optional category; uncategorised mail always goes', async () => {
  const c = A(); await c.loginCustomer('ep-o@x.in', 'Ep Opt');
  await c.req('PUT', '/api/v1/me/email-preferences', { progress: false, reminders: true });
  for (const [cat, subj] of [['progress', 'p1'], ['reminders', 'r1'], [null, 'always1']]) await queueMail(pool, { to: 'EP-O@x.in', subject: subj, body: 'b', cat });
  assert.equal(await n('EP-O@x.in', 'p1'), 0, 'progress opted out'); assert.equal(await n('EP-O@x.in', 'r1'), 1); assert.equal(await n('EP-O@x.in', 'always1'), 1);
  await c.req('PUT', '/api/v1/me/email-preferences', { progress: true, reminders: false });
  for (const [cat, subj] of [['progress', 'p2'], ['reminders', 'r2'], [null, 'always2']]) await queueMail(pool, { to: 'ep-o@x.in', subject: subj, body: 'b', cat });
  assert.equal(await n('ep-o@x.in', 'p2'), 1); assert.equal(await n('ep-o@x.in', 'r2'), 0); assert.equal(await n('ep-o@x.in', 'always2'), 1);
  await queueMail(pool, { to: 'nobody@x.in', subject: 'p3', body: 'b', cat: 'progress' }); assert.equal(await n('nobody@x.in', 'p3'), 1, 'unknown address: nothing to opt out of');
});

test('an RFQ status update honours the preference, the receipt does not', async () => {
  const c = A(), qm = A(); await c.loginCustomer('ep-r@x.in', 'Ep Rfq'); await qm.loginStaff('ep-q@sri.in', 'quotation_manager');
  await c.req('PUT', '/api/v1/me/email-preferences', { progress: false, reminders: true });
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
  const r = await c.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' }); assert.equal(r.status, 201, JSON.stringify(r.body));
  const st = await qm.req('PATCH', `/api/v1/admin/rfqs/${r.body.id}/status`, { status: 'under_review' }); assert.ok(st.status < 300, JSON.stringify(st.body));
  const rows = (await pool.query(`SELECT subject FROM outbox WHERE to_email='ep-r@x.in'`)).rows.map(x => x.subject);
  assert.ok(rows.some(s => /We received your request/.test(s)), 'receipt still sent'); assert.ok(!rows.some(s => /is now:/.test(s)), 'status update skipped');
});
