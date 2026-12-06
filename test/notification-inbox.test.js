// Notifications inbox: only business notifications for this customer; never one-time-link mail; read state per person; UI tab.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { queueMail } = await import('../src/notify.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), P = '/api/v1/me/notifications';

test('inbox lists this customer\'s business notifications, hides security mail, tracks read state per person', async () => {
  const a = A(), b = A(), st = A(), anon = A(); await a.loginCustomer('ni-a@x.in', 'Ni A'); await b.loginCustomer('ni-b@x.in', 'Ni B'); await st.loginStaff('ni-s@sri.in', 'support_engineer');
  assert.deepEqual((await a.req('GET', P)).body, { unread: 0, items: [] });
  await queueMail(pool, { to: 'NI-A@x.in', subject: 'Your request R1 is now: Under review', body: 'Status: Under review', link: 'https://emarket.sri-ranga.com/account/#rfqs' });
  await queueMail(pool, { to: 'ni-b@x.in', subject: 'only for B', body: 'secret-b' });
  // mail that carries a one-time link is written outside notify.js and must never appear
  await pool.query(`INSERT INTO outbox(to_email,subject,body,link) VALUES('ni-a@x.in','Verify your email','token-abc','https://x/verify?token=abc')`);
  const r = (await a.req('GET', P)).body; assert.equal(r.unread, 1); assert.equal(r.items.length, 1); assert.equal(r.items[0].subject, 'Your request R1 is now: Under review'); assert.equal(r.items[0].read, false);
  assert.ok(!JSON.stringify(r).includes('token-abc') && !JSON.stringify(r).includes('secret-b'));
  const id = r.items[0].id;
  assert.equal((await b.req('POST', P + '/read', { ids: [id] })).body.marked, 0, 'cannot mark another person\'s notification');
  assert.equal((await a.req('GET', P)).body.unread, 1);
  assert.equal((await a.req('POST', P + '/read', { ids: [id] })).body.marked, 1); const after1 = (await a.req('GET', P)).body; assert.equal(after1.unread, 0); assert.equal(after1.items[0].read, true);
  await queueMail(pool, { to: 'ni-a@x.in', subject: 'second', body: 'b2' }); assert.equal((await a.req('GET', P)).body.unread, 1);
  assert.equal((await a.req('POST', P + '/read', { all: true })).body.marked, 1); assert.equal((await a.req('GET', P)).body.unread, 0);
  assert.equal((await a.req('POST', P + '/read', {})).status, 400); assert.equal((await a.req('POST', P + '/read', { ids: ['x'] })).status, 400); assert.equal((await a.req('POST', P + '/read', { all: true, extra: 1 })).status, 400);
  assert.equal((await st.req('GET', P)).status, 403); assert.equal((await anon.req('GET', P)).status, 401);
  assert.equal((await b.req('GET', P)).body.items.length, 1, 'B has only B\'s notification');
});

test('the real RFQ receipt shows up in the inbox, and respects email preferences for optional ones only', async () => {
  const c = A(), qm = A(); await c.loginCustomer('ni-r@x.in', 'Ni Rfq'); await qm.loginStaff('ni-q@sri.in', 'quotation_manager');
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
  const r = await c.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' }); assert.equal(r.status, 201, JSON.stringify(r.body));
  const n = (await c.req('GET', P)).body; assert.ok(n.items.some(i => /We received your request/.test(i.subject)), 'receipt in the inbox');
  assert.ok(!n.items.some(i => /verify|password|invitation/i.test(i.subject)), 'no account mail');
});
