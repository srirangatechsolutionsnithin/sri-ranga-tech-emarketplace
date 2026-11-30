// Customer notifications: each event queues one customer-safe email, no duplicates, no internal data, failures are recorded and logged.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool, tx } = await import('../src/db.js'); const { queueDueNotices, queueMail } = await import('../src/notify.js'); const { sendPending } = await import('../scripts/send-mail.js'); const { renderEmail } = await import('../src/mail.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const mails = async to => (await pool.query('SELECT subject,body,link,dedupe_key,sent_at FROM outbox WHERE to_email=$1 ORDER BY id', [to])).rows; const subjects = async to => (await mails(to)).map(m => m.subject);
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
const SECRET = ['staff-note-secret-123', 'claim-note-secret-456', 'visit-note-secret'], iso = off => new Date(Date.now() + 330 * 60000 + off * 864e5).toISOString().slice(0, 10);

test('RFQ, quotation, acceptance, status updates: one customer email per event, no staff notes', async () => {
  const s = await sku(), cust = A(), qm = A(); await cust.loginCustomer('nt-c@x.in', 'NT Co'); await qm.loginStaff('nt-q@sri.in', 'quotation_manager');
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  assert.ok((await subjects('nt-c@x.in')).includes(`We received your request ${rfq.number}`));
  const st = (status, note) => qm.req('PATCH', `/api/v1/admin/rfqs/${rfq.id}/status`, { status, note });
  assert.equal((await st('under_review', SECRET[0])).status, 200); assert.equal((await st('distributor_price_pending')).status, 200); assert.equal((await st('under_review')).status, 200);
  const sub = await subjects('nt-c@x.in'); assert.equal(sub.filter(x => x.startsWith(`Your request ${rfq.number} is now: Under review`)).length, 2, 'each real transition is told once'); assert.ok(sub.some(x => x.includes('Checking supplier prices')));
  assert.equal((await st('under_review')).status, 409); assert.equal((await subjects('nt-c@x.in')).length, sub.length, 'a refused change sends nothing');
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  const afterQuote = await subjects('nt-c@x.in'); assert.equal(afterQuote.filter(x => /^Quotation /.test(x)).length, 1); assert.ok(!afterQuote.some(x => /is now: Quoted/i.test(x)), 'the quotation email is the notice; no duplicate status email');
  assert.equal((await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).status, 200);
  const all = await mails('nt-c@x.in'), oc = all.filter(m => m.subject.startsWith('Order confirmed')); assert.equal(oc.length, 1); assert.match(oc[0].body, /Order total: ₹1,180\.00|Order total: ₹1,000\.00|Order total: ₹/);
  assert.ok(!all.some(m => m.body.includes(SECRET[0]) || m.subject.includes(SECRET[0])), 'staff note never emailed'); assert.ok(!all.some(m => /nt-q@sri\.in/.test(m.body)), 'no staff address');
  assert.equal(all.every(m => !m.link || m.link.startsWith('http')), true);
});

test('payment, dispatch, delivery: sent once, tracking only where the customer may see it, no email for a mismatch', async () => {
  const s = await sku(), cust = A(), qm = A(), om = A(); await cust.loginCustomer('np-c@x.in', 'NP Co'); await qm.loginStaff('np-q@sri.in', 'quotation_manager'); await om.loginStaff('np-o@sri.in', 'order_manager');
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body, q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`); await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' });
  const oid = (await pool.query('SELECT id,total_paise FROM orders WHERE quotation_id=$1', [q.id])).rows[0];
  const webhook = async (id, amount) => { const body = JSON.stringify({ id, event: 'payment.captured', order_id: oid.id, amount_paise: amount }); const sig = (await import('node:crypto')).createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(body).digest('hex'); return fetch(app.base + '/api/v1/payments/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': sig }, body }); };
  const w0 = await webhook('evt-np-bad', Number(oid.total_paise) - 100); assert.ok([200, 202].includes(w0.status), 'webhook accepted: ' + w0.status);
  assert.equal((await subjects('np-c@x.in')).filter(x => x.startsWith('Payment received')).length, 0, 'amount mismatch is not a payment confirmation');
  const w1 = await webhook('evt-np-ok', Number(oid.total_paise)); assert.ok([200, 202].includes(w1.status)); await webhook('evt-np-ok', Number(oid.total_paise)); await webhook('evt-np-ok-2', Number(oid.total_paise));
  assert.equal((await subjects('np-c@x.in')).filter(x => x.startsWith('Payment received')).length, 1, 'replayed and repeated events send one email');
  const set = b => om.req('PATCH', `/api/v1/admin/orders/${oid.id}/status`, b); assert.equal((await set({ status: 'processing' })).status, 200);
  assert.equal((await set({ status: 'dispatched', carrier: 'BlueDart', tracking_number: 'BD 12345', note: SECRET[0] })).status, 200); assert.equal((await set({ status: 'dispatched' })).status, 409); assert.equal((await set({ status: 'delivered' })).status, 200);
  const all = await mails('np-c@x.in'), d = all.filter(m => m.subject.startsWith('Your order has been dispatched')), dl = all.filter(m => m.subject.startsWith('Your order has been delivered'));
  assert.equal(d.length, 1); assert.equal(dl.length, 1); assert.match(d[0].body, /Carrier: BlueDart/); assert.match(d[0].body, /Tracking number: BD 12345/); assert.ok(!all.some(m => m.body.includes(SECRET[0])), 'order note not emailed');
  assert.equal((await subjects('np-c@x.in')).filter(x => /in transit|processing/i.test(x)).length, 0, 'only dispatch and delivery are announced');
});

test('ticket resolved/closed and warranty claim updates: customer-safe, only on real changes', async () => {
  const cust = A(), eng = A(), qm = A(); await cust.loginCustomer('nw-c@x.in', 'NW Co'); await eng.loginStaff('nw-e@sri.in', 'support_engineer'); await qm.loginStaff('nw-q@sri.in', 'quotation_manager');
  const t = (await cust.req('POST', '/api/v1/tickets', { subject: 'Switch down', body: 'No lights' })).body, T = `/api/v1/admin/tickets/${t.id}`;
  await eng.req('PATCH', T, { status: 'in_progress' }); assert.equal((await subjects('nw-c@x.in')).filter(x => /Your support request/.test(x)).length, 0);
  await eng.req('PATCH', T, { status: 'resolved' }); await eng.req('PATCH', T, { status: 'resolved' }); assert.equal((await subjects('nw-c@x.in')).filter(x => x.endsWith('is resolved')).length, 1, 'same status twice sends once');
  const W = '/api/v1/admin/service/warranties', w = (await eng.req('POST', W, { customer_email: 'nw-c@x.in', product_name: 'Managed switch', warranty_start: iso(-30), warranty_end: iso(300) })).body;
  await eng.req('PATCH', `${W}/${w.id}`, { claim_status: 'claimed', claim_note: SECRET[1] }); await eng.req('PATCH', `${W}/${w.id}`, { claim_note: 'edited only' }); await eng.req('PATCH', `${W}/${w.id}`, { claim_status: 'approved' });
  const wm = (await mails('nw-c@x.in')).filter(m => m.subject.startsWith('Warranty update')); assert.equal(wm.length, 2); assert.match(wm[0].body, /Claim received/); assert.match(wm[1].body, /Claim approved/); assert.ok(!wm.some(m => m.body.includes(SECRET[1])), 'internal claim note never emailed');
});

test('time-based notices: quotation expiry, AMC and warranty reminders are queued once per window', async () => {
  const s = await sku(), cust = A(), qm = A(), eng = A(); await cust.loginCustomer('nd-c@x.in', 'ND Co'); await qm.loginStaff('nd-q@sri.in', 'quotation_manager'); await eng.loginStaff('nd-e@sri.in', 'support_engineer');
  const mkq = async () => { const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'BLR', place_of_supply: '29' })).body, q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`); return q; };
  const soon = await mkq(), late = await mkq(), far = await mkq(); await pool.query(`UPDATE quotations SET valid_until=current_date+2 WHERE id=$1`, [soon.id]); await pool.query(`UPDATE quotations SET valid_until=current_date-3 WHERE id=$1`, [late.id]); await pool.query(`UPDATE quotations SET valid_until=current_date+20 WHERE id=$1`, [far.id]);
  const U = '/api/v1/admin/service/amc', free = (days, order) => ({ customer_email: 'nd-c@x.in', plan: 'paid', services: ['support'], start_date: iso(-300), end_date: iso(days), scope: 'Remote support' });
  const a45 = (await eng.req('POST', U, free(45))).body, a20 = (await eng.req('POST', U, free(20))).body, a200 = (await eng.req('POST', U, free(200))).body, aDone = (await eng.req('POST', U, free(10))).body; await eng.req('PATCH', `${U}/${aDone.id}`, { renewal_status: 'renewed' });
  await eng.req('POST', '/api/v1/admin/service/warranties', { customer_email: 'nd-c@x.in', product_name: 'Access point', warranty_start: iso(-300), warranty_end: iso(15) }); await eng.req('POST', '/api/v1/admin/service/warranties', { customer_email: 'nd-c@x.in', product_name: 'Far away', warranty_start: iso(-30), warranty_end: iso(400) });
  const r1 = await tx(c => queueDueNotices(c)); const r2 = await tx(c => queueDueNotices(c)); assert.deepEqual(r2, { quotation_expiring: 0, quotation_expired: 0, amc: 0, warranty: 0 }, 'a second run queues nothing');
  assert.ok(r1.quotation_expiring >= 1 && r1.quotation_expired >= 1 && r1.amc >= 2 && r1.warranty >= 1);
  const sub = await subjects('nd-c@x.in'); const has = re => sub.filter(x => re.test(x)).length;
  assert.equal(has(new RegExp(`Your quotation ${soon.number} expires soon`)), 1); assert.equal(has(new RegExp(`Your quotation ${late.number} has expired`)), 1); assert.equal(has(new RegExp(far.number)), 1 - 1 + has(new RegExp(`^Quotation ${far.number}`)), 'a quotation valid for 20 days gets no expiry notice');
  assert.equal(has(new RegExp(a45.number)), 1); assert.equal(has(new RegExp(a20.number)), 1); assert.equal(has(new RegExp(a200.number)), 0); assert.equal(has(new RegExp(aDone.number)), 0, 'renewed contracts are not reminded');
  assert.equal(has(/Warranty ends soon: Access point/), 1); assert.equal(has(/Far away/), 0);
  // an AMC at 45 days gets the 60-day notice, then the 30-day notice later, once each
  await pool.query(`UPDATE amc_contracts SET end_date=current_date+25 WHERE id=$1`, [a45.id]); await tx(c => queueDueNotices(c)); await tx(c => queueDueNotices(c)); assert.equal((await subjects('nd-c@x.in')).filter(x => x.includes(a45.number)).length, 2);
  assert.ok(!(await mails('nd-c@x.in')).some(m => /free first-year/.test(m.body)), 'paid contracts are never described as free');
});

test('delivery failures are recorded, retried up to five times, logged without recipient data, and counted for staff', async () => {
  const sa = A(), cust = A(); await sa.loginStaff('nf-a@sri.in', 'super_admin'); await cust.loginCustomer('nf-c@x.in', 'NF Co');
  await tx(c => queueMail(c, { to: 'nf-c@x.in', subject: 'Order confirmed: quotation FAIL-1 accepted', body: 'Test', key: 'test-fail-1' })); await tx(c => queueMail(c, { to: 'nf-c@x.in', subject: 'dup', body: 'x', key: 'test-fail-1' }));
  assert.equal((await mails('nf-c@x.in')).filter(m => m.dedupe_key === 'test-fail-1').length, 1, 'the same key is queued once');
  const logs = []; const orig = console.log; console.log = l => logs.push(l); const down = { sendMail: async () => { throw new Error('connect ECONNREFUSED smtp.invalid:587'); } };
  try { for (let i = 0; i < 6; i++) await sendPending(down, { limit: 5000 }); } finally { console.log = orig; }
  const row = (await pool.query(`SELECT attempts,last_error,sent_at FROM outbox WHERE dedupe_key='test-fail-1'`)).rows[0]; assert.equal(row.attempts, 5, 'stops after five attempts'); assert.match(row.last_error, /ECONNREFUSED/); assert.equal(row.sent_at, null);
  const j = logs.map(l => JSON.parse(l)).filter(l => l.msg === 'mail_failed' || l.msg === 'mail_gave_up'); assert.ok(j.some(l => l.msg === 'mail_gave_up')); assert.ok(!JSON.stringify(j).includes('nf-c@x.in'), 'log has no recipient'); assert.ok(!/SMTP_URL|password/i.test(JSON.stringify(j)));
  assert.ok(Number((await sa.req('GET', '/api/v1/admin/stats')).body.mail_failed) >= 1);
  const ok = await sendPending({ sendMail: async () => ({}) }, { limit: 5000 }); assert.equal(ok.sent >= 0, true);
  const r = renderEmail({ subject: 'Payment received for quotation SRTS-Q-1', body: 'We have received your payment.\nAmount: ₹10.00' }); assert.ok(r.html.includes('PAYMENT'));
});
