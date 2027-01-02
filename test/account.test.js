import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client, PW } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { JSDOM } = await import('jsdom');
const nodemailer = (await import('nodemailer')).default; const { sendPending } = await import('../scripts/send-mail.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const wait = async (fn, ms = 6000) => { const t = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout waiting for UI: ' + fn); await new Promise(r => setTimeout(r, 25)); } };

test('emails are branded, carry a link, and are marked sent only after delivery', async () => {
  const c = new Client(app.base); await c.req('POST', '/api/v1/auth/register', { email: 'mail@x.in', password: PW, organisation: 'Mail Co' });
  const row = (await pool.query(`SELECT * FROM outbox WHERE to_email='mail@x.in'`)).rows[0]; assert.match(row.link, /\/account\/#verify=[\w-]+$/); assert.equal(row.sent_at, null);
  const r = await sendPending(nodemailer.createTransport({ jsonTransport: true })); assert.equal(r.sent, 1);
  assert.ok((await pool.query(`SELECT sent_at FROM outbox WHERE id=$1`, [row.id])).rows[0].sent_at);
  const fake = { sendMail: async () => { throw new Error('smtp down'); } }; await pool.query(`INSERT INTO outbox(to_email,subject,body) VALUES('f@x.in','Hi','Body')`);
  const f = await sendPending(fake); assert.equal(f.failed, 1); assert.equal((await pool.query(`SELECT attempts,last_error,sent_at FROM outbox WHERE to_email='f@x.in'`)).rows[0].last_error, 'smtp down');
  const t = nodemailer.createTransport({ jsonTransport: true }); await pool.query(`INSERT INTO outbox(to_email,subject,body,link) VALUES('h@x.in','Verify <b>','Line one','https://x.in/a?b=1&c=2')`);
  const msg = JSON.parse((await t.sendMail({ from: 'a@b.c', to: 'h@x.in', ...(await import('../src/mail.js')).renderEmail({ subject: 'Verify <b>', body: 'Line one', link: 'https://x.in/a?b=1&c=2' }) })).message);
  assert.ok(msg.html.includes('SRI RANGA TECH SOLUTIONS') && msg.html.includes('&lt;b&gt;') && msg.html.includes('b=1&amp;c=2') && !msg.html.includes('<b>'));
});
test('customer portal is served with strict CSP; customer quotation list hides drafts and other users', async () => {
  const r = await fetch(app.base + '/account/'); assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /script-src 'self'/); assert.ok(!/<script>[^<]/.test(await r.text()));
  const a = new Client(app.base), b = new Client(app.base), m = new Client(app.base); await a.loginCustomer('pa@x.in'); await b.loginCustomer('pb@x.in'); await m.loginStaff('pq@sri.in', 'quotation_manager');
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku;
  const rfq = (await a.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Hebbal', place_of_supply: '29' })).body;
  const q = (await m.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku, qty: 1, unit_price_paise: 50000 }] })).body;
  assert.equal((await a.req('GET', '/api/v1/quotations')).body.items.length, 0); await m.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  assert.equal((await a.req('GET', '/api/v1/quotations')).body.items[0].number, q.number); assert.equal((await b.req('GET', '/api/v1/quotations')).body.items.length, 0);
  assert.ok((await pool.query(`SELECT link FROM outbox WHERE subject LIKE 'Quotation %'`)).rows[0].link.endsWith('/account/#quotes'));
});
test('portal UI: verify by email link, sign in, request a quote, then accept the quotation', async () => {
  const c = new Client(app.base); await c.req('POST', '/api/v1/auth/register', { email: 'ui-cust@x.in', password: PW, organisation: 'Portal Co' });
  const link = (await pool.query(`SELECT link FROM outbox WHERE to_email='ui-cust@x.in'`)).rows[0].link; assert.ok(link.includes('#verify='));
  let jar = '', saved = 0; const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: link.replace(/^https?:\/\/[^/]+/, app.base), runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) { w.fetch = async (u, o = {}) => { const r = await fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: jar } }); const sc = r.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0]; if ((o.method || 'GET') === 'PUT' && String(u).endsWith('/basket') && r.ok) saved++; return r; }; w.HTMLDialogElement.prototype.showModal ??= function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close ??= function () { this.removeAttribute('open'); }; } });
  const d = dom.window.document, ev = n => new dom.window.Event(n, { cancelable: true, bubbles: true }); const q = s => d.querySelector(s);
  await wait(() => /Email verified/.test(q('#amsg').textContent));
  q('#f-login [name=email]').value = 'ui-cust@x.in'; q('#f-login [name=password]').value = PW; q('#f-login').dispatchEvent(ev('submit')); await wait(() => !q('#app').hidden); await wait(() => /Welcome/.test(q('#view').textContent));
  q('[data-tab=new]').click(); await wait(() => q('[data-add]')); const add = q('[data-add]'); add.click(); await wait(() => q('#sel table'));
  await wait(() => saved >= 1); await new Promise(r => setTimeout(r, 100)); // the account basket is saved to the server first; sending is refused while a save is in flight
  q('#dl').value = 'Peenya Industrial Area'; q('#send').click(); await wait(() => /SRTS-RFQ-\d{4}-\d{5}/.test(q('#view').textContent));
  const rfq = (await pool.query(`SELECT r.id FROM rfqs r JOIN users u ON u.id=r.user_id WHERE u.email='ui-cust@x.in'`)).rows[0].id, sku = (await pool.query('SELECT sku FROM rfq_items WHERE rfq_id=$1', [rfq])).rows[0].sku;
  const m = new Client(app.base); await m.loginStaff('pq2@sri.in', 'quotation_manager'); const qt = (await m.req('POST', `/api/v1/admin/rfqs/${rfq}/quotations`, { lines: [{ sku, qty: 1, unit_price_paise: 123400 }] })).body; await m.req('POST', `/api/v1/admin/quotations/${qt.id}/send`);
  q('[data-tab=quotes]').click(); await wait(() => q(`[data-quote="${qt.id}"]`)); q(`[data-quote="${qt.id}"]`).click(); await wait(() => q('[data-decide=accept]'));
  assert.match(q('#dlg').textContent, /1,234\.00/); q('[data-decide=accept]').click(); await wait(() => /pending payment/.test(q('#view').textContent));
  assert.equal((await pool.query(`SELECT status FROM quotations WHERE id=$1`, [qt.id])).rows[0].status, 'accepted'); dom.window.close();
});

test('portal offers the storefront quote list (localStorage sr_cart) for import after sign-in; importing saves it to the account', async () => {
  const c = new Client(app.base); await c.loginCustomer('carry@x.in'); const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' ORDER BY sku LIMIT 1`)).rows[0].sku;
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''); let jar = c.cookie;
  const dom = new JSDOM(html, { url: app.base + '/account/#new', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) { w.confirm = () => true; w.localStorage.setItem('sr_cart', JSON.stringify({ [sku]: 3, 'GONE-SKU': 1 })); w.fetch = async (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: jar } }); } });
  const d = dom.window.document; await wait(() => d.querySelector('[data-import-basket]'));
  assert.equal(d.querySelectorAll('[data-qty]').length, 0, 'the guest list is not merged silently');
  const uid = (await pool.query(`SELECT id FROM users WHERE email='carry@x.in'`)).rows[0].id;
  assert.equal((await pool.query('SELECT 1 FROM user_baskets WHERE user_id=$1 AND jsonb_array_length(items)>0', [uid])).rowCount, 0);
  d.querySelector('[data-import-basket]').click(); await wait(() => /GONE-SKU/.test(d.querySelector('#bnote').textContent)); // the unknown item is reported, not hidden
  const saved = (await pool.query('SELECT items FROM user_baskets WHERE user_id=$1', [uid])).rows[0].items; assert.deepEqual(saved, [{ sku, qty: 3 }]);
  await wait(() => d.querySelector('#hits').children.length); dom.window.close(); // let the portal's own catalogue search finish before the server stops
});
