// Product and supplier performance reports: numbers against the database, date range, cancelled exclusions, and permissions (supplier spend only with margin access).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
async function order(cust, qm, s, price, qty) {
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty, unit_price_paise: price }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' }); return (await pool.query('SELECT id, quotation_id FROM orders WHERE quotation_id=$1', [q.id])).rows[0];
}
const rep = (c, q = '') => c.req('GET', '/api/v1/admin/reports' + q);

test('product performance: units and sales excl. GST per SKU, cancelled orders excluded, services shown separately', async () => {
  const s = await sku(), cust = A(), qm = A(), om = A(); await cust.loginCustomer('pr-c@x.in', 'Pr Co'); await qm.loginStaff('pr-q@sri.in', 'quotation_manager'); await om.loginStaff('pr-o@sri.in', 'order_manager');
  const base = (await rep(om)).body.products.top.find(x => x.sku === s) ?? { orders: 0, units: 0, revenue_ex_gst_paise: 0 };
  // large prices so this SKU is in the top 10 even when the scratch database holds orders from other test files
  const X = 3_000_000_000, Y = 1_500_000_000, o1 = await order(cust, qm, s, X, 2), o2 = await order(cust, qm, s, Y, 1), o3 = await order(cust, qm, s, 4_000_000_000, 5);
  await pool.query(`UPDATE orders SET status='cancelled' WHERE id=$1`, [o3.id]);
  await pool.query(`INSERT INTO quotation_lines(quotation_id,line_no,sku,description,qty,unit_paise,gst_bps,taxable_paise,cgst_paise,sgst_paise,igst_paise) VALUES($1,99,NULL,'Installation',1,70000,1800,70000,0,0,0)`, [o1.quotation_id]);
  const r = (await rep(om)).body, p = r.products.top.find(x => x.sku === s);
  assert.equal(p.orders - base.orders, 2); assert.equal(p.units - base.units, 3); assert.equal(p.revenue_ex_gst_paise - base.revenue_ex_gst_paise, 2 * X + Y, 'cancelled order not counted');
  assert.ok(r.products.services_and_custom_ex_gst_paise >= 70000);
  const none = (await rep(om, '?from=2001-01-01&to=2001-01-31')).body; assert.deepEqual(none.products.top, []); assert.equal(none.products.services_and_custom_ex_gst_paise, 0); assert.deepEqual(none.suppliers.items, []);
  assert.equal(JSON.stringify(r.products).match(/margin|gross_profit|cost/i), null, 'no cost or margin in product performance');
});

test('supplier performance: counts and confirmation time from procurement rows; spend only for margin roles; nothing for others', async () => {
  const s = await sku(), cust = A(), qm = A(), om = A(), fin = A(), aud = A(), sales = A(); await cust.loginCustomer('sp-c@x.in', 'Sp Co'); await qm.loginStaff('sp-q@sri.in', 'quotation_manager'); await om.loginStaff('sp-o@sri.in', 'order_manager'); await fin.loginStaff('sp-f@sri.in', 'finance_manager'); await aud.loginStaff('sp-a@sri.in', 'auditor'); await sales.loginStaff('sp-s@sri.in', 'sales_manager');
  const o = await order(cust, qm, s, 100000, 1); const v = (await pool.query(`INSERT INTO vendors(name,kind,status) VALUES('Report Supplier Ltd','distributor','active') RETURNING id`)).rows[0].id;
  const row = (st, cost, days) => pool.query(`INSERT INTO order_procurement(order_id,vendor_id,status,purchase_cost_paise,created_at,supplier_confirmed_at) VALUES($1,$2,$3,$4,now(),${days == null ? 'NULL' : `now()+interval '${days} days'`})`, [o.id, v, st, cost]);
  await row('received', 60000, 2); await row('po_created', 30000, 4); await row('cancelled', 99999, null); await row('pending', null, null);
  const get = async c => (await rep(c)).body.suppliers.items.find(x => x.supplier === 'Report Supplier Ltd');
  const x = await get(om); assert.equal(x.items, 4); assert.equal(x.received, 1); assert.equal(x.cancelled, 1); assert.equal(x.open, 2); assert.equal(x.confirmed, 2); assert.equal(x.avg_days_to_confirm, 3); assert.equal(x.kind, 'distributor');
  assert.equal(x.purchase_total_paise, undefined, 'order manager does not see supplier spend');
  const f = await get(fin); assert.equal(f.purchase_total_paise, 90000, 'cancelled row not counted in spend');
  assert.ok((await get(aud)), 'auditor can read the report'); assert.equal((await get(aud)).purchase_total_paise, undefined);
  for (const c of [sales, cust]) assert.equal((await rep(c)).status, 403); assert.equal((await rep(A())).status, 401);
  assert.equal(JSON.stringify((await rep(om)).body).includes('purchase_total_paise'), false);
});
