// Needs PostgreSQL (run in CI or with DATABASE_URL set). Forces the step-up on; the unit tests in step-up.test.js need no database.
process.env.STEP_UP_REAUTH = '1';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
const { boot, Client, PW } = await import('./helpers.js');
const { pool } = await import('../src/db.js');
let ctx;
before(async () => { ctx = await boot(); });
after(async () => { await ctx.close(); });
const ID = '00000000-0000-4000-8000-000000000001';

test('refund and credit-note routes need a fresh password confirmation; a wrong password does not grant it', async () => {
  const f = new Client(ctx.base); await f.loginStaff('fin-stepup@example.test', 'finance_manager');
  let r = await f.req('POST', `/api/v1/admin/credit-notes/${ID}/refund`, {}); assert.equal(r.status, 403); assert.equal(r.body.error, 'reauth_required');
  r = await f.req('POST', `/api/v1/admin/invoices/${ID}/credit-notes`, { reason: 'test', lines: [{ invoice_line_no: 1, qty: 1 }] }); assert.equal(r.status, 403); assert.equal(r.body.error, 'reauth_required');
  r = await f.req('POST', '/api/v1/auth/reauth', { password: 'Wrong-Password-123' }); assert.equal(r.status, 401);
  r = await f.req('POST', `/api/v1/admin/credit-notes/${ID}/refund`, {}); assert.equal(r.body.error, 'reauth_required');
  r = await f.req('POST', '/api/v1/auth/reauth', { password: PW }); assert.equal(r.status, 200);
  r = await f.req('POST', `/api/v1/admin/credit-notes/${ID}/refund`, {}); assert.notEqual(r.body?.error, 'reauth_required'); // now reaches the handler (503 without a gateway, or 404)
});

test('the confirmation is per session and expires', async () => {
  const a = new Client(ctx.base); await a.loginStaff('fin-a@example.test', 'finance_manager');
  assert.equal((await a.req('POST', '/api/v1/auth/reauth', { password: PW })).status, 200);
  await pool.query(`UPDATE sessions SET reauth_at = now() - interval '10 minutes' WHERE user_id=(SELECT id FROM users WHERE email='fin-a@example.test')`);
  assert.equal((await a.req('POST', `/api/v1/admin/credit-notes/${ID}/refund`, {})).body.error, 'reauth_required');
  const b = new Client(ctx.base); await b.loginStaff('fin-b@example.test', 'finance_manager');
  assert.equal((await b.req('POST', `/api/v1/admin/credit-notes/${ID}/refund`, {})).body.error, 'reauth_required'); // a different session never inherits it
});

test('a deactivated account cannot sign in and its open session stops working at once', async () => {
  const s = new Client(ctx.base); await s.loginStaff('gone@example.test', 'support_engineer');
  assert.equal((await s.req('GET', '/api/v1/me')).status, 200);
  await pool.query(`UPDATE users SET is_active=false WHERE email='gone@example.test'`);
  assert.equal((await s.req('GET', '/api/v1/me')).status, 401);
  const again = new Client(ctx.base);
  const r = await again.req('POST', '/api/v1/auth/login', { email: 'gone@example.test', password: PW, totp: '000000' });
  assert.equal(r.status, 401); assert.equal(r.body.error, 'invalid_credentials'); // identical to a wrong password
  await pool.query(`UPDATE users SET is_active=true WHERE email='gone@example.test'`);
});
