import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
// Generate ephemeral credentials for this isolated integration test process.
Object.assign(process.env, { PAYMENT_WEBHOOK_SECRET: randomBytes(32).toString('hex'), AUTH_RATE_MAX: '100000', API_RATE_MAX: '100000' });
const { boot, Client, PW } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { JSDOM } = await import('jsdom');
const { hashPassword, newMfaSecret, newBackupCodes, hashBackup } = await import('../src/security.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let seq = 0;
async function ui(path, cookie = '', slow = {}) { // loads the real page and its scripts in a simulated browser; refresh every 200 ms for the tests
  const html = (await (await fetch(app.base + path)).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''); let jar = cookie;
  const dom = new JSDOM(html, { url: app.base + path, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) { w.SRTS_REFRESH_MS = 200;
    w.__calls = {}; w.fetch = async (u, o = {}) => { for (const k of Object.keys(slow)) if (String(u).includes(k)) { w.__calls[k] = (w.__calls[k] || 0) + 1; await sleep(slow[k]); } const r = await fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: jar } }); const sc = r.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0]; return r; };
    w.Element.prototype.scrollIntoView ??= function () {}; w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; Object.defineProperty(w.HTMLDialogElement.prototype, 'open', { get() { return this.hasAttribute('open'); }, configurable: true }); } });
  const d = dom.window.document, q = s => d.querySelector(s), wait = async (fn, ms = 6000) => { const t = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout: ' + fn); await sleep(25); } }; await wait(() => dom.window.SRTS_LIVE); return { dom, d, q, wait }; // enhancements.js loads after the page's own script
}
async function newRfq(cust, sku) { return (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Whitefield', place_of_supply: '29' })).body; }
const anySku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku;

test('admin: lists update by themselves, but not while an RFQ is open for editing', async () => {
  const adm = new Client(app.base), cust = new Client(app.base); await adm.loginStaff('enh-adm@example.invalid', 'super_admin'); await cust.loginCustomer('enh-c@example.invalid', 'Enhance Co'); const sku = await anySku();
  const r1 = await newRfq(cust, sku); const { dom, q, wait } = await ui('/admin/', adm.cookie); await wait(() => !q('#app').hidden); q('[data-tab=rfqs]').click(); await wait(() => q('#view').textContent.includes(r1.number));
  const r2 = await newRfq(cust, sku); await wait(() => q('#view').textContent.includes(r2.number)); assert.match(q('#live').textContent, /^Live · updated/); // appeared with no click or reload
  dom.window.SRTS_LIVE.pause(); await sleep(400); q(`[data-open="${r1.id}"]`).click(); await wait(() => q('[data-make]')); dom.window.SRTS_LIVE.resume(); const r3 = await newRfq(cust, sku); await sleep(900); assert.ok(!q('#view').textContent.includes(r3.number), 'must not refresh while an RFQ is open'); assert.ok(q('[data-make]'));
  dom.window.close();
});
test('admin: sign in with a one-time backup code', async () => {
  const secret = newMfaSecret(), codes = newBackupCodes(1), id = (await pool.query(`INSERT INTO users(email,password_hash,role,email_verified,mfa_secret) VALUES('enh-bc@example.invalid',$1,'super_admin',true,$2) RETURNING id`, [await hashPassword(PW), secret])).rows[0].id;
  await pool.query('INSERT INTO mfa_backup_codes(user_id,code_hash) VALUES($1,$2)', [id, hashBackup(codes[0])]); const { dom, q, wait } = await ui('/admin/'); await wait(() => !q('#login').hidden);
  q('[name=email]').value = 'enh-bc@example.invalid'; q('[name=password]').value = PW; q('#lf').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await wait(() => !q('#staff-mfa-login').hidden); assert.equal(q('#app').hidden, true); assert.equal(q('#staff-credentials').hidden, true);
  q('#staff-mfa-switch').click(); assert.equal(q('[name=totp]').disabled, true); assert.equal(q('[name=backup_code]').disabled, false);
  q('[name=backup_code]').value = codes[0]; q('#lf').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await wait(() => !q('#app').hidden); assert.equal((await pool.query('SELECT used_at FROM mfa_backup_codes WHERE user_id=$1', [id])).rows[0].used_at !== null, true); dom.window.close();
});
test('account: lists update by themselves, but a half-typed message is never thrown away', async () => {
  const c = new Client(app.base); await c.loginCustomer('enh-acc@example.invalid', 'Acc Co'); const { dom, q, wait } = await ui('/account/', c.cookie), L = dom.window.SRTS_LIVE; await wait(() => !q('#app').hidden); L.pause(); await sleep(300); q('[data-tab=support]').click(); await wait(() => q('#tnew')); q('[data-st=tickets]').click(); L.resume();
  const t1 = (await c.req('POST', '/api/v1/tickets', { subject: 'First question', body: 'Hello' })).body; await wait(() => q('#view').textContent.includes(t1.number)); assert.match(q('#live').textContent, /^Live · updated/);
  L.pause(); await sleep(300); q('[data-st=new]').click(); const badge = q('.st-n').textContent; q('#ts').value = 'Half typed subj'; q('#ts').dispatchEvent(new dom.window.Event('input', { bubbles: true })); L.resume(); const t2 = (await c.req('POST', '/api/v1/tickets', { subject: 'Second question', body: 'Hello again' })).body;
  await sleep(500); const n = L.count; await sleep(900); assert.equal(L.count, n, 'no refresh while a field has been edited'); assert.equal(q('.st-n').textContent, badge, 'ticket count not refreshed while typing'); assert.equal(q('#ts').value, 'Half typed subj'); dom.window.close();
});
test('account: switching tab while a refresh is still loading shows the chosen tab, not the old one', async () => {
  const c = new Client(app.base); await c.loginCustomer('enh-stale@example.invalid', 'Stale Co'); const { dom, q, wait } = await ui('/account/', c.cookie, { '/api/v1/orders': 500 }); await wait(() => !q('#app').hidden);
  q('[data-tab=orders]').click(); await wait(() => q('#view h2')?.textContent === 'Orders'); const before = dom.window.__calls['/api/v1/orders'];
  await wait(() => dom.window.__calls['/api/v1/orders'] > before);              // a background refresh of Orders is now in flight (its answer is delayed 500 ms)
  q('[data-tab=invoices]').click(); await wait(() => q('#view h2')?.textContent === 'Invoices'); const seen = []; for (let i = 0; i < 30; i++) { seen.push(q('#view h2')?.textContent || '-'); await sleep(50); }
  assert.ok(!seen.includes('Orders'), 'the late Orders answer replaced the Invoices tab: ' + seen.join(' | ')); assert.equal(q('#view h2').textContent, 'Invoices'); dom.window.close();
});
test('account: change password, download link and two-step account deletion request on the Profile tab', async () => {
  const c = new Client(app.base); await c.loginCustomer('enh-sec@example.invalid'); const { dom, q, wait } = await ui('/account/', c.cookie); await wait(() => !q('#app').hidden); q('[data-tab=profile]').click(); await wait(() => q('#secpanel'));
  assert.equal(q('#secpanel a[download]').getAttribute('href'), '/api/v1/me/export'); const set = (n, v) => { q(`#pwf [name=${n}]`).value = v; };
  const newPassword = 'Aa1!' + randomBytes(24).toString('hex'), wrongPassword = 'Aa1!' + randomBytes(24).toString('hex');
  set('current_password', wrongPassword); set('new_password', newPassword); q('#pwf').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true })); await wait(() => /not correct/.test(q('#toast').textContent));
  set('current_password', PW); set('new_password', newPassword); q('#pwf').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true })); await wait(() => /Password changed/.test(q('#toast').textContent));
  assert.equal((await new Client(app.base).req('POST', '/api/v1/auth/login', { email: 'enh-sec@example.invalid', password: newPassword })).status, 200);
  q('#erase').click(); assert.match(q('#erase').textContent, /confirm/); assert.equal((await pool.query(`SELECT count(*) c FROM outbox WHERE subject LIKE 'Data erasure request%' AND body LIKE '%enh-sec@example.invalid%'`)).rows[0].c, 0);
  q('#erase').click(); await wait(() => /recorded/.test(q('#toast').textContent)); assert.equal((await pool.query(`SELECT count(*) c FROM outbox WHERE subject LIKE 'Data erasure request%' AND body LIKE '%enh-sec@example.invalid%'`)).rows[0].c, 1); dom.window.close();
});

test('account: live refresh waits while a glass dropdown is focused or open, then resumes', async () => {
  const c = new Client(app.base); await c.loginCustomer('enh-sel@example.invalid', 'Select Co'); const { dom, q, wait } = await ui('/account/', c.cookie), L = dom.window.SRTS_LIVE; await wait(() => !q('#app').hidden); L.pause(); await sleep(300); q('[data-tab=support]').click(); await wait(() => q('#tnew') && q('#to').closest('.sel')); const badge = () => q('[data-st=tickets] .st-n').textContent, b0 = badge(); // the Support list is a sub-tab: the ticket count on its tab shows whether the view refreshed
  const trig = q('#to').closest('.sel').querySelector('.sel-trig'); trig.focus(); trig.click(); await wait(() => q('.sel-pop'));                  // the repo's custom dropdown is open
  const t1 = (await c.req('POST', '/api/v1/tickets', { subject: 'Dropdown test', body: 'Hello' })).body; L.resume(); await sleep(900); const n = L.count;
  assert.ok(badge() === b0, 'must not refresh while the dropdown is open'); assert.ok(q('.sel-pop'));
  trig.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(() => !q('.sel-pop')); await sleep(900); assert.equal(L.count, n, 'still focused on the control: keep waiting'); assert.ok(badge() === b0);
  trig.blur(); await wait(() => badge() !== b0); dom.window.close();      // refresh resumes once focus leaves the control
});
