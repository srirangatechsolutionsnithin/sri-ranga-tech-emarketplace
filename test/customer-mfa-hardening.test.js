// Failure paths of customer two-step enrolment (src/routes/customer-mfa.js). The happy path is in customer-workspace-security.test.js.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

Object.assign(process.env, { PAYMENT_WEBHOOK_SECRET: randomBytes(32).toString('hex'), MFA_ENCRYPTION_KEYS: '1:' + randomBytes(32).toString('base64'), AUTH_RATE_MAX: '100000', API_RATE_MAX: '100000', REAUTH_RATE_MAX: '100000' });
const { boot, Client, PW } = await import('./helpers.js');
const { pool } = await import('../src/db.js');
const { totp } = await import('../src/security.js');
let app; before(async () => { app = await boot(); }); after(async () => { if (app) await app.close(); });
const V = '/api/v1', M = V + '/me/mfa', C = () => new Client(app.base);
const enable = async (email) => { const c = C(); await c.loginCustomer(email, 'Mfa Co'); const s = await c.req('POST', M + '/start', { password: PW }); const code = totp(s.body.setup_key); const r = await c.req('POST', M + '/confirm', { totp: code }); assert.equal(r.status, 200); return { c, key: s.body.setup_key, code, backup: r.body.backup_codes }; };

test('every MFA route needs a signed-in customer; staff are refused', async () => {
  for (const [m, p] of [['GET', M], ['POST', M + '/start'], ['POST', M + '/confirm'], ['POST', M + '/disable'], ['POST', M + '/defer']]) assert.equal((await C().req(m, p, m === 'GET' ? undefined : {})).status, 401, p);
  const s = C(); await s.loginStaff('mfa-h-staff@x.in', 'super_admin');
  assert.equal((await s.req('GET', M)).status, 403);
  assert.equal((await s.req('POST', M + '/start', { password: PW })).status, 403);
});

test('confirm needs a started setup; bodies are strict; a wrong code never enables MFA', async () => {
  const c = C(); await c.loginCustomer('mfa-h-a@x.in', 'Mfa A');
  assert.equal((await c.req('POST', M + '/confirm', { totp: '123456' })).status, 409, 'no pending setup');
  assert.equal((await c.req('POST', M + '/start', { password: PW, extra: 1 })).status, 400);
  assert.equal((await c.req('POST', M + '/start', {})).status, 400);
  await c.req('POST', M + '/start', { password: PW });
  assert.equal((await c.req('POST', M + '/confirm', { totp: 'abcdef' })).status, 400, 'six digits only');
  const bad = await c.req('POST', M + '/confirm', { totp: '000000' }); assert.ok([400].includes(bad.status) || bad.body.error === 'invalid_mfa_code');
  assert.equal((await c.req('GET', M)).body.enabled, false);
});

test('a pending setup locks after five wrong codes, even for the right code afterwards', async () => {
  const c = C(); await c.loginCustomer('mfa-h-b@x.in', 'Mfa B');
  const s = await c.req('POST', M + '/start', { password: PW }); const right = totp(s.body.setup_key);
  const wrong = right === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await c.req('POST', M + '/confirm', { totp: wrong })).body.error, 'invalid_mfa_code');
  const late = await c.req('POST', M + '/confirm', { totp: right }); assert.equal(late.status, 409); assert.equal(late.body.error, 'mfa_setup_expired');
  assert.equal((await c.req('GET', M)).body.enabled, false);
  const again = await c.req('POST', M + '/start', { password: PW }); assert.equal(again.status, 200, 'a fresh start resets the attempts');
  assert.equal((await c.req('POST', M + '/confirm', { totp: totp(again.body.setup_key) })).status, 200);
});

test('restarting replaces the pending key; an expired setup is refused', async () => {
  const c = C(); await c.loginCustomer('mfa-h-c@x.in', 'Mfa C');
  const one = await c.req('POST', M + '/start', { password: PW }), two = await c.req('POST', M + '/start', { password: PW });
  assert.notEqual(one.body.setup_key, two.body.setup_key);
  await pool.query(`UPDATE customer_mfa_pending SET expires_at=now()-interval '1 minute' WHERE user_id=(SELECT id FROM users WHERE email='mfa-h-c@x.in')`);
  assert.equal((await c.req('POST', M + '/confirm', { totp: totp(two.body.setup_key) })).body.error, 'mfa_setup_expired');
});

test('start is refused when MFA is already on; wrong passwords lock the account after five tries', async () => {
  const { c } = await enable('mfa-h-d@x.in');
  const again = await c.req('POST', M + '/start', { password: PW }); assert.equal(again.status, 409); assert.equal(again.body.error, 'mfa_already_enabled');
  const v = C(); await v.loginCustomer('mfa-h-e@x.in', 'Mfa E');
  for (let i = 0; i < 5; i++) assert.equal((await v.req('POST', M + '/start', { password: 'Wrong-Password-1!' + i })).status, 401);
  assert.equal((await v.req('POST', M + '/start', { password: PW })).status, 401, 'correct password is refused while locked');
});

test('disable: needs exactly one factor, refuses a replayed code, works with a fresh code or once-only recovery code', async () => {
  const { c, key, code, backup } = await enable('mfa-h-f@x.in');
  assert.equal((await c.req('POST', M + '/disable', { password: PW })).status, 400, 'no factor');
  assert.equal((await c.req('POST', M + '/disable', { password: PW, totp: code, backup_code: backup[0] })).status, 400, 'two factors');
  assert.equal((await c.req('POST', M + '/disable', { password: 'Wrong-Password-1!', totp: code })).status, 401);
  const replay = await c.req('POST', M + '/disable', { password: PW, totp: code }); assert.equal(replay.status, 400, 'the code used to enrol cannot be replayed');
  assert.equal((await c.req('GET', M)).body.enabled, true);
  assert.equal((await c.req('POST', M + '/disable', { password: PW, backup_code: 'AAAA-AAAA-AAAA-AAAA' })).status, 400, 'unknown recovery code');
  const ok = await c.req('POST', M + '/disable', { password: PW, backup_code: backup[2] }); assert.equal(ok.status, 200); assert.equal(ok.body.enabled, false);
  assert.equal((await c.req('POST', M + '/disable', { password: PW, backup_code: backup[3] })).body.error, 'mfa_not_enabled');
  const left = (await pool.query(`SELECT count(*)::int n FROM mfa_backup_codes WHERE user_id=(SELECT id FROM users WHERE email='mfa-h-f@x.in')`)).rows[0].n; assert.equal(left, 0, 'recovery codes are removed with MFA');
  assert.ok(key);
});

test('defer only clears the setup prompt and never changes sign-in', async () => {
  const c = C(); await c.loginCustomer('mfa-h-g@x.in', 'Mfa G');
  assert.equal((await c.req('POST', M + '/defer', { enabled: true })).status, 400);
  const r = await c.req('POST', M + '/defer', {}); assert.equal(r.status, 200); assert.equal(r.body.setup_requested, false);
  assert.equal((await c.req('GET', M)).body.enabled, false);
});
