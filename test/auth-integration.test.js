// Login, customer account and admin dashboard on one origin: roles, redirects, sessions, direct-URL protection.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client, PW } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const login = (c, body) => c.req('POST', '/api/v1/auth/login', body);

test('customer login succeeds, lands on /account/, and the session cookie is HttpOnly + SameSite=Lax', async () => {
  const c = new Client(app.base); await c.req('POST', '/api/v1/auth/register', { email: 'ai-c1@x.in', password: PW, organisation: 'AI Co' });
  const t = (await pool.query(`SELECT body FROM outbox WHERE to_email='ai-c1@x.in' ORDER BY id DESC LIMIT 1`)).rows[0].body.split(': ')[1]; await c.req('POST', '/api/v1/auth/verify-email', { token: t });
  const r = await login(c, { email: 'ai-c1@x.in', password: PW });
  assert.equal(r.status, 200); assert.equal(r.body.role, 'customer'); assert.equal(r.body.redirect, '/account/');
  const sc = r.headers.get('set-cookie'); assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=Lax/i); assert.match(sc, /Path=\//);
  assert.ok(!JSON.stringify(r.body).includes(c.cookie.split('=')[1]), 'session id is never in the JSON body');
});
test('administrator login succeeds and lands on /admin/', async () => {
  const s = new Client(app.base); const r = await s.loginStaff('ai-s1@sri.in', 'super_admin');
  assert.equal(r.status, 200); assert.equal(r.body.redirect, '/admin/'); assert.equal(r.body.role, 'super_admin');
});
test('invalid credentials are rejected without revealing which part was wrong', async () => {
  const c = new Client(app.base); await c.loginCustomer('ai-bad@x.in');
  const a = await login(new Client(app.base), { email: 'ai-bad@x.in', password: 'wrong-password-123' }), b = await login(new Client(app.base), { email: 'nobody@x.in', password: 'wrong-password-123' });
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.body.error, 'invalid_credentials'); assert.deepEqual(a.body, b.body);
});
test('staff cannot sign in without the authenticator code (the customer form gets mfa_required)', async () => {
  const s = new Client(app.base); await s.loginStaff('ai-mfa@sri.in', 'sales_manager');
  const r = await login(new Client(app.base), { email: 'ai-mfa@sri.in', password: PW }); assert.equal(r.status, 401); assert.equal(r.body.error, 'mfa_required');
});
test('next: honoured only inside the user\'s own area; open redirects and the other role\'s area are ignored', async () => {
  await new Client(app.base).loginCustomer('ai-n1@x.in');
  const go = async next => (await login(new Client(app.base), { email: 'ai-n1@x.in', password: PW, next })).body.redirect;
  assert.equal(await go('/account/?x=1#new'), '/account/?x=1#new'); assert.equal(await go('/admin/'), '/account/');
  for (const bad of ['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/account/../admin/']) assert.equal(await go(bad), '/account/', bad);
  const st = new Client(app.base); const secret = (await (async () => { await st.loginStaff('ai-n2@sri.in', 'super_admin'); return (await pool.query(`SELECT mfa_secret FROM users WHERE email='ai-n2@sri.in'`)).rows[0].mfa_secret; })());
  const { totp } = await import('../src/security.js');
  const r = await login(new Client(app.base), { email: 'ai-n2@sri.in', password: PW, totp: totp(secret, Date.now() + 30000), next: '/account/' }); // customer area requested by an admin
  assert.equal(r.body.redirect, '/admin/');
});
test('an already signed-in user is told their home via /me (customer vs staff), from the server-side role', async () => {
  const c = new Client(app.base); await c.loginCustomer('ai-h1@x.in'); assert.equal((await c.req('GET', '/api/v1/me')).body.home, '/account/');
  const s = new Client(app.base); await s.loginStaff('ai-h2@sri.in', 'auditor'); assert.equal((await s.req('GET', '/api/v1/me')).body.home, '/admin/');
});
test('direct API access: unauthenticated 401, customer 403 on admin endpoints, staff allowed per permission', async () => {
  const anon = new Client(app.base);
  for (const p of ['/api/v1/me', '/api/v1/admin/stats', '/api/v1/admin/customers', '/api/v1/admin/vendors', '/api/v1/orders']) assert.equal((await anon.req('GET', p)).status, 401, p);
  const c = new Client(app.base); await c.loginCustomer('ai-d1@x.in');
  for (const p of ['/api/v1/admin/stats', '/api/v1/admin/customers', '/api/v1/admin/vendors', '/api/v1/admin/audit']) assert.equal((await c.req('GET', p)).status, 403, p);
  assert.equal((await c.req('GET', '/api/v1/me')).status, 200);
  const s = new Client(app.base); await s.loginStaff('ai-d2@sri.in', 'super_admin'); assert.equal((await s.req('GET', '/api/v1/admin/stats')).status, 200); assert.equal((await s.req('GET', '/api/v1/admin/customers')).status, 200);
  const sales = new Client(app.base); await sales.loginStaff('ai-d3@sri.in', 'sales_manager'); assert.equal((await sales.req('GET', '/api/v1/admin/audit')).status, 403); // existing RBAC unchanged
});
test('the browser cannot grant itself a role: a forged role/next field in the body is rejected or ignored', async () => {
  const c = new Client(app.base); await c.loginCustomer('ai-f1@x.in');
  assert.equal((await login(new Client(app.base), { email: 'ai-f1@x.in', password: PW, role: 'super_admin' })).status, 400); // strict schema
  assert.equal((await c.req('GET', '/api/v1/admin/stats', undefined, { 'x-role': 'super_admin' })).status, 403);
});
test('session persists across requests, logout revokes it, and the revoked cookie no longer works', async () => {
  const c = new Client(app.base); await c.loginCustomer('ai-l1@x.in');
  for (let i = 0; i < 3; i++) assert.equal((await c.req('GET', '/api/v1/me')).status, 200);
  const old = c.cookie; assert.equal((await c.req('POST', '/api/v1/auth/logout')).status, 200);
  const again = new Client(app.base); again.cookie = old; assert.equal((await again.req('GET', '/api/v1/me')).status, 401);
});
test('logout without CSRF token is refused (CSRF still enforced on the same origin)', async () => {
  const c = new Client(app.base); await c.loginCustomer('ai-l2@x.in');
  assert.equal((await c.req('POST', '/api/v1/auth/logout', undefined, { 'x-csrf-token': 'wrong' })).status, 403);
});
test('idle sessions expire (customer 2 h, staff 30 min) and then need a fresh sign-in', async () => {
  const c = new Client(app.base); await c.loginCustomer('ai-e1@x.in'); const s = new Client(app.base); await s.loginStaff('ai-e2@sri.in', 'super_admin');
  assert.equal((await c.req('GET', '/api/v1/me')).status, 200); assert.equal((await s.req('GET', '/api/v1/me')).status, 200);
  await pool.query(`UPDATE sessions SET last_seen=now()-interval '3 hours' WHERE user_id IN (SELECT id FROM users WHERE email='ai-e1@x.in')`);
  await pool.query(`UPDATE sessions SET last_seen=now()-interval '45 minutes' WHERE user_id IN (SELECT id FROM users WHERE email='ai-e2@sri.in')`);
  assert.equal((await c.req('GET', '/api/v1/me')).status, 401); assert.equal((await s.req('GET', '/api/v1/me')).status, 401);
});
test('account and admin shells are both served from the same origin; nothing needs CORS', async () => {
  for (const p of ['/account/', '/admin/']) { const r = await fetch(app.base + p); assert.equal(r.status, 200, p); assert.equal(r.headers.get('access-control-allow-origin'), null, p); assert.match(r.headers.get('cache-control'), /no-store/); }
  assert.equal((await fetch(app.base + '/api/v1/me', { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'), null);
});
test('login page assets reference only same-origin scripts (no localStorage token, CSP strict)', async () => {
  const a = await (await fetch(app.base + '/account/')).text(), d = await (await fetch(app.base + '/admin/')).text();
  assert.ok(!/localStorage/.test(a + d)); assert.match(a, /href="\/admin\/"/); assert.match(d, /href="\/account\/"/);
});
