// GST sales register, line-level view (?detail=lines): one row per invoice line with HSN/SAC and quantity; totals agree with the document view; the default view is unchanged.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = (await import('node:crypto')).randomBytes(32).toString('hex'); process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), P = '/api/v1';
const get = async (c, q) => { const r = await fetch(app.base + `${P}/admin/reports/gst-register` + q, { headers: c?.cookie ? { cookie: c.cookie } : {} }); return { r, t: Buffer.from(await r.arrayBuffer()).toString('utf8') }; };
const cells = (t, label) => t.split('\n').find(l => l.startsWith(label))?.split(',');

test('line-level register: a row per invoice line, totals match the document view, access and validation', async () => {
  const cust = A(), mgr = A(), fin = A(), om = A(), anon = A();
  await cust.loginCustomer('gl-c@x.in', 'GL Co'); await mgr.loginStaff('gl-q@sri.in', 'quotation_manager'); await fin.loginStaff('gl-f@sri.in', 'finance_manager'); await om.loginStaff('gl-o@sri.in', 'order_manager');
  await cust.req('PATCH', `${P}/me`, { full_name: 'Asha Rao', billing_address: '12 MG Road, Bengaluru', billing_state: '29', billing_pincode: '560001', phone: '+91 98000 00000' });
  const skus = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 2`)).rows.map(r => r.sku);
  const rfq = (await cust.req('POST', `${P}/rfqs`, { items: skus.map(sku => ({ sku, qty: 1 })), delivery_location: 'Whitefield, Bengaluru', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `${P}/admin/rfqs/${rfq.id}/quotations`, { lines: skus.map(sku => ({ sku, qty: 3, unit_price_paise: 1234567 })), subject: 'Lines register test', hardware_days: 7, install_days: 3, workmanship_months: 12 })).body;
  await mgr.req('POST', `${P}/admin/quotations/${q.id}/send`);
  const acc = (await cust.req('POST', `${P}/quotations/${q.id}/respond`, { decision: 'accept' })).body;
  const inv = await fin.req('POST', `${P}/admin/orders/${acc.order_id}/invoice`, {}); assert.equal(inv.status, 201, JSON.stringify(inv.body));
  const nLines = Number((await pool.query(`SELECT count(*) n FROM invoice_lines WHERE invoice_id=$1`, [inv.body.id])).rows[0].n); assert.ok(nLines >= 2);
  const win = '?from=2020-01-01&to=2020-12-31'; const today = (await pool.query(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text d`)).rows[0].d, range = `?from=${today}&to=${today}`;

  const L = await get(fin, range + '&detail=lines'); assert.equal(L.r.status, 200); assert.match(L.r.headers.get('content-type'), /text\/csv/); assert.match(L.r.headers.get('content-disposition'), /Sri-Ranga-Tech-Emarket_GST-Register-Line-Details_/); assert.equal(L.r.headers.get('cache-control'), 'no-store');
  for (const h of ['line level', 'HSN/SAC', 'Qty', 'Rate (INR)', 'Description', 'not a GST return']) assert.ok(L.t.includes(h), h);
  const rows = L.t.split('\n').filter(l => l.startsWith('Invoice,' + inv.body.number)); assert.equal(rows.length, nLines, 'one row per invoice line');
  assert.ok(rows.every(r => r.includes(',3,')), 'quantity 3 shown on each line');

  const D = await get(fin, range); assert.equal(D.r.status, 200); assert.ok(!D.t.includes('HSN/SAC') && !D.t.includes('line level') && D.t.includes('Invoices total'), 'the default view is still the document view');
  const tl = cells(L.t, 'Invoices total'), td = cells(D.t, 'Invoices total');
  assert.equal(tl[13], td[8], 'taxable total matches'); assert.equal(tl[14], td[9], 'CGST total matches'); assert.equal(tl[15], td[10], 'SGST total matches'); assert.equal(tl[16], td[11], 'IGST total matches');
  assert.equal((await get(fin, win + '&detail=lines')).t.split('\n').filter(l => l.startsWith('Invoice,')).length, 0, 'an empty period has no rows');

  assert.equal((await get(om, range + '&detail=lines')).r.status, 200); assert.equal((await get(cust, range + '&detail=lines')).r.status, 403); assert.equal((await get(anon, range + '&detail=lines')).r.status, 401);
  assert.equal((await get(fin, range + '&detail=bogus')).r.status, 400); assert.equal((await get(fin, range + '&detail=lines&x=1')).r.status, 400); assert.equal((await get(fin, '?from=2020-01-01&to=2030-12-31&detail=lines')).r.status, 400);
  assert.ok(Number((await pool.query(`SELECT count(*) n FROM audit_log WHERE action='report.export' AND detail->>'format'='gst-register-lines'`)).rows[0].n) >= 1);
});
