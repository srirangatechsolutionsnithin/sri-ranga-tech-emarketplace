// CSV export of reports: same numbers as the JSON, role limits preserved, formula-injection safe, audited.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { csv, reportRows } = await import('../src/csv.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const get = (c, q) => fetch(app.base + '/api/v1/admin/reports' + q, { headers: { cookie: c.cookie } });

test('csv helper quotes cells and neutralises spreadsheet formulas', () => {
  assert.equal(csv([['a', 'b,c', 'd"e', '=1+1', '@x', '-5', '+1', 'ok']]), `a,"b,c","d""e",'=1+1,'@x,'-5,'+1,ok\r\n`);
  assert.equal(csv([[null, undefined, 0]]), ',,0\r\n');
});

test('csv export: headers, content, audit, validation, and the same role limits as the screen', async () => {
  const fin = A(), om = A(), cust = A(), anon = A(); await fin.loginStaff('rc-f@sri.in', 'finance_manager'); await om.loginStaff('rc-o@sri.in', 'order_manager'); await cust.loginCustomer('rc-c@x.in', 'Rc Co');
  const j = (await fin.req('GET', '/api/v1/admin/reports')).body;
  const r = await get(fin, `?format=csv&from=${j.from}&to=${j.to}`); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/); assert.match(r.headers.get('content-disposition'), /attachment; filename="Sri-Ranga-Tech-Emarket_Management-Report_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}\.csv"/); assert.equal(r.headers.get('cache-control'), 'no-store');
  const buf = Buffer.from(await r.arrayBuffer()); assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM so Excel reads rupee text'); const t = buf.toString('utf8'); for (const h of ['Summary', 'Orders by status', 'GST on issued documents', 'Product performance', 'Supplier performance', 'Gross margin (internal)']) assert.ok(t.includes(h), h);
  assert.ok(t.includes(`Orders (not cancelled),${j.sales.orders}`));
  assert.equal(Number((await pool.query(`SELECT count(*) n FROM audit_log WHERE action='report.export' AND detail->>'format'='csv'`)).rows[0].n) >= 1, true);
  // order manager has report:read but not margin:read: no margin section, no purchase column
  const t2 = await (await get(om, '?format=csv')).text(); assert.ok(!t2.includes('Gross margin'), 'no margin for order manager'); assert.ok(!t2.includes('Purchase total'), 'no supplier spend for order manager');
  assert.equal((await get(fin, '?format=xml')).status, 400); assert.equal((await get(fin, '?format=csv&from=2026-12-05&to=2026-01-01')).status, 400);
  assert.equal((await get(cust, '?format=csv')).status, 403); assert.equal((await get(anon, '?format=csv')).status, 401);
  assert.equal((await fin.req('GET', '/api/v1/admin/reports')).status, 200, 'JSON unchanged');
});

test('reportRows lists supplier spend only when present in the payload', () => {
  const base = { from: '2026-01-01', to: '2026-01-31', sales: { orders: 1, total_paise: 100, paid_paise: 0 }, rfq: { received: 1, quoted: 1, converted: 1, conversion_bps: 10000 }, outstanding: { orders: 0, total_paise: 0 }, orders_by_status: [], gst: { invoices: {}, credit_notes: {} }, products: { top: [{ sku: '=cmd', name: 'N', orders: 1, units: 1, revenue_ex_gst_paise: 5 }] } };
  const a = csv(reportRows({ ...base, suppliers: { items: [{ supplier: 'S', items: 1, open: 0, received: 1, cancelled: 0, avg_days_to_confirm: 2 }] } })); assert.ok(!a.includes('Purchase total')); assert.ok(a.includes("'=cmd"));
  const b = csv(reportRows({ ...base, suppliers: { items: [{ supplier: 'S', items: 1, open: 0, received: 1, cancelled: 0, avg_days_to_confirm: 2, purchase_total_paise: 12345 }] } })); assert.ok(b.includes('Purchase total (INR)') && b.includes('123.45'));
});

test('GST sales register CSV: header, totals rows, audit, validation and access', async () => {
  const fin = A(), om = A(), cust = A(), anon = A(); await fin.loginStaff('gr-f@sri.in', 'finance_manager'); await om.loginStaff('gr-o@sri.in', 'order_manager'); await cust.loginCustomer('gr-c@x.in', 'Gr Co');
  const gr = (c, q = '') => fetch(app.base + '/api/v1/admin/reports/gst-register' + q, { headers: c.cookie ? { cookie: c.cookie } : {} });
  const r = await gr(fin, '?from=2026-01-01&to=2026-12-31'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/csv/); assert.match(r.headers.get('content-disposition'), /attachment; filename="Sri-Ranga-Tech-Emarket_GST-Register_2026-01-01_to_2026-12-31\.csv"/); assert.equal(r.headers.get('cache-control'), 'no-store');
  const buf = Buffer.from(await r.arrayBuffer()); assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]); const t = buf.toString('utf8');
  for (const h of ['GST sales register', 'not a GST return', 'Document no.', 'Customer GSTIN', 'GST rate %', 'Invoices total', 'Credit notes total']) assert.ok(t.includes(h), h);
  assert.equal((await gr(om)).status, 200); assert.equal((await gr(cust)).status, 403); assert.equal((await gr(anon)).status, 401);
  assert.equal((await gr(fin, '?from=2026-12-05&to=2026-01-01')).status, 400); assert.equal((await gr(fin, '?from=2026-01-01&to=2026-12-31&x=1')).status, 400); assert.equal((await gr(fin, '?from=2020-01-01&to=2030-12-31')).status, 400);
  assert.ok(Number((await pool.query(`SELECT count(*) n FROM audit_log WHERE action='report.export' AND detail->>'format'='gst-register'`)).rows[0].n) >= 1);
});
