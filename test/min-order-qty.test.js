// Minimum order quantity: optional per product, enforced on customer RFQs (not on staff quotes), editable by catalogue editors, shown on product pages.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);

test('minimum order quantity: default 1, set by staff, enforced on RFQs, shown publicly', async () => {
  const cust = A(), cat = A(); await cust.loginCustomer('moq-c@x.in', 'MOQ Co'); await cat.loginStaff('moq-s@sri.in', 'product_manager');
  const [a, b] = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND active ORDER BY sku LIMIT 2`)).rows.map(r => r.sku);
  const rfq = (items) => cust.req('POST', '/api/v1/rfqs', { items, delivery_location: 'Bengaluru', place_of_supply: '29' });
  assert.equal((await pool.query('SELECT min_order_qty FROM products WHERE sku=$1', [a])).rows[0].min_order_qty, 1);
  assert.equal((await rfq([{ sku: a, qty: 1 }])).status, 201, 'default: no minimum');
  assert.equal((await cat.req('PUT', `/api/v1/admin/products/${encodeURIComponent(a)}`, { min_order_qty: 5 })).status, 200);
  assert.equal((await cat.req('PUT', `/api/v1/admin/products/${encodeURIComponent(a)}`, { min_order_qty: 0 })).status, 400); assert.equal((await cat.req('PUT', `/api/v1/admin/products/${encodeURIComponent(a)}`, { min_order_qty: 1.5 })).status, 400);
  const low = await rfq([{ sku: a, qty: 2 }, { sku: b, qty: 1 }]); assert.equal(low.status, 400); assert.equal(low.body.error, 'below_min_qty'); assert.deepEqual(low.body.detail, [{ sku: a, min_order_qty: 5 }]);
  assert.equal((await rfq([{ sku: a, qty: 2 }, { sku: a, qty: 3 }, { sku: b, qty: 1 }])).status, 201, 'repeated lines for one product add up');
  assert.equal((await rfq([{ sku: a, qty: 50 }])).status, 201);
  assert.equal((await A().req('GET', `/api/v1/catalogue/${encodeURIComponent(a)}`)).body.min_order_qty, 5);
  const html = await (await fetch(app.base + `/products/${encodeURIComponent(a)}`)).text(); assert.match(html, /Minimum order: 5 units/);
  assert.doesNotMatch(await (await fetch(app.base + `/products/${encodeURIComponent(b)}`)).text(), /Minimum order/);
  assert.equal((await cust.req('PUT', `/api/v1/admin/products/${encodeURIComponent(a)}`, { min_order_qty: 2 })).status, 403, 'customers cannot edit');
});
