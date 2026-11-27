// Order fulfilment: extended statuses, tracking details, append-only history (incl. system changes) and customer visibility.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
async function makeOrder(cust, mgr, s) {
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body;
  await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`); const r = await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' });
  return (await pool.query('SELECT id FROM orders WHERE quotation_id=$1', [q.id])).rows[0].id;
}

test('order moves through the fulfilment chain with tracking; every change is recorded', async () => {
  const s = await sku(), cust = A(), other = A(), mgr = A(), om = A(), eng = A();
  await cust.loginCustomer('ot-c@x.in', 'OT Co'); await other.loginCustomer('ot-o@x.in'); await mgr.loginStaff('ot-q@sri.in', 'quotation_manager'); await om.loginStaff('ot-m@sri.in', 'order_manager'); await eng.loginStaff('ot-e@sri.in', 'support_engineer');
  const id = await makeOrder(cust, mgr, s), st = (c, body) => c.req('PATCH', `/api/v1/admin/orders/${id}/status`, body);
  // validation and permissions
  assert.equal((await st(om, { status: 'dispatched' })).status, 409); // cannot skip payment confirmation
  assert.equal((await st(om, { status: 'teleported' })).status, 400); assert.equal((await st(om, { status: 'confirmed', surprise: 1 })).status, 400);
  assert.equal((await st(om, { status: 'confirmed', expected_delivery_date: '2026-13-45' })).status, 400); assert.equal((await st(om, { status: 'confirmed', tracking_number: '<script>' })).status, 400);
  assert.equal((await st(eng, { status: 'confirmed' })).status, 403); assert.equal((await st(cust, { status: 'confirmed' })).status, 403);
  // a system change (as the payment code does it, plain SQL without an actor) is still recorded
  await pool.query(`UPDATE orders SET status='confirmed' WHERE id=$1`, [id]);
  const chain = [['processing', 'Picked from stock'], ['ready_for_dispatch'], ['dispatched', 'Handed to courier', { carrier: 'Blue Dart', tracking_number: 'BD 123-456', expected_delivery_date: '2026-12-05' }], ['in_transit'], ['delivered'], ['installation_scheduled'], ['installation_completed'], ['completed']];
  for (const [status, note, tr] of chain) { const r = await st(om, { status, ...(note ? { note } : {}), ...(tr || {}) }); assert.equal(r.status, 200, status); }
  assert.equal((await st(om, { status: 'cancelled' })).status, 409); // completed is final
  // staff view: who and why
  const sv = (await om.req('GET', `/api/v1/orders/${id}`)).body; assert.deepEqual(sv.history.map(h => h.status), ['pending_payment', 'confirmed', ...chain.map(c => c[0])]);
  assert.equal(sv.history[1].by, null); assert.equal(sv.history[2].by, 'ot-m@sri.in'); assert.equal(sv.history[2].note, 'Picked from stock'); assert.deepEqual(sv.next_statuses, []);
  assert.equal(sv.carrier, 'Blue Dart'); assert.equal(sv.tracking_number, 'BD 123-456'); assert.equal(sv.expected_delivery_date, '2026-12-05');
  // customer view: own order, statuses and times only, tracking visible
  const cv = await cust.req('GET', `/api/v1/orders/${id}`); assert.equal(cv.status, 200); assert.equal(cv.body.tracking_number, 'BD 123-456');
  const raw = JSON.stringify(cv.body); assert.ok(!raw.includes('ot-m@sri.in') && !raw.includes('Picked from stock') && !raw.includes('Handed to courier') && !('next_statuses' in cv.body));
  assert.ok(cv.body.history.every(h => Object.keys(h).sort().join() === 'at,status'));
  assert.equal((await other.req('GET', `/api/v1/orders/${id}`)).status, 404); assert.equal((await cust.req('GET', '/api/v1/orders/not-a-uuid')).status, 404);
  const list = (await cust.req('GET', '/api/v1/orders')).body.items.find(o => o.id === id); assert.equal(list.status, 'completed'); assert.equal(list.carrier, 'Blue Dart');
  // history is append-only; audit rows exist
  await assert.rejects(() => pool.query('UPDATE order_status_history SET note=$1 WHERE order_id=$2', ['x', id]), /append-only/); await assert.rejects(() => pool.query('DELETE FROM order_status_history WHERE order_id=$1', [id]), /append-only/);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='order.status' AND entity_id=$1`, [id])).rows[0].n, chain.length);
});

test('tracking details can be edited without changing the status', async () => {
  const s = await sku(), cust = A(), mgr = A(), om = A(), eng = A(); await cust.loginCustomer('ot-c2@x.in', 'OT Co 2'); await mgr.loginStaff('ot-q2@sri.in', 'quotation_manager'); await om.loginStaff('ot-m2@sri.in', 'order_manager'); await eng.loginStaff('ot-e2@sri.in', 'support_engineer');
  const id = await makeOrder(cust, mgr, s), tk = (c, b) => c.req('PATCH', `/api/v1/admin/orders/${id}/tracking`, b);
  assert.equal((await tk(om, {})).status, 400); assert.equal((await tk(om, { carrier: 'DTDC', extra: 1 })).status, 400); assert.equal((await tk(eng, { carrier: 'DTDC' })).status, 403);
  assert.equal((await tk(om, { carrier: 'DTDC', expected_dispatch_date: '2026-12-01' })).status, 200);
  const o = (await pool.query('SELECT status,carrier,tracking_number,expected_dispatch_date::text d FROM orders WHERE id=$1', [id])).rows[0]; assert.deepEqual([o.status, o.carrier, o.tracking_number, o.d], ['pending_payment', 'DTDC', null, '2026-12-01']);
  assert.equal((await pool.query('SELECT count(*)::int n FROM order_status_history WHERE order_id=$1', [id])).rows[0].n, 0);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='order.tracking' AND entity_id=$1`, [id])).rows[0].n, 1);
  assert.equal((await om.req('PATCH', '/api/v1/admin/orders/00000000-0000-0000-0000-000000000000/tracking', { carrier: 'X' })).status, 404);
});
