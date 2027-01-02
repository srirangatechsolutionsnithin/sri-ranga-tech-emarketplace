import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
Object.assign(process.env, { PAYMENT_WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef', AUTH_RATE_MAX: '100000', API_RATE_MAX: '100000' });
const { boot, Client, PW } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { config } = await import('../src/config.js'); const { createApp } = await import('../src/app.js');
const { hashPassword, newMfaSecret, totp, newBackupCodes, hashBackup } = await import('../src/security.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const PUBLIC = new Set(['POST /api/v1/public/enquiry', 'POST /api/v1/public/website-enquiry', 'POST /api/v1/auth/register', 'POST /api/v1/auth/verify-email', 'POST /api/v1/auth/org-invite', 'POST /api/v1/auth/org-invite/accept', 'POST /api/v1/auth/login', 'POST /api/v1/auth/password-reset/request', 'POST /api/v1/auth/password-reset/confirm', 'GET /api/v1/catalogue', 'GET /api/v1/catalogue-withdrawn', 'GET /api/v1/catalogue/:sku', 'GET /api/v1/catalogue/:sku/datasheet', 'GET /api/v1/payments/config', 'POST /api/v1/payments/webhook', 'GET /healthz',
  // government-API integrations: intentionally public, each authenticated by something other than a session (HMAC signature, single-use state + PKCE) or reveals only on/off
  'POST /api/v1/esign/callback', 'GET /api/v1/digilocker/callback', 'POST /api/v1/digilocker/login/start', 'GET /api/v1/digilocker/availability',
  // static public pages served by src/storefront.js (no data, no session): the storefront and the six policy pages
  'GET /', 'GET /marketplace', 'GET /marketplace/', 'GET /legal/:name', 'GET /robots.txt', 'GET /.well-known/security.txt', 'GET /sitemap.xml', 'GET /assets/logo.png', 'GET /favicon.ico', 'GET /assets/store/:name', 'GET /assets/store/product-images/:name', 'GET /assets/store/fonts/google-sans/v77/:name', 'GET /assets/store/fonts/google-sans/:name', 'GET /assets/store/brand-logos/v1/:name', 'GET /account/_record-ui/:name', 'GET /admin/_record-ui/:name', 'GET /products', 'GET /products/:sku', 'GET /products/static/page.css']); /* product pages: public catalogue data only */ // // the storefront's own css/js (four whitelisted names, no session data)
const routes = createApp()._router.stack.filter(l => l.route).flatMap(l => Object.keys(l.route.methods).flatMap(m => [l.route.path].flat().map(path => ({ method: m.toUpperCase(), path }))));
const url = p => app.base + p.replace(/:\w+/g, crypto.randomUUID());
const call = (r, headers = {}) => fetch(url(r.path), { method: r.method, headers: { 'content-type': 'application/json', ...headers }, body: r.method === 'GET' ? undefined : '{}' });

test('authorization matrix: every route that is not on the public list refuses anonymous callers', async () => {
  assert.ok(routes.length > 40, `route discovery should find the API routes, found ${routes.length}`); const bad = [];
  for (const r of routes.filter(r => !PUBLIC.has(`${r.method} ${r.path}`))) { const s = (await call(r)).status; if (s !== 401) bad.push(`${r.method} ${r.path} -> ${s}`); }
  assert.deepEqual(bad, []);
  // Both previously added public endpoints have narrow safeguards, not session auth.
  assert.equal((await fetch(app.base + '/assets/store/product-images/manifest.json')).status, 200);
  assert.equal((await fetch(app.base + '/assets/store/product-images/unapproved-file.png')).status, 404);
  // Self-hosted typography and brand marks: fixed allow-lists of names, no session data.
  assert.equal((await fetch(app.base + '/assets/store/fonts/google-sans/v77/normal-latin.woff2')).status, 200);
  assert.equal((await fetch(app.base + '/assets/store/fonts/google-sans/v77/not-listed.woff2')).status, 404);
  assert.equal((await fetch(app.base + '/assets/store/brand-logos/v1/cisco.png')).status, 200);
  assert.equal((await fetch(app.base + '/assets/store/brand-logos/v1/not-listed.png')).status, 404);
  // Shared record UI served to the account portal: public static assets, allow-listed by name.
  for (const n of ['table-pages.js', 'record-ui.css']) assert.equal((await fetch(app.base + '/account/_record-ui/' + n)).status, 200);
  for (const n of ['not-listed.js', 'store.js', '..%2Fsrc%2Fconfig.js']) assert.equal((await fetch(app.base + '/account/_record-ui/' + n)).status, 404);
  for (const n of ['table-pages.js', 'record-ui.css']) assert.equal((await fetch(app.base + '/admin/_record-ui/' + n)).status, 200);
  for (const n of ['not-listed.js', 'admin.js', '..%2Fsrc%2Fconfig.js']) assert.equal((await fetch(app.base + '/admin/_record-ui/' + n)).status, 404);
  const website = { method: 'POST', path: '/api/v1/public/website-enquiry' };
  assert.equal((await call(website)).status, 403, 'no origin is refused');
  assert.equal((await call(website, { origin: 'https://elsewhere.example' })).status, 403, 'unapproved origin is refused');
  assert.equal((await call(website, { origin: 'https://sri-ranga.com' })).status, 400, 'approved origin still validates the request');
});
test('authorization matrix: customers are refused on every /admin route, and CSRF is enforced on every authenticated write', async () => {
  const c = new Client(app.base); await c.loginCustomer('sec-c@x.in'); const bad = [];
  for (const r of routes.filter(r => r.path.includes('/admin/') && !PUBLIC.has(`${r.method} ${r.path}`))) { const s = (await call(r, { cookie: c.cookie, 'x-csrf-token': c.csrf })).status; if (s !== 403) bad.push(`${r.method} ${r.path} -> ${s}`); }
  for (const r of routes.filter(r => r.method !== 'GET' && !PUBLIC.has(`${r.method} ${r.path}`))) { const s = (await call(r, { cookie: c.cookie })).status; if (s !== 403) bad.push(`no-csrf ${r.method} ${r.path} -> ${s}`); }
  assert.deepEqual(bad, []);
});
test('security headers on API responses; production session cookie is __Host-, Secure, HttpOnly, SameSite, path=/ and has no Domain', async () => {
  const r = await fetch(app.base + '/api/v1/catalogue?limit=1'); const h = k => r.headers.get(k);
  assert.equal(h('x-content-type-options'), 'nosniff'); assert.match(h('strict-transport-security'), /max-age=\d{7,}/); assert.equal(h('x-powered-by'), null); assert.equal(h('referrer-policy'), 'no-referrer'); assert.match(h('permissions-policy'), /camera=\(\)/); assert.equal(h('cache-control'), 'no-store'); assert.match(h('content-security-policy'), /frame-ancestors 'none'/); assert.equal(h('cross-origin-resource-policy'), 'same-origin');
  const env = config.env; config.env = 'production';
  try { const c = new Client(app.base); await c.req('POST', '/api/v1/auth/register', { email: 'ck@x.in', password: PW, organisation: 'Ck' }); const t = (await pool.query(`SELECT body FROM outbox WHERE to_email='ck@x.in'`)).rows[0].body.split(': ')[1]; await c.req('POST', '/api/v1/auth/verify-email', { token: t });
    const l = await c.req('POST', '/api/v1/auth/login', { email: 'ck@x.in', password: PW }); const sc = l.headers.get('set-cookie'); assert.match(sc, /^__Host-sid=/); for (const f of [/Secure/i, /HttpOnly/i, /SameSite=Lax/i, /Path=\//i]) assert.match(sc, f); assert.doesNotMatch(sc, /Domain=/i); c.csrf = l.body.csrfToken; assert.equal((await c.req('GET', '/api/v1/me')).status, 200); }
  finally { config.env = env; }
});
test('staff MFA: a TOTP code works once (replay blocked), backup codes work once, bad formats are rejected', async () => {
  const secret = newMfaSecret(), codes = newBackupCodes(2); const id = (await pool.query(`INSERT INTO users(email,password_hash,role,email_verified,mfa_secret) VALUES('mfa2@sri.in',$1,'super_admin',true,$2) RETURNING id`, [await hashPassword(PW), secret])).rows[0].id;
  for (const k of codes) await pool.query('INSERT INTO mfa_backup_codes(user_id,code_hash) VALUES($1,$2)', [id, hashBackup(k)]); const login = body => new Client(app.base).req('POST', '/api/v1/auth/login', { email: 'mfa2@sri.in', password: PW, ...body });
  const code = totp(secret); assert.equal((await login({ totp: code })).status, 200); assert.equal((await login({ totp: code })).status, 401); // same code, same 30 s window: refused
  assert.equal((await login({ backup_code: codes[0] })).status, 200); assert.equal((await login({ backup_code: codes[0] })).status, 401); assert.equal((await login({ backup_code: codes[1].toLowerCase().replace('-', '') })).status, 200);
  assert.equal((await login({ backup_code: 'not a code' })).status, 400); assert.equal((await login({})).body.error, 'mfa_required'); assert.equal((await login({ totp: '123456' })).status, 401);
});
test('sessions expire when idle (2 h customers, 30 min staff) and password change signs out other devices', async () => {
  const c = new Client(app.base), s = new Client(app.base); await c.loginCustomer('idle@x.in'); await s.loginStaff('idle-s@sri.in', 'sales_manager'); const sid = k => crypto.createHash('sha256').update(k.cookie.split('=')[1]).digest('hex');
  await pool.query(`UPDATE sessions SET last_seen=now()-interval '29 minutes' WHERE id=$1`, [sid(s)]); assert.equal((await s.req('GET', '/api/v1/me')).status, 200);
  await pool.query(`UPDATE sessions SET last_seen=now()-interval '31 minutes' WHERE id=$1`, [sid(s)]); assert.equal((await s.req('GET', '/api/v1/me')).status, 401);
  await pool.query(`UPDATE sessions SET last_seen=now()-interval '90 minutes' WHERE id=$1`, [sid(c)]); assert.equal((await c.req('GET', '/api/v1/me')).status, 200); await pool.query(`UPDATE sessions SET last_seen=now()-interval '3 hours' WHERE id=$1`, [sid(c)]); assert.equal((await c.req('GET', '/api/v1/me')).status, 401);
  const a = new Client(app.base), other = new Client(app.base); await a.loginCustomer('pwchg@x.in'); const lo = await other.req('POST', '/api/v1/auth/login', { email: 'pwchg@x.in', password: PW }); other.csrf = lo.body.csrfToken;
  assert.equal((await a.req('POST', '/api/v1/me/password', { current_password: 'wrong-password-123', new_password: 'Another-Strong-Pass-77' })).body.error, 'wrong_password'); assert.equal((await a.req('POST', '/api/v1/me/password', { current_password: PW, new_password: 'short' })).body.error, 'weak_password');
  assert.equal((await a.req('POST', '/api/v1/me/password', { current_password: PW, new_password: 'Another-Strong-Pass-77' })).status, 200); assert.equal((await a.req('GET', '/api/v1/me')).status, 200); assert.equal((await other.req('GET', '/api/v1/me')).status, 401);
  assert.equal((await new Client(app.base).req('POST', '/api/v1/auth/login', { email: 'pwchg@x.in', password: PW })).status, 401); assert.equal((await new Client(app.base).req('POST', '/api/v1/auth/login', { email: 'pwchg@x.in', password: 'Another-Strong-Pass-77' })).status, 200);
});
test('privacy: data export contains only the caller\'s data; erasure requests are recorded and queued for staff', async () => {
  const a = new Client(app.base), b = new Client(app.base); await a.loginCustomer('exp-a@x.in', 'Alpha Exports'); await b.loginCustomer('exp-b@x.in', 'Beta Exports'); const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku;
  const rfq = (await a.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Alpha site', place_of_supply: '29' })).body; const ea = (await a.req('GET', '/api/v1/me/export')).body, eb = (await b.req('GET', '/api/v1/me/export')).body;
  assert.equal(ea.rfqs[0].number, rfq.number); assert.equal(eb.rfqs.length, 0); assert.equal(ea.profile.email, 'exp-a@x.in'); assert.ok(!JSON.stringify(ea).includes('password_hash') && !JSON.stringify(eb).includes('Alpha'));
  assert.equal((await a.req('POST', '/api/v1/me/erasure-request')).status, 202); assert.ok((await pool.query(`SELECT 1 FROM outbox WHERE subject LIKE 'Data erasure request%' AND body LIKE '%exp-a@x.in%'`)).rowCount); assert.ok((await pool.query(`SELECT 1 FROM audit_log WHERE action='privacy.erasure_request'`)).rowCount);
});
test('injection and mass-assignment attempts never cause server errors or data loss', async () => {
  const c = new Client(app.base); await c.loginCustomer('fuzz@x.in'); const before = (await pool.query('SELECT count(*) FROM products')).rows[0].count; const bad = [];
  const P = ["'; DROP TABLE products;--", "' OR '1'='1", '1; SELECT pg_sleep(5)--', '\\u0000', '%00', '../../etc/passwd', '${7*7}', '{{7*7}}', '<script>alert(1)</script>', 'a'.repeat(5000), '%27%20OR%201=1', '" OR ""="'];
  for (const p of P) { const q = encodeURIComponent(p); const rs = await Promise.all([fetch(app.base + `/api/v1/catalogue?q=${q}&section=${q}&brand=${q}`), fetch(app.base + `/api/v1/catalogue/${q}`), fetch(app.base + `/api/v1/catalogue/${q}/datasheet`), new Client(app.base).req('POST', '/api/v1/auth/login', { email: p, password: p }), new Client(app.base).req('POST', '/api/v1/auth/register', { email: p, password: p, organisation: p }),
    c.req('POST', '/api/v1/tickets', { subject: p + 'xx', body: p }), c.req('PATCH', '/api/v1/me', { full_name: p, billing_address: p }), c.req('POST', '/api/v1/rfqs', { items: [{ sku: p, qty: 1 }], delivery_location: p + 'abc', place_of_supply: '29' })]);
    rs.forEach((r, i) => { if (r.status >= 500) bad.push(`#${i} ${JSON.stringify(p).slice(0, 30)} -> ${r.status}`); }); }
  assert.deepEqual(bad, []); assert.equal((await pool.query('SELECT count(*) FROM products')).rows[0].count, before); assert.ok((await pool.query(`SELECT to_regclass('public.users') t`)).rows[0].t);
  assert.equal((await new Client(app.base).req('POST', '/api/v1/auth/register', { email: 'ma@x.in', password: PW, organisation: 'M', role: 'super_admin' })).status, 400); assert.equal((await c.req('PATCH', '/api/v1/me', { role: 'super_admin' })).status, 400);
  assert.equal((await pool.query(`SELECT role FROM users WHERE email='fuzz@x.in'`)).rows[0].role, 'customer');
});
test('stored XSS: customer-supplied HTML is shown as text in the admin dashboard, never as markup', async () => {
  const evil = '<img src=x onerror="window.__pwned=1">'; const c = new Client(app.base); await c.loginCustomer('xss@x.in', evil); const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku;
  await c.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: evil + ' street', place_of_supply: '29', notes: evil }); const adm = new Client(app.base); await adm.loginStaff('xss-adm@sri.in', 'super_admin');
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''); const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) { w.fetch = async (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: adm.cookie } }); } });
  try {
  const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
  await wait(() => !d.querySelector('#app').hidden); d.querySelector('[data-tab=rfqs]').click(); await wait(() => d.querySelector('[data-open]')); d.querySelector('[data-open]').click(); await wait(() => d.querySelector('#dlg').textContent.includes('Deliver to'));
  assert.equal(d.querySelectorAll('#view img').length, 0); assert.ok(d.querySelector('#view').textContent.includes('<img src=x')); assert.equal(dom.window.__pwned, undefined);
  } finally { dom.window.close(); } // a failed wait must not leave the page's timers running and hang the whole run
});
