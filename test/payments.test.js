import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import crypto from 'node:crypto';
// A stand-in for api.razorpay.com so the real HTTP path (basic auth, amount, error handling) is exercised without live keys.
const fake = { calls: [], fail: false, n: 0 }; const KEY = 'rzp_test_key', SECRET = 'keysecret_test_0123456789', WH = 'whsec_test_0123456789';
const rz = http.createServer((req, res) => { let b = ''; req.on('data', d => (b += d)); req.on('end', () => { fake.calls.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b || '{}') });
  if (fake.fail || req.headers.authorization !== 'Basic ' + Buffer.from(`${KEY}:${SECRET}`).toString('base64')) { res.writeHead(fake.fail ? 500 : 401).end('{}'); return; }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'order_FAKE' + ++fake.n, amount: JSON.parse(b).amount, currency: 'INR', status: 'created' })); }); });
await new Promise(r => rz.listen(0, r));
Object.assign(process.env, { PAYMENT_WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef', AUTH_RATE_MAX: '1000', RAZORPAY_KEY_ID: KEY, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WH, RAZORPAY_API_BASE: `http://127.0.0.1:${rz.address().port}` });
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { config } = await import('../src/config.js'); const { hmac } = await import('../src/payments.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); rz.close(); });
let seq = 0;
async function makeOrder(unit = 1000000) {
  const n = ++seq, cust = new Client(app.base), mgr = new Client(app.base); await cust.loginCustomer(`pay${n}@x.in`, 'Pay Co'); await mgr.loginStaff(`payq${n}@sri.in`, 'quotation_manager');
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku;
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Indiranagar', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku, qty: 1, unit_price_paise: unit }] })).body; await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  const orderId = (await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).body.order_id; return { cust, orderId, total: (await pool.query('SELECT total_paise FROM orders WHERE id=$1', [orderId])).rows[0].total_paise };
}
const wh = (obj, eid = crypto.randomUUID(), sig) => { const raw = JSON.stringify(obj); return fetch(app.base + '/api/v1/payments/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig ?? hmac(WH, raw), 'x-razorpay-event-id': eid }, body: raw }); };
const evt = (gid, pid, amount, event = 'payment.captured') => ({ event, payload: { payment: { entity: { id: pid, order_id: gid, amount, status: 'captured' } } } });

test('checkout: order total is rounded to the rupee; gateway order uses basic auth and the exact amount; verify marks paid once', async () => {
  const { cust, orderId, total } = await makeOrder(1234567); assert.equal(total % 100, 0);
  assert.equal((await cust.req('GET', '/api/v1/payments/config')).body.enabled, true);
  const p = await cust.req('POST', `/api/v1/orders/${orderId}/pay`); assert.equal(p.status, 200); assert.equal(p.body.amount_paise, total); assert.equal(p.body.key_id, KEY); assert.ok(!JSON.stringify(p.body).includes(SECRET));
  assert.equal(fake.calls.at(-1).body.amount, total); assert.equal(fake.calls.at(-1).url, '/v1/orders');
  const before = fake.calls.length; assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay`)).body.gateway_order_id, p.body.gateway_order_id); assert.equal(fake.calls.length, before); // reused, not recreated
  const other = new Client(app.base); await other.loginCustomer('payother@x.in'); assert.equal((await other.req('POST', `/api/v1/orders/${orderId}/pay`)).status, 404);
  const good = { razorpay_payment_id: 'pay_A1', razorpay_order_id: p.body.gateway_order_id, razorpay_signature: hmac(SECRET, `${p.body.gateway_order_id}|pay_A1`) };
  assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/verify`, { ...good, razorpay_signature: hmac('wrong', 'x') })).status, 400);
  assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/verify`, { ...good, razorpay_order_id: 'order_other' })).status, 400);
  assert.equal((await other.req('POST', `/api/v1/orders/${orderId}/pay/verify`, good)).status, 404);
  assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/verify`, good)).body.paid, true);
  assert.deepEqual((await pool.query('SELECT status,payment_status FROM orders WHERE id=$1', [orderId])).rows[0], { status: 'confirmed', payment_status: 'paid' });
  assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay/verify`, good)).body.paid, true); assert.equal((await pool.query('SELECT count(*) FROM payments WHERE order_id=$1', [orderId])).rows[0].count, 1);
  assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay`)).status, 409);
});
test('Razorpay webhook: signature, event dedupe, amount check, unknown order ignored', async () => {
  const { cust, orderId, total } = await makeOrder(); const gid = (await cust.req('POST', `/api/v1/orders/${orderId}/pay`)).body.gateway_order_id;
  assert.equal((await wh(evt(gid, 'pay_W1', total), undefined, 'deadbeef')).status, 401);
  assert.equal((await fetch(app.base + '/api/v1/payments/webhook', { method: 'POST', headers: { 'x-razorpay-signature': hmac(WH, '{}') }, body: '{}' })).status, 400); // no event id
  await wh(evt(gid, 'pay_WBAD', 100)); assert.equal((await pool.query('SELECT payment_status FROM orders WHERE id=$1', [orderId])).rows[0].payment_status, 'unpaid');
  assert.ok((await pool.query(`SELECT 1 FROM audit_log WHERE action='payment.mismatch' AND entity_id=$1`, [orderId])).rowCount);
  const eid = crypto.randomUUID(); assert.equal((await (await wh(evt(gid, 'pay_W1', total, 'order.paid'), eid)).json()).duplicate, false);
  assert.equal((await pool.query('SELECT payment_status FROM orders WHERE id=$1', [orderId])).rows[0].payment_status, 'paid');
  assert.equal((await (await wh(evt(gid, 'pay_W1', total, 'order.paid'), eid)).json()).duplicate, true);
  assert.equal((await wh(evt('order_UNKNOWN', 'pay_X', 100))).status, 200);
});
test('gateway failure gives 502 and stores nothing; unconfigured payments give 503', async () => {
  const { cust, orderId } = await makeOrder(); fake.fail = true; assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay`)).status, 502); fake.fail = false;
  assert.equal((await pool.query('SELECT gateway_order_id FROM orders WHERE id=$1', [orderId])).rows[0].gateway_order_id, null);
  const k = config.razorpay.keyId; config.razorpay.keyId = ''; try { assert.equal((await cust.req('POST', `/api/v1/orders/${orderId}/pay`)).status, 503); assert.equal((await cust.req('GET', '/api/v1/payments/config')).body.enabled, false); } finally { config.razorpay.keyId = k; }
});
test('portal UI: Pay now opens checkout, verifies the signature, and the order shows paid', async () => {
  const { cust, orderId } = await makeOrder(); const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''); let opened = null;
  const dom = new JSDOM(html, { url: app.base + '/account/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = async (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: cust.cookie } });
    w.Razorpay = function (o) { opened = o; this.open = () => o.handler({ razorpay_payment_id: 'pay_UI1', razorpay_order_id: o.order_id, razorpay_signature: hmac(SECRET, `${o.order_id}|pay_UI1`) }); }; } });
  const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
  await wait(() => !d.querySelector('#app').hidden); d.querySelector('[data-tab=orders]').click(); await wait(() => d.querySelector(`[data-pay="${orderId}"]`)); assert.match(d.querySelector('#view').textContent, /Pay securely/);
  d.querySelector(`[data-pay="${orderId}"]`).click(); await wait(() => /paid/.test(d.querySelector('#view').textContent) && !d.querySelector(`[data-pay="${orderId}"]`));
  assert.equal(opened.key, KEY); assert.equal(opened.currency, 'INR'); assert.equal((await pool.query('SELECT payment_status FROM orders WHERE id=$1', [orderId])).rows[0].payment_status, 'paid'); dom.window.close();
});
