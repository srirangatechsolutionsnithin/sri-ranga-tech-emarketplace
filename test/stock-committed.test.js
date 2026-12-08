// Stock "on open orders" and "available": derived from orders and stock issues, staff only, releases when an issue is recorded or the order is cancelled.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);

test('committed and available stock follow open orders', async () => {
  const cust = A(), mgr = A(), om = A(), sales = A();
  await cust.loginCustomer('sc-c@x.in', 'SC Co'); await mgr.loginStaff('sc-q@sri.in', 'quotation_manager'); await om.loginStaff('sc-o@sri.in', 'order_manager'); await sales.loginStaff('sc-s@sri.in', 'sales_manager');
  const s = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND active AND list_price_paise IS NOT NULL ORDER BY sku DESC LIMIT 1`)).rows[0].sku, enc = encodeURIComponent(s);
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 3 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 3, unit_price_paise: 100000 }] })).body;
  await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`); assert.equal((await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).status, 200);
  const oid = (await pool.query('SELECT id FROM orders WHERE quotation_id=$1', [q.id])).rows[0].id;
  const row = async () => (await om.req('GET', '/api/v1/admin/stock')).body.items.find(i => i.sku === s);
  let r = await row(); assert.equal(r.committed, 3); assert.equal(r.available, r.on_hand - 3); assert.equal(r.short, r.on_hand < 3);
  assert.equal((await om.req('POST', `/api/v1/admin/stock/${enc}/movements`, { reason: 'receipt', qty: 10 })).status, 201);
  r = await row(); assert.equal(r.available, r.on_hand - 3); assert.equal(r.short, false);
  const lst = (await om.req('GET', `/api/v1/admin/stock/${enc}/orders`)).body.items; assert.ok(lst.some(o => o.id === oid && o.qty === 3));
  assert.equal((await sales.req('GET', `/api/v1/admin/stock/${enc}/orders`)).status, 403); assert.equal((await cust.req('GET', `/api/v1/admin/stock/${enc}/orders`)).status, 403);
  // issuing against the order releases the commitment (stock itself drops by the issued quantity)
  const before = (await row()).on_hand; assert.equal((await om.req('POST', `/api/v1/admin/stock/${enc}/movements`, { reason: 'issue', qty: 3, order_id: oid })).status, 201);
  r = await row(); assert.equal(r.committed, 0); assert.equal(r.on_hand, before - 3); assert.equal(r.available, r.on_hand);
  assert.ok(!(await om.req('GET', `/api/v1/admin/stock/${enc}/orders`)).body.items.some(o => o.id === oid));
  // a cancelled order no longer counts
  const rfq2 = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 2 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q2 = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq2.id}/quotations`, { lines: [{ sku: s, qty: 2, unit_price_paise: 100000 }] })).body;
  await mgr.req('POST', `/api/v1/admin/quotations/${q2.id}/send`); await cust.req('POST', `/api/v1/quotations/${q2.id}/respond`, { decision: 'accept' });
  assert.equal((await row()).committed, 2); await pool.query(`UPDATE orders SET status='cancelled' WHERE quotation_id=$1`, [q2.id]); assert.equal((await row()).committed, 0);
  // customers never see it
  assert.ok(!/committed|available/.test(JSON.stringify((await cust.req('GET', '/api/v1/orders')).body)));
  assert.ok(!/committed/.test(JSON.stringify((await A().req('GET', `/api/v1/catalogue/${enc}`)).body)));
});
