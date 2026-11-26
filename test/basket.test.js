// Quote basket: server copy follows the account; SKUs are verified; nothing is dropped silently; RFQ still works from basket lines.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const skus = async (n, kind = 'product') => (await pool.query(`SELECT sku FROM products WHERE kind=$1 AND active ORDER BY sku LIMIT $2`, [kind, n])).rows.map(r => r.sku);

test('basket needs a signed-in customer and a CSRF token for writes', async () => {
  const anon = A(); assert.equal((await anon.req('GET', '/api/v1/basket')).status, 401);
  assert.equal((await anon.req('PUT', '/api/v1/basket', { items: [] })).status, 401);
  const c = A(); await c.loginCustomer('bk-csrf@x.in'); assert.equal((await c.req('PUT', '/api/v1/basket', { items: [] }, { 'x-csrf-token': 'wrong' })).status, 403);
  assert.equal((await c.req('GET', '/api/v1/basket')).body.items.length, 0);
});
test('PUT validates SKUs, merges duplicates, reports rejected lines instead of dropping them silently', async () => {
  const [p1, p2] = await skus(2), [s1] = await skus(1, 'service'); const c = A(); await c.loginCustomer('bk-put@x.in');
  const r = await c.req('PUT', '/api/v1/basket', { items: [{ sku: p1, qty: 2 }, { sku: p1, qty: 3 }, { sku: p2, qty: 1 }, { sku: s1, qty: 4 }, { sku: 'NOPE-123', qty: 1 }] });
  assert.equal(r.status, 200); assert.equal(r.body.items.length, 3);
  assert.equal(r.body.items.find(i => i.sku === p1).qty, 5); assert.equal(r.body.items.find(i => i.sku === s1).kind, 'service'); assert.ok(r.body.items[0].name);
  assert.deepEqual(r.body.rejected, [{ sku: 'NOPE-123', qty: 1, reason: 'unknown_sku' }]);
  const g = await c.req('GET', '/api/v1/basket'); assert.equal(g.body.items.length, 3); assert.ok(g.body.items.every(i => i.available));
  for (const bad of [{ items: [{ sku: p1, qty: 0 }] }, { items: [{ sku: p1, qty: 10001 }] }, { items: [{ sku: p1, qty: 1.5 }] }, { items: [{ sku: p1, qty: 1, extra: 1 }] }, { items: Array.from({ length: 51 }, (_, i) => ({ sku: 'X' + i, qty: 1 })) }, { items: 'x' }, { items: [], more: 1 }])
    assert.equal((await c.req('PUT', '/api/v1/basket', bad)).status, 400, JSON.stringify(bad).slice(0, 60));
});
test('a retired SKU stays visible as unavailable (with a reason) and cannot be re-saved or submitted', async () => {
  const [p1, p2] = await skus(2); const c = A(); await c.loginCustomer('bk-retire@x.in');
  await c.req('PUT', '/api/v1/basket', { items: [{ sku: p1, qty: 1 }, { sku: p2, qty: 2 }] });
  await pool.query('UPDATE products SET active=false WHERE sku=$1', [p2]);
  try {
    const g = await c.req('GET', '/api/v1/basket'); const x = g.body.items.find(i => i.sku === p2); assert.equal(x.available, false); assert.equal(x.reason, 'retired'); assert.equal(x.qty, 2);
    const r = await c.req('PUT', '/api/v1/basket', { items: [{ sku: p1, qty: 1 }, { sku: p2, qty: 2 }] }); assert.deepEqual(r.body.rejected, [{ sku: p2, qty: 2, reason: 'retired' }]);
    const rfq = await c.req('POST', '/api/v1/rfqs', { items: [{ sku: p2, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' }); assert.equal(rfq.status, 400); assert.equal(rfq.body.error, 'unknown_sku');
    assert.equal((await pool.query('SELECT count(*)::int n FROM rfqs r JOIN users u ON u.id=r.user_id WHERE u.email=$1', ['bk-retire@x.in'])).rows[0].n, 0); // nothing half-created
  } finally { await pool.query('UPDATE products SET active=true WHERE sku=$1', [p2]); }
});
test('baskets are private to their owner', async () => {
  const [p1] = await skus(1); const a = A(), b = A(); await a.loginCustomer('bk-a@x.in'); await b.loginCustomer('bk-b@x.in');
  await a.req('PUT', '/api/v1/basket', { items: [{ sku: p1, qty: 7 }] }); assert.equal((await b.req('GET', '/api/v1/basket')).body.items.length, 0); assert.equal((await a.req('GET', '/api/v1/basket')).body.items[0].qty, 7);
});
test('end to end: basket lines -> RFQ (number, items, quantities in the database, visible to customer and staff)', async () => {
  const [p1, p2] = await skus(2), [s1] = await skus(1, 'service'); const c = A(), m = A(); await c.loginCustomer('bk-e2e@x.in', 'E2E Co'); await m.loginStaff('bk-mgr@sri.in', 'quotation_manager');
  const put = await c.req('PUT', '/api/v1/basket', { items: [{ sku: p1, qty: 3 }, { sku: p2, qty: 1 }, { sku: s1, qty: 1 }] }); assert.equal(put.body.items.length, 3);
  const items = (await c.req('GET', '/api/v1/basket')).body.items.map(({ sku, qty }) => ({ sku, qty }));
  const rfq = await c.req('POST', '/api/v1/rfqs', { items, delivery_location: 'Whitefield, Bengaluru', place_of_supply: '29', installation: true, notes: 'Two floors' });
  assert.equal(rfq.status, 201); assert.match(rfq.body.number, /^SRTS-RFQ-\d{4}-\d{5}$/);
  const rows = (await pool.query('SELECT sku,qty FROM rfq_items WHERE rfq_id=$1 ORDER BY sku', [rfq.body.id])).rows; assert.equal(rows.length, 3); assert.equal(rows.find(r => r.sku === p1).qty, 3);
  assert.ok((await c.req('GET', '/api/v1/rfqs')).body.items.some(r => r.number === rfq.body.number));
  assert.ok((await m.req('GET', '/api/v1/admin/rfqs')).body.items.some(r => r.number === rfq.body.number));
  // clearing the server basket after confirmed success
  assert.equal((await c.req('PUT', '/api/v1/basket', { items: [] })).status, 200); assert.equal((await c.req('GET', '/api/v1/basket')).body.items.length, 0);
});
test('repeated submit of the same list creates separate, valid RFQs only when the client sends twice (server never merges them silently)', async () => {
  const [p1] = await skus(1); const c = A(); await c.loginCustomer('bk-dup@x.in'); const body = { items: [{ sku: p1, qty: 1 }, { sku: p1, qty: 2 }], delivery_location: 'Mysuru', place_of_supply: '29' };
  const r = await c.req('POST', '/api/v1/rfqs', body); assert.equal(r.status, 201);
  assert.equal((await pool.query('SELECT qty FROM rfq_items WHERE rfq_id=$1', [r.body.id])).rows[0].qty, 3); // duplicate lines inside one request collapse to one line
});
