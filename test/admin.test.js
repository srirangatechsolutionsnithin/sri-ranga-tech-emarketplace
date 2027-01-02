import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client, PW } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
const { hashPassword, newMfaSecret, totp } = await import('../src/security.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const wait = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout waiting for UI: ' + fn); await new Promise(r => setTimeout(r, 25)); } };

test('admin shell is served same-origin with a strict CSP, no inline script', async () => {
  const r = await fetch(app.base + '/admin/'); const html = await r.text();
  assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /script-src 'self'/); assert.doesNotMatch(r.headers.get('content-security-policy').match(/script-src[^;]*/)[0], /unsafe-inline|unsafe-eval/);
  assert.ok(!/<script>[^<]/.test(html)); assert.equal((await fetch(app.base + '/admin/admin.js')).status, 200); assert.equal((await fetch(app.base + '/admin/../src/app.js')).status, 404);
});
test('stats are staff-only and real; /me gives the CSRF token; PDFs are not blocked by default-src CSP', async () => {
  const cust = new Client(app.base); await cust.loginCustomer('adm-c@x.in'); assert.equal((await cust.req('GET', '/api/v1/admin/stats')).status, 403);
  assert.equal((await new Client(app.base).req('GET', '/api/v1/admin/stats')).status, 401);
  const me = (await cust.req('GET', '/api/v1/me')).body; assert.equal(me.csrfToken, cust.csrf);
  const st = new Client(app.base); await st.loginStaff('adm-s@sri.in', 'sales_manager'); const s = (await st.req('GET', '/api/v1/admin/stats')).body;
  for (const k of ['pending_rfqs', 'draft_quotations', 'open_quotations', 'open_orders', 'unpaid_orders', 'invoiced_paise', 'invoices_paid', 'invoices_unpaid', 'customers']) assert.equal(typeof s[k], 'number', k);
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku;
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Hebbal', place_of_supply: '29' })).body;
  const qm = new Client(app.base); await qm.loginStaff('adm-q@sri.in', 'quotation_manager');
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku, qty: 1, unit_price_paise: 100000 }] })).body;
  const pdf = await fetch(app.base + `/api/v1/quotations/${q.id}/pdf`, { headers: { cookie: qm.cookie } }); assert.equal(pdf.headers.get('content-security-policy'), "frame-ancestors 'none'");
  assert.equal((await qm.req('GET', `/api/v1/admin/rfqs/${rfq.id}/quotations`)).body.items.length, 1);
});
test('dashboard UI: sign in with password + TOTP, see stats, open an RFQ and create a quotation', async () => {
  const secret = newMfaSecret(); await pool.query(`INSERT INTO users(email,password_hash,role,email_verified,mfa_secret) VALUES('ui@sri.in',$1,'super_admin',true,$2)`, [await hashPassword(PW), secret]);
  const cust = new Client(app.base); await cust.loginCustomer('ui-c@x.in', 'UI Buyer Pvt Ltd'); const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL LIMIT 1`)).rows[0].sku;
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 2 }], delivery_location: 'Yelahanka', place_of_supply: '29' })).body;
  let jar = ''; const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''); // no external network in tests
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) { w.fetch = async (u, o = {}) => { const r = await fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: jar } }); const sc = r.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0]; return r; }; } });
  const d = dom.window.document; await wait(() => !d.querySelector('#login').hidden);
  const f = d.querySelector('#lf'); f.querySelector('[name=email]').value = 'ui@sri.in'; f.querySelector('[name=password]').value = PW; const submit = () => f.dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  submit(); await wait(() => !d.querySelector('#staff-mfa-login').hidden); assert.equal(d.querySelector('#app').hidden, true, 'a password alone never opens the console'); // staff verification is a separate second step
  f.querySelector('[name=totp]').value = totp(secret); submit();
  await wait(() => !d.querySelector('#app').hidden); await wait(() => /Pending RFQs/.test(d.querySelector('#view').textContent));
  assert.match(d.querySelector('#who').textContent, /super admin/);
  d.querySelector('[data-tab=rfqs]').click(); await wait(() => d.querySelector(`[data-open="${rfq.id}"]`)); d.querySelector(`[data-open="${rfq.id}"]`).click();
  await wait(() => d.querySelector('[data-make]')); const price = d.querySelector('#dlg tr[data-sku] [data-f=price]'); price.value = '1500'; d.querySelector('#qs').value = 'Supply and installation at Yelahanka';
  d.querySelector('[data-make]').click(); await wait(() => /SRTS-QTN-\d{6}-\d{3}/.test(d.querySelector('#dlg').textContent));
  d.querySelector('[data-tab=audit]').click(); await wait(() => /quotation\.create/.test(d.querySelector('#view').textContent));
  assert.ok(!/<script/i.test(d.querySelector('#view').innerHTML)); dom.window.close();
});
