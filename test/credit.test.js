import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
const fake = { calls: [], n: 0, refunds: 0 }; const KEY = 'rzp_test_key', SECRET = 'keysecret_test_0123456789', WH = 'whsec_test_0123456789';
const rz = http.createServer((req, res) => { let b = ''; req.on('data', d => (b += d)); req.on('end', () => { fake.calls.push({ url: req.url, body: JSON.parse(b || '{}') });
  const ok = x => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(x));
  if (req.url === '/v1/orders') return ok({ id: 'order_C' + ++fake.n, amount: JSON.parse(b).amount, currency: 'INR' });
  if (/^\/v1\/payments\/.+\/refund$/.test(req.url)) return ok({ id: 'rfnd_' + ++fake.refunds, status: 'processed' }); res.writeHead(404).end('{}'); }); });
await new Promise(r => rz.listen(0, r));
Object.assign(process.env, { PAYMENT_WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef', AUTH_RATE_MAX: '1000', RAZORPAY_KEY_ID: KEY, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WH, RAZORPAY_API_BASE: `http://127.0.0.1:${rz.address().port}` });
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { hmac } = await import('../src/payments.js'); const { computeCredit } = await import('../src/credit.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); rz.close(); });
const text = buf => { try { return execFileSync('pdftotext', ['-layout', '-', '-'], { input: buf }).toString(); } catch { return null; } };
let seq = 0;
async function invoiced() { // customer pays for a 2-line order (3 x 10,000 + 1 x 5,000, 18% GST) and finance issues the invoice
  const n = ++seq, cust = new Client(app.base), mgr = new Client(app.base), fin = new Client(app.base); await cust.loginCustomer(`cn${n}@x.in`, 'Credit Co'); await mgr.loginStaff(`cnq${n}@sri.in`, 'quotation_manager'); await fin.loginStaff(`cnf${n}@sri.in`, 'finance_manager');
  const [s1, s2] = (await pool.query(`SELECT sku FROM products WHERE kind='product' ORDER BY sku LIMIT 2`)).rows.map(r => r.sku);
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s1, qty: 3 }, { sku: s2, qty: 1 }], delivery_location: 'Hebbal', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s1, qty: 3, unit_price_paise: 1000000 }, { sku: s2, qty: 1, unit_price_paise: 500000 }] })).body; await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  const orderId = (await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).body.order_id;
  const gid = (await cust.req('POST', `/api/v1/orders/${orderId}/pay`)).body.gateway_order_id, pid = 'pay_C' + n;
  await cust.req('POST', `/api/v1/orders/${orderId}/pay/verify`, { razorpay_payment_id: pid, razorpay_order_id: gid, razorpay_signature: hmac(SECRET, `${gid}|${pid}`) });
  const inv = (await fin.req('POST', `/api/v1/admin/orders/${orderId}/invoice`, {})).body; return { cust, fin, mgr, orderId, inv };
}
const status = async id => (await pool.query('SELECT payment_status FROM orders WHERE id=$1', [id])).rows[0].payment_status;

test('credit maths: proportional for part quantities, exact remainder on the last unit, never above the invoice', () => {
  const lines = [{ line_no: 1, description: 'A', hsn_sac: '8517', qty: 3, rate_paise: 33334, gst_bps: 1800, taxable_paise: 100001, cgst_paise: 9000, sgst_paise: 9000, igst_paise: 0 }], invoice = { total_paise: 118001 };
  const a = computeCredit({ invoice, lines, prior: new Map(), priorTotal: 0, requested: [{ invoice_line_no: 1, qty: 1 }] });
  assert.equal(a.lines[0].taxable, 33334); assert.equal(a.total % 100, 0);
  const prior = new Map([[1, { qty: 1, taxable: a.taxable, cgst: a.cgst, sgst: a.sgst, igst: a.igst }]]);
  const b = computeCredit({ invoice, lines, prior, priorTotal: a.total, requested: [{ invoice_line_no: 1, qty: 2 }] });
  assert.equal(a.taxable + b.taxable, 100001); assert.equal(a.cgst + b.cgst, 9000); assert.equal(a.total + b.total, 118001);
  assert.throws(() => computeCredit({ invoice, lines, prior, priorTotal: a.total, requested: [{ invoice_line_no: 1, qty: 3 }] }), /qty_exceeds_remaining/);
  assert.throws(() => computeCredit({ invoice, lines, prior: new Map(), priorTotal: 0, requested: [{ invoice_line_no: 1, qty: 1 }, { invoice_line_no: 1, qty: 1 }] }), /duplicate_line/);
});
test('credit note, PDF, access control, refund, webhook and full-credit totals', async () => {
  const { cust, fin, mgr, orderId, inv } = await invoiced(); assert.equal(inv.total_paise, 4130000); assert.equal(await status(orderId), 'paid');
  const other = new Client(app.base); await other.loginCustomer('cn-other@x.in');
  assert.equal((await mgr.req('POST', `/api/v1/admin/invoices/${inv.id}/credit-notes`, { reason: 'x y z', lines: [{ invoice_line_no: 1, qty: 1 }] })).status, 403); assert.equal((await cust.req('POST', `/api/v1/admin/invoices/${inv.id}/credit-notes`, { reason: 'x y z', lines: [{ invoice_line_no: 1, qty: 1 }] })).status, 403);
  assert.equal((await fin.req('POST', `/api/v1/admin/invoices/${inv.id}/credit-notes`, { reason: 'Too many', lines: [{ invoice_line_no: 1, qty: 4 }] })).body.error, 'qty_exceeds_remaining');
  const c1 = (await fin.req('POST', `/api/v1/admin/invoices/${inv.id}/credit-notes`, { reason: 'One unit returned', lines: [{ invoice_line_no: 1, qty: 1 }] })).body; assert.match(c1.number, /^SRTS-CN-\d{6}-\d{3}$/); assert.equal(c1.total_paise, 1180000);
  await assert.rejects(pool.query('UPDATE credit_notes SET total_paise=1 WHERE id=$1', [c1.id]), /cannot be changed/);
  const pdf = await fetch(app.base + `/api/v1/credit-notes/${c1.id}/pdf`, { headers: { cookie: cust.cookie } }); const buf = Buffer.from(await pdf.arrayBuffer()); assert.equal(pdf.status, 200); assert.equal(buf.subarray(0, 4).toString(), '%PDF');
  assert.equal((await other.req('GET', `/api/v1/credit-notes/${c1.id}/pdf`)).status, 404); const t = text(buf); if (t) for (const s of ['CREDIT NOTE', c1.number, inv.number, 'Against Invoice No', 'TOTAL CREDIT', 'Rupees']) assert.ok(t.includes(s), 'credit note PDF missing: ' + s);
  assert.equal((await cust.req('GET', '/api/v1/credit-notes')).body.items[0].number, c1.number); assert.equal((await other.req('GET', '/api/v1/credit-notes')).body.items.length, 0);
  assert.equal((await mgr.req('POST', `/api/v1/admin/credit-notes/${c1.id}/refund`)).status, 403);
  const r1 = await fin.req('POST', `/api/v1/admin/credit-notes/${c1.id}/refund`); assert.equal(r1.body.status, 'processed'); assert.equal(fake.calls.at(-1).body.amount, 1180000); assert.match(fake.calls.at(-1).url, /\/v1\/payments\/pay_C\d+\/refund/);
  assert.equal(await status(orderId), 'partially_refunded'); assert.equal((await fin.req('POST', `/api/v1/admin/credit-notes/${c1.id}/refund`)).body.error, 'already_refunded');
  const c2 = (await fin.req('POST', `/api/v1/admin/invoices/${inv.id}/credit-notes`, { reason: 'Rest returned', lines: [{ invoice_line_no: 1, qty: 2 }, { invoice_line_no: 2, qty: 1 }] })).body;
  assert.equal(c1.total_paise + c2.total_paise, inv.total_paise); assert.equal((await fin.req('POST', `/api/v1/admin/invoices/${inv.id}/credit-notes`, { reason: 'Again again', lines: [{ invoice_line_no: 2, qty: 1 }] })).body.error, 'qty_exceeds_remaining');
  assert.equal((await fin.req('POST', `/api/v1/admin/credit-notes/${c2.id}/refund`)).body.status, 'processed'); assert.equal(await status(orderId), 'refunded');
  // a failed-refund webhook reopens that refund and the order drops back to partially refunded
  const gid = (await pool.query(`SELECT gateway_refund_id g FROM refunds WHERE credit_note_id=$1`, [c1.id])).rows[0].g, raw = JSON.stringify({ event: 'refund.failed', payload: { refund: { entity: { id: gid, status: 'failed' } } } });
  assert.equal((await fetch(app.base + '/api/v1/payments/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac(WH, raw), 'x-razorpay-event-id': 'evt_rf1' }, body: raw })).status, 200);
  assert.equal(await status(orderId), 'partially_refunded'); assert.equal((await fin.req('POST', `/api/v1/admin/credit-notes/${c1.id}/refund`)).body.status, 'processed'); assert.equal(await status(orderId), 'refunded');
  const list = (await fin.req('GET', `/api/v1/admin/invoices/${inv.id}/credit-notes`)).body; assert.equal(list.items.length, 2); assert.ok(list.remaining.every(x => x.remaining_qty === 0));
});
test('admin UI: open the credit note dialog from Orders and issue a credit note', async () => {
  const { fin, orderId, inv } = await invoiced(); const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) { w.fetch = async (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: fin.cookie } }); w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; Object.defineProperty(w.HTMLDialogElement.prototype, 'open', { get() { return this.hasAttribute('open'); }, configurable: true }); } });
  try {
  const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => !d.querySelector('#app').hidden); d.querySelector('[data-tab=orders]').click(); await wait(() => d.querySelector(`[data-cn="${inv.id}"]`)); d.querySelector(`[data-cn="${inv.id}"]`).click();
    await wait(() => d.querySelector('[data-cnmk]')); d.querySelector('#dlg tr[data-ln="1"] [data-f=cq]').value = '1'; d.querySelector('#cnr').value = 'Customer returned one unit'; d.querySelector('[data-cnmk]').click();
    await wait(() => /SRTS-CN-\d{6}-\d{3}/.test(d.querySelector('#dlg').textContent)); assert.equal((await pool.query('SELECT count(*) FROM credit_notes WHERE invoice_id=$1', [inv.id])).rows[0].count, 1); await wait(() => /Refund ₹/.test(d.querySelector('#dlg').textContent)); // the refund line is drawn after the credit-note number, so wait for it
} finally { dom.window.close(); } // a failed assertion must not leave the window open (it keeps the test process alive)
});
