import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
Object.assign(process.env, { PAYMENT_WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef', AUTH_RATE_MAX: '1000' }); // no gateway keys: payments go by UPI / bank transfer
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); 
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
let seq = 0;
async function unpaid() { // a customer accepts a 2-line quotation: the order waits for payment
  const n = ++seq, cust = new Client(app.base), mgr = new Client(app.base), fin = new Client(app.base), sup = new Client(app.base);
  await cust.loginCustomer(`mp${n}@x.in`, 'Manual Co'); await mgr.loginStaff(`mpq${n}@sri.in`, 'quotation_manager'); await fin.loginStaff(`mpf${n}@sri.in`, 'finance_manager'); await sup.loginStaff(`mps${n}@sri.in`, 'super_admin');
  const [s1, s2] = (await pool.query(`SELECT sku FROM products WHERE kind='product' ORDER BY sku LIMIT 2`)).rows.map(r => r.sku);
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s1, qty: 3 }, { sku: s2, qty: 1 }], delivery_location: 'Hebbal', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s1, qty: 3, unit_price_paise: 1000000 }, { sku: s2, qty: 1, unit_price_paise: 500000 }] })).body; await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  const orderId = (await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).body.order_id; return { cust, mgr, fin, sup, orderId };
}
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

test('UPI / bank payment: settings, submit, reject, approve with invoice, credit note, manual refund', async () => {
  const { cust, mgr, fin, sup, orderId } = await unpaid(); const other = new Client(app.base); await other.loginCustomer('mp-other@x.in');
  const seeded = (await cust.req('GET', `/api/v1/orders/${orderId}/pay/manual`)); assert.equal(seeded.status, 200, 'the owner details are seeded by the migration'); assert.match(seeded.body.qr_image, /^data:image\/png;base64,/); assert.equal(seeded.body.bank.ifsc, 'UBIN0905267'); assert.equal(seeded.body.qr_svg, null);
  await pool.query('UPDATE payment_settings SET upi_id=NULL,account_number=NULL,ifsc=NULL,qr_image=NULL');
  assert.equal((await cust.req('GET', '/api/v1/payments/config')).body.manual, false); assert.equal((await cust.req('GET', `/api/v1/orders/${orderId}/pay/manual`)).status, 503);

  const good = { payee_name: 'Sri Ranga Tech Solutions', upi_id: 'srirangatest@sbi', account_holder: 'Sri Ranga Tech Solutions', bank_name: 'State Bank of India', account_number: '12345678901', ifsc: 'SBIN0001234', branch: 'Bengaluru', instructions: '' };
  assert.equal((await fin.req('PUT', '/api/v1/admin/payment-settings', good)).status, 403); assert.equal((await cust.req('PUT', '/api/v1/admin/payment-settings', good)).status, 403);
  assert.equal((await sup.req('PUT', '/api/v1/admin/payment-settings', { ...good, ifsc: 'BAD' })).status, 400); assert.equal((await sup.req('PUT', '/api/v1/admin/payment-settings', { ...good, upi_id: 'no-at-sign' })).status, 400);
  assert.equal((await sup.req('PUT', '/api/v1/admin/payment-settings', good)).status, 200); assert.equal((await fin.req('GET', '/api/v1/admin/payment-settings')).body.ifsc, 'SBIN0001234'); assert.equal((await mgr.req('GET', '/api/v1/admin/payment-settings')).status, 403);
  assert.equal((await cust.req('GET', '/api/v1/payments/config')).body.manual, true);

  const g = (await cust.req('GET', `/api/v1/orders/${orderId}/pay/manual`)).body; assert.match(g.qr_svg, /^<svg/); assert.ok(g.upi_uri.startsWith('upi://pay?pa=srirangatest%40sbi')); assert.ok(g.upi_uri.includes(`am=${(g.amount_paise / 100).toFixed(2)}`)); assert.equal(g.bank.ifsc, 'SBIN0001234');
  assert.equal((await other.req('GET', `/api/v1/orders/${orderId}/pay/manual`)).status, 404);

  const sub = { method: 'upi', reference: 'UTR412345678901', paid_on: today() };
  assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/manual`, { ...sub, reference: 'abc' })).status, 400); assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/manual`, { ...sub, paid_on: '2999-01-01' })).status, 400);
  assert.equal((await other.req('POST', `/api/v1/orders/${orderId}/pay/manual`, sub)).status, 404);
  const s1 = await cust.req('POST', `/api/v1/orders/${orderId}/pay/manual`, sub); assert.equal(s1.status, 201); assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/manual`, { ...sub, reference: 'UTR999999999999' })).body.error, 'already_submitted');
  assert.equal((await cust.req('GET', '/api/v1/orders')).body.items.find(o => o.id === orderId).pay_review, 'submitted');

  assert.equal((await mgr.req('GET', '/api/v1/admin/payments')).status, 403); const list = (await fin.req('GET', '/api/v1/admin/payments')).body; assert.ok(list.items.some(i => i.id === s1.body.id && i.reference === sub.reference)); assert.ok(list.open >= 1);
  assert.equal((await mgr.req('POST', `/api/v1/admin/payments/${s1.body.id}/reject`, { reason: 'not found' })).status, 403);
  assert.equal((await fin.req('POST', `/api/v1/admin/payments/${s1.body.id}/reject`, { reason: 'Not in the bank statement' })).status, 200); assert.equal((await fin.req('POST', `/api/v1/admin/payments/${s1.body.id}/reject`, { reason: 'again' })).body.error, 'already_reviewed');
  assert.equal((await cust.req('GET', '/api/v1/orders')).body.items.find(o => o.id === orderId).pay_review, 'rejected');
  const s2 = await cust.req('POST', `/api/v1/orders/${orderId}/pay/manual`, sub); assert.equal(s2.status, 201, 'a rejected reference can be submitted again');

  const total = (await pool.query('SELECT total_paise FROM orders WHERE id=$1', [orderId])).rows[0].total_paise;
  assert.equal((await fin.req('POST', `/api/v1/admin/payments/${s2.body.id}/approve`, { amount_paise: Number(total) - 100 })).body.error, 'amount_mismatch');
  assert.equal((await cust.req('POST', `/api/v1/admin/payments/${s2.body.id}/approve`, { amount_paise: Number(total) })).status, 403);
  const ok = await fin.req('POST', `/api/v1/admin/payments/${s2.body.id}/approve`, { amount_paise: Number(total), issue_invoice: true }); assert.equal(ok.status, 200); assert.match(ok.body.invoice.number, /^SRTS-INV-/);
  const o = (await pool.query('SELECT status,payment_status FROM orders WHERE id=$1', [orderId])).rows[0]; assert.equal(o.payment_status, 'paid'); assert.equal(o.status, 'confirmed');
  assert.equal((await pool.query(`SELECT provider FROM payments WHERE order_id=$1`, [orderId])).rows[0].provider, 'upi_bank'); assert.equal((await fin.req('POST', `/api/v1/admin/payments/${s2.body.id}/approve`, { amount_paise: Number(total) })).body.error, 'already_reviewed');
  assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/manual`, { ...sub, reference: 'UTR000000000001' })).body.error, 'not_payable');

  const inv = ok.body.invoice, cn = (await fin.req('POST', `/api/v1/admin/invoices/${inv.id}/credit-notes`, { reason: 'Goods returned', lines: [{ invoice_line_no: 1, qty: 3 }, { invoice_line_no: 2, qty: 1 }] })).body;
  const r1 = await fin.req('POST', `/api/v1/admin/credit-notes/${cn.id}/refund`); assert.equal(r1.status, 200); assert.equal(r1.body.status, 'pending'); assert.equal(r1.body.manual, true);
  assert.equal((await fin.req('POST', `/api/v1/admin/credit-notes/${cn.id}/refund`)).body.error, 'already_refunded');
  assert.equal((await mgr.req('POST', `/api/v1/admin/refunds/${r1.body.id}/complete`, { method: 'bank_transfer', reference: 'REFUTR123456', paid_on: today() })).status, 403);
  assert.equal((await fin.req('POST', `/api/v1/admin/refunds/${r1.body.id}/complete`, { method: 'bank_transfer', reference: 'x', paid_on: today() })).status, 400);
  const done = await fin.req('POST', `/api/v1/admin/refunds/${r1.body.id}/complete`, { method: 'bank_transfer', reference: 'REFUTR123456', paid_on: today() }); assert.equal(done.status, 200); assert.equal(done.body.status, 'processed');
  assert.equal((await pool.query('SELECT payment_status FROM orders WHERE id=$1', [orderId])).rows[0].payment_status, 'refunded'); assert.equal((await fin.req('POST', `/api/v1/admin/refunds/${r1.body.id}/complete`, { method: 'upi', reference: 'REFUTR999999', paid_on: today() })).body.error, 'not_pending');
  const shown = (await fin.req('GET', `/api/v1/admin/invoices/${inv.id}/credit-notes`)).body.items.find(n => n.id === cn.id); assert.equal(shown.refund.reference, 'REFUTR123456'); assert.equal(shown.refund.status, 'processed');
});
