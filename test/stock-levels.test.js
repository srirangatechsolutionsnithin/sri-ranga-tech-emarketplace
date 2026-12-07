// Stock levels: staff only, role-gated, never below zero, append-only history, audited, invisible to customers.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), U = '00000000-0000-0000-0000-000000000000';

test('stock movements: gated, validated, never negative, append-only, audited', async () => {
  const om = A(), fin = A(), sales = A(), cust = A(); await om.loginStaff('sk-o@sri.in', 'order_manager'); await fin.loginStaff('sk-f@sri.in', 'finance_manager'); await sales.loginStaff('sk-s@sri.in', 'sales_manager'); await cust.loginCustomer('sk-c@x.in', 'Sk Co');
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND active ORDER BY sku LIMIT 1`)).rows[0].sku, svc = (await pool.query(`SELECT sku FROM products WHERE kind='service' LIMIT 1`)).rows[0]?.sku;
  const mv = `/api/v1/admin/stock/${encodeURIComponent(sku)}/movements`;
  for (const c of [cust, sales]) { assert.equal((await c.req('GET', '/api/v1/admin/stock')).status, 403); assert.equal((await c.req('POST', mv, { reason: 'receipt', qty: 1 })).status, 403); }
  assert.equal((await A().req('GET', '/api/v1/admin/stock')).status, 401);
  assert.equal((await fin.req('GET', '/api/v1/admin/stock')).status, 200); assert.equal((await fin.req('POST', mv, { reason: 'receipt', qty: 1 })).status, 403, 'read-only role');
  for (const b of [{}, { reason: 'receipt' }, { reason: 'receipt', qty: 0 }, { reason: 'receipt', qty: 1.5 }, { reason: 'receipt', qty: 1, delta: 1 }, { reason: 'adjustment', delta: 0, note: 'x' }, { reason: 'adjustment', delta: 3 }, { reason: 'adjustment', qty: 1, delta: 1, note: 'x' }, { reason: 'sold', qty: 1 }, { reason: 'receipt', qty: 1, extra: 1 }]) assert.equal((await om.req('POST', mv, b)).status, 400, JSON.stringify(b));
  assert.equal((await om.req('POST', '/api/v1/admin/stock/NO-SUCH-SKU/movements', { reason: 'receipt', qty: 1 })).status, 404); if (svc) assert.equal((await om.req('POST', `/api/v1/admin/stock/${encodeURIComponent(svc)}/movements`, { reason: 'receipt', qty: 1 })).status, 404, 'services have no stock');
  assert.equal((await om.req('POST', mv, { reason: 'receipt', qty: 5, order_id: U })).body.error, 'unknown_order');
  const r1 = await om.req('POST', mv, { reason: 'receipt', qty: 10, note: 'supplier delivery' }); assert.equal(r1.status, 201); assert.equal(r1.body.on_hand, 10);
  assert.equal((await om.req('POST', mv, { reason: 'issue', qty: 4 })).body.on_hand, 6);
  assert.equal((await om.req('POST', mv, { reason: 'issue', qty: 7 })).body.error, 'insufficient_stock'); assert.equal((await om.req('POST', mv, { reason: 'adjustment', delta: -7, note: 'count' })).status, 409);
  assert.equal((await om.req('POST', mv, { reason: 'adjustment', delta: -1, note: 'damaged' })).body.on_hand, 5);
  // concurrent issues cannot take stock below zero
  const rs = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(() => om.req('POST', mv, { reason: 'issue', qty: 1 }))); assert.equal(rs.filter(r => r.status === 201).length, 5); assert.equal((await pool.query('SELECT on_hand FROM product_stock WHERE sku=$1', [sku])).rows[0].on_hand, 0);
  // history is complete and append-only
  const h = (await fin.req('GET', mv)).body.items; assert.equal(h.length, 9); assert.equal(h.reduce((s, m) => s + m.delta, 0), 0); await assert.rejects(pool.query('UPDATE stock_movements SET delta=1 WHERE sku=$1', [sku]), /append-only/); await assert.rejects(pool.query('DELETE FROM stock_movements WHERE sku=$1', [sku]), /append-only/);
  // reorder level and low-stock flag
  const lv = `/api/v1/admin/stock/${encodeURIComponent(sku)}`; assert.equal((await fin.req('PATCH', lv, { reorder_level: 3 })).status, 403); assert.equal((await om.req('PATCH', lv, { reorder_level: -1 })).status, 400); assert.equal((await om.req('PATCH', lv, { reorder_level: 3 })).status, 200);
  const row = (await fin.req('GET', '/api/v1/admin/stock')).body.items.find(i => i.sku === sku); assert.equal(row.on_hand, 0); assert.equal(row.reorder_level, 3); assert.equal(row.low, true);
  assert.ok((await fin.req('GET', '/api/v1/admin/stock?low=1')).body.items.some(i => i.sku === sku)); assert.equal((await fin.req('GET', '/api/v1/admin/stock?low=2')).status, 400);
  assert.ok(Number((await fin.req('GET', '/api/v1/admin/stats')).body.stock_low) >= 1); assert.equal('stock_low' in (await sales.req('GET', '/api/v1/admin/stats')).body, false);
  // audit holds ids only, never quantities or notes
  const au = (await pool.query(`SELECT detail::text d FROM audit_log WHERE action LIKE 'stock.%'`)).rows; assert.ok(au.length >= 8); for (const a of au) assert.ok(!/supplier delivery|damaged/.test(a.d));
  // nothing about stock reaches customers or the public catalogue
  for (const p of ['/api/v1/catalogue?limit=50', `/api/v1/catalogue/${encodeURIComponent(sku)}`]) { const raw = JSON.stringify((await A().req('GET', p)).body); assert.ok(!/on_hand|reorder_level|stock_low/.test(raw), p); }
  assert.ok(!/on_hand|reorder_level/.test(JSON.stringify((await cust.req('GET', '/api/v1/orders')).body)));
});
