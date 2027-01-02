// CSV download of the Orders & invoices register: same rows as the screen, permission-gated, safe in spreadsheets, audited.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const get = (c, q) => fetch(app.base + '/api/v1/admin/orders' + q, { headers: { cookie: c.cookie } });

test('orders CSV: columns, content, formula safety, permission, audit; JSON unchanged', async () => {
  const cust = A(), qm = A(), om = A(), sup = A(), anon = A();
  await cust.loginCustomer('oc-c@x.in', '=HYPERLINK("x")'); await qm.loginStaff('oc-q@sri.in', 'quotation_manager'); await om.loginStaff('oc-o@sri.in', 'order_manager'); await sup.loginStaff('oc-s@sri.in', 'support_engineer');
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' ORDER BY sku LIMIT 1`)).rows[0].sku;
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 2 }], delivery_location: 'Hebbal', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku, qty: 2, unit_price_paise: 123456 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  const orderId = (await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).body.order_id; assert.ok(orderId);
  await pool.query(`UPDATE users SET organisation='=HYPERLINK("x")' WHERE email='oc-c@x.in'`);

  const r = await get(om, '?format=csv'); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/); assert.match(r.headers.get('content-disposition'), /attachment; filename="Sri-Ranga-Tech-Emarket_Orders-and-Invoices-Register_\d{4}-\d{2}-\d{2}\.csv"/); assert.equal(r.headers.get('cache-control'), 'no-store');
  const buf = Buffer.from(await r.arrayBuffer()); assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]); const t = buf.toString('utf8');
  assert.ok(t.split('\r\n')[0].includes('Order,Date,Customer organisation,Status,Payment,Total incl. GST (INR)'));
  const row = t.split('\r\n').find(l => l.startsWith(orderId)); assert.ok(row, 'order row present');
  const total = (await pool.query('SELECT total_paise FROM orders WHERE id=$1', [orderId])).rows[0].total_paise; assert.ok(row.includes((total / 100).toFixed(2)), 'amount in rupees');
  assert.ok(row.includes(`,"'=HYPERLINK(""x"")"`) || row.includes(`,'=HYPERLINK`) || row.includes(`'=HYPERLINK`), 'formula neutralised'); assert.ok(!/,=HYPERLINK/.test(row));
  assert.ok(!/margin|purchase_cost|supplier/i.test(t.split('\r\n')[0]), 'no internal cost columns');
  assert.ok(Number((await pool.query(`SELECT count(*) n FROM audit_log WHERE action='orders.export'`)).rows[0].n) >= 1);
  assert.equal((await get(sup, '?format=csv')).status, 403, 'support engineer has no order:read'); assert.equal((await get(cust, '?format=csv')).status, 403); assert.equal((await get(anon, '?format=csv')).status, 401);
  const j = await om.req('GET', '/api/v1/admin/orders'); assert.equal(j.status, 200); assert.ok(j.body.items.some(o => o.id === orderId), 'JSON unchanged');
});
