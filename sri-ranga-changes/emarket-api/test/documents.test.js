import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { rupeesInWords } = await import('../src/documents/words.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const text = buf => { try { return execFileSync('pdftotext', ['-layout', '-', '-'], { input: buf }).toString(); } catch { return null; } };
const pdf = async (c, path) => { const r = await fetch(app.base + path, { headers: { cookie: c.cookie } }); return { r, buf: Buffer.from(await r.arrayBuffer()) }; };

test('amount in words uses lakh and crore', () => {
  assert.equal(rupeesInWords(0), 'Zero Rupees Only'); assert.equal(rupeesInWords(3127000), 'Thirty One Thousand Two Hundred Seventy Rupees Only');
  assert.equal(rupeesInWords(1234567800), 'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees Only'); assert.equal(rupeesInWords(5050), 'Fifty Rupees and Fifty Paise Only');
});
test('quotation PDF, tax invoice PDF, numbering, round-off, immutability and access control', async () => {
  const cust = A(), other = A(), mgr = A(), fin = A();
  await cust.loginCustomer('doc@x.in', 'Acme Pvt Ltd'); await other.loginCustomer('doc2@x.in'); await mgr.loginStaff('qm@sri.in', 'quotation_manager'); await fin.loginStaff('fin@sri.in', 'finance_manager');
  await cust.req('PATCH', '/api/v1/me', { full_name: 'Asha Rao', billing_address: '12 MG Road, Bengaluru', billing_state: '29', billing_pincode: '560001', phone: '+91 98000 00000' });
  const skus = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 2`)).rows.map(r => r.sku);
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: skus.map(sku => ({ sku, qty: 1 })), delivery_location: 'Whitefield, Bengaluru', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: skus.map(sku => ({ sku, qty: 3, unit_price_paise: 1234567 })), discount_paise: 10001, installation_charge_paise: 250000, subject: 'Supply and installation of switching at Whitefield', hardware_days: 7, install_days: 3, workmanship_months: 12 })).body;
  assert.match(q.number, /^SRTS\/QTN\/\d{4}\/\d{3}$/);
  assert.equal((await pdf(cust, `/api/v1/quotations/${q.id}/pdf`)).r.status, 404); // draft hidden from customer
  const sp = await pdf(mgr, `/api/v1/quotations/${q.id}/pdf`); assert.equal(sp.r.status, 200); assert.equal(sp.r.headers.get('content-type'), 'application/pdf'); assert.equal(sp.buf.subarray(0, 4).toString(), '%PDF');
  await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  const cp = await pdf(cust, `/api/v1/quotations/${q.id}/pdf`); assert.equal(cp.r.status, 200); assert.equal((await pdf(other, `/api/v1/quotations/${q.id}/pdf`)).r.status, 404);
  const qt = text(cp.buf);
  if (qt) for (const s of ['Quotation', q.number, 'Acme Pvt Ltd', 'Asha Rao', 'Hardware & licences subtotal', 'GRAND TOTAL', 'CGST @ 9%', 'SGST @ 9%', 'Amount in words', 'Prepared by', 'Nithin P', '7 days from advance']) assert.ok(qt.includes(s), 'quotation PDF missing: ' + s);
  const acc = (await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).body;
  assert.equal((await cust.req('POST', `/api/v1/admin/orders/${acc.order_id}/invoice`, {})).status, 403);
  const inv = await fin.req('POST', `/api/v1/admin/orders/${acc.order_id}/invoice`, { po_no: 'PO-77', po_date: '2026-11-02', transport_mode: 'Road' });
  assert.equal(inv.status, 201); assert.match(inv.body.number, /^\d{6}_SRE_\d{5}$/); assert.equal(inv.body.number.length, 16); assert.equal(inv.body.total_paise % 100, 0);
  assert.equal((await fin.req('POST', `/api/v1/admin/orders/${acc.order_id}/invoice`, {})).status, 409);
  const row = (await pool.query('SELECT * FROM invoices WHERE id=$1', [inv.body.id])).rows[0];
  assert.equal(row.total_paise, row.taxable_paise + row.cgst_paise + row.sgst_paise + row.igst_paise + row.round_off_paise); assert.equal(row.gross_paise - row.discount_paise, row.taxable_paise);
  await assert.rejects(pool.query('UPDATE invoices SET total_paise=1 WHERE id=$1', [inv.body.id]), /immutable|cannot be changed/);
  await assert.rejects(pool.query('DELETE FROM invoice_lines WHERE invoice_id=$1', [inv.body.id]));
  const ip = await pdf(cust, `/api/v1/invoices/${inv.body.id}/pdf`); assert.equal(ip.r.status, 200); assert.equal(ip.buf.subarray(0, 4).toString(), '%PDF'); assert.equal((await pdf(other, `/api/v1/invoices/${inv.body.id}/pdf`)).r.status, 404);
  const it = text(ip.buf);
  if (it) for (const s of ['SRI RANGA ENTERPRISES', 'TAX INVOICE', inv.body.number, 'PO-77', 'Intra-state (CGST + SGST)', 'GRAND TOTAL', 'Round off', 'UNION BANK', 'Goods once sold will not be taken back', 'Rupees']) assert.ok(it.includes(s), 'invoice PDF missing: ' + s);
  if (!qt) console.log('pdftotext not installed: PDF text assertions skipped');
  require_write(sp.buf, 'quotation'); require_write(ip.buf, 'invoice');
});
import fs from 'node:fs';
function require_write(buf, n) { if (process.env.KEEP_PDF) fs.writeFileSync(`/tmp/${n}.pdf`, buf); }
