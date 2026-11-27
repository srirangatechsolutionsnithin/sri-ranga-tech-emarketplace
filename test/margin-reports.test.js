// Margin calculator, per-order margin and reports: permissions, numbers against the database, no margin outside finance.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
const KEYS = /margin|gross_profit|cost_paise|markup/i; const keysOf = (o, a = []) => { if (Array.isArray(o)) o.forEach(x => keysOf(x, a)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { a.push(k); keysOf(v, a); } return a; };
async function order(cust, qm, s, price = 100000, qty = 2) {
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty, unit_price_paise: price }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' }); return { rfq, q, id: (await pool.query('SELECT id FROM orders WHERE quotation_id=$1', [q.id])).rows[0].id };
}

test('calculator: strict permissions, validation, and the same numbers as the unit maths', async () => {
  const fin = A(), om = A(), aud = A(), sales = A(), cust = A(); await fin.loginStaff('mr-f@sri.in', 'finance_manager'); await om.loginStaff('mr-o@sri.in', 'order_manager'); await aud.loginStaff('mr-a@sri.in', 'auditor'); await sales.loginStaff('mr-s@sri.in', 'sales_manager'); await cust.loginCustomer('mr-c@x.in', 'MR Co');
  const body = { purchase_paise: 8_000_000, freight_paise: 200_000, other_cost_paise: 50_000, selling_paise: 10_000_000, discount_paise: 500_000, service_paise: 300_000, gst_bps: 1800 }, url = '/api/v1/admin/margin/calculate';
  for (const c of [om, aud, sales, cust]) assert.equal((await c.req('POST', url, body)).status, 403); assert.equal((await A().req('POST', url, body)).status, 401);
  const ok = await fin.req('POST', url, body); assert.equal(ok.status, 200); assert.deepEqual(ok.body, { procurement_cost_paise: 8_250_000, selling_ex_gst_paise: 9_800_000, gst_paise: 1_764_000, selling_incl_gst_paise: 11_564_000, gross_profit_paise: 1_550_000, margin_bps: 1582, markup_bps: 1879 });
  for (const b of [{}, { selling_paise: -1 }, { selling_paise: 1.5 }, { selling_paise: 1, gst_bps: 5000 }, { selling_paise: 1, surprise: 1 }, { selling_paise: 100_000_000_001 }]) assert.equal((await fin.req('POST', url, b)).status, 400, JSON.stringify(b));
  const d = await fin.req('POST', url, { selling_paise: 100, discount_paise: 101 }); assert.equal(d.status, 400); assert.equal(d.body.error, 'discount_exceeds_selling');
});

test('per-order margin uses recorded purchase costs and says so when there are none', async () => {
  const s = await sku(), cust = A(), qm = A(), fin = A(), om = A(); await cust.loginCustomer('mr-c2@x.in', 'MR Co 2'); await qm.loginStaff('mr-q2@sri.in', 'quotation_manager'); await fin.loginStaff('mr-f2@sri.in', 'finance_manager'); await om.loginStaff('mr-o2@sri.in', 'order_manager');
  const o = await order(cust, qm, s, 100000, 2), url = `/api/v1/admin/orders/${o.id}/margin`, rev = Number((await pool.query('SELECT taxable_paise t FROM quotations WHERE id=$1', [o.q.id])).rows[0].t);
  assert.equal(rev, 200000); assert.equal((await om.req('GET', url)).status, 403); assert.equal((await cust.req('GET', url)).status, 403); assert.equal((await fin.req('GET', '/api/v1/admin/orders/00000000-0000-0000-0000-000000000000/margin')).status, 404);
  const none = (await fin.req('GET', url)).body; assert.deepEqual([none.cost_rows, none.cost_paise, none.gross_profit_paise, none.margin_bps], [0, null, null, null]); assert.equal(none.revenue_ex_gst_paise, rev);
  const pr = p => om.req('POST', `/api/v1/admin/orders/${o.id}/procurement`, p); await pr({ purchase_cost_paise: 120000 }); await pr({ purchase_cost_paise: 30000, note: 'freight' }); const dead = (await pr({ purchase_cost_paise: 999999 })).body.id; await om.req('PATCH', `/api/v1/admin/procurement/${dead}`, { status: 'cancelled' });
  const m = (await fin.req('GET', url)).body; assert.deepEqual([m.cost_rows, m.cost_paise, m.gross_profit_paise, m.margin_bps], [2, 150000, 50000, 2500]); // cancelled supplier order ignored
});

test('reports: real numbers, correct ranges, margin only for finance', async () => {
  const s = await sku(), cust = A(), qm = A(), fin = A(), om = A(), aud = A(), sales = A(); await cust.loginCustomer('mr-c3@x.in', 'MR Co 3'); await qm.loginStaff('mr-q3@sri.in', 'quotation_manager'); await fin.loginStaff('mr-f3@sri.in', 'finance_manager'); await om.loginStaff('mr-o3@sri.in', 'order_manager'); await aud.loginStaff('mr-a3@sri.in', 'auditor'); await sales.loginStaff('mr-s3@sri.in', 'sales_manager');
  const R = (c, q = '') => c.req('GET', '/api/v1/admin/reports' + q);
  assert.equal((await R(sales)).status, 403); assert.equal((await R(cust)).status, 403); assert.equal((await R(A())).status, 401);
  for (const q of ['?from=2026-02-31x', '?from=2026-05-01&to=2026-04-01', '?from=2024-01-01&to=2026-01-01', '?bogus=1']) assert.equal((await R(fin, q)).status, 400, q);
  const before = (await R(fin)).body; assert.match(before.from, /^\d{4}-\d{2}-\d{2}$/);
  // an order that is paid and invoiced, one left unpaid, one cancelled, one RFQ that stays unquoted
  const paid = await order(cust, qm, s, 100000, 2), unpaid = await order(cust, qm, s, 50000, 1), gone = await order(cust, qm, s, 70000, 1);
  await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Mysuru', place_of_supply: '29' });
  await pool.query(`UPDATE orders SET payment_status='paid', status='confirmed' WHERE id=$1`, [paid.id]); await pool.query(`UPDATE orders SET status='cancelled' WHERE id=$1`, [gone.id]);
  const inv = (await fin.req('POST', `/api/v1/admin/orders/${paid.id}/invoice`, {})); assert.ok([200, 201].includes(inv.status), `invoice status ${inv.status}`);
  await om.req('POST', `/api/v1/admin/orders/${paid.id}/procurement`, { purchase_cost_paise: 150000 });
  const after = (await R(fin)).body, dl = (a, b) => b - a;
  assert.equal(dl(before.sales.orders, after.sales.orders), 2); // cancelled order not counted
  const tot = async id => Number((await pool.query('SELECT total_paise t FROM orders WHERE id=$1', [id])).rows[0].t);
  assert.equal(dl(before.sales.total_paise, after.sales.total_paise), (await tot(paid.id)) + (await tot(unpaid.id))); assert.equal(dl(before.sales.paid_paise, after.sales.paid_paise), await tot(paid.id));
  assert.equal(dl(before.rfq.received, after.rfq.received), 4); assert.equal(dl(before.rfq.quoted, after.rfq.quoted), 3); assert.equal(dl(before.rfq.converted, after.rfq.converted), 3);
  assert.equal(after.rfq.conversion_bps, Math.round(after.rfq.converted * 10000 / after.rfq.received));
  assert.equal(dl(before.outstanding.orders, after.outstanding.orders), 1); assert.equal(dl(before.outstanding.total_paise, after.outstanding.total_paise), await tot(unpaid.id));
  assert.equal(after.orders_by_status.find(x => x.status === 'cancelled').n - (before.orders_by_status.find(x => x.status === 'cancelled')?.n ?? 0), 1);
  const ti = (await pool.query('SELECT taxable_paise t, total_paise g FROM invoices WHERE order_id=$1', [paid.id])).rows[0]; assert.equal(dl(before.gst.invoices.documents, after.gst.invoices.documents), 1); assert.equal(dl(before.gst.invoices.taxable_paise, after.gst.invoices.taxable_paise), Number(ti.t)); assert.equal(dl(before.gst.invoices.total_paise, after.gst.invoices.total_paise), Number(ti.g));
  // margin: only orders with a recorded cost; the other two are reported as missing a cost
  assert.equal(after.margin.orders_counted - before.margin.orders_counted, 1); assert.equal(after.margin.cost_paise - before.margin.cost_paise, 150000); assert.equal(after.margin.revenue_ex_gst_paise - before.margin.revenue_ex_gst_paise, 200000);
  // an empty far-away range is honest zeros, not an error
  const none = (await R(fin, '?from=2020-01-01&to=2020-01-31')).body; assert.deepEqual([none.sales.orders, none.rfq.received, none.rfq.conversion_bps, none.margin.margin_bps, none.margin.orders_counted], [0, 0, null, null, 0]);
  // margin is for finance only: order manager and auditor get the rest of the report with no margin or cost figures at all
  for (const c of [om, aud]) { const r = await R(c); assert.equal(r.status, 200); assert.equal(r.body.margin, undefined); assert.ok(!keysOf(r.body).some(k => KEYS.test(k)), `margin keys leaked to ${c === om ? 'order_manager' : 'auditor'}`); assert.equal(r.body.sales.orders, after.sales.orders); }
});
