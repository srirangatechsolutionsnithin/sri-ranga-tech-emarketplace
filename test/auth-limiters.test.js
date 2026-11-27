import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const limiterOf = path => { const m = new RegExp('app\\.post\\(`\\$\\{V\\}' + path.replace(/[/]/g, '\\/') + '`,\\s*(?:auth,\\s*)?(\\w+Limit)').exec(src); return m && m[1]; };
test('each kind of authentication request has its own rate-limit bucket (F-13)', () => {
  const l = { register: limiterOf('/auth/register'), verify: limiterOf('/auth/verify-email'), login: limiterOf('/auth/login'), resetRequest: limiterOf('/auth/password-reset/request'), resetConfirm: limiterOf('/auth/password-reset/confirm'), password: limiterOf('/me/password') };
  for (const [k, v] of Object.entries(l)) assert.ok(v, `${k} must have a limiter`);
  assert.equal(l.register, l.verify); assert.equal(l.resetRequest, l.resetConfirm);
  assert.equal(new Set([l.register, l.login, l.resetRequest, l.password]).size, 4, 'four separate buckets');
  assert.ok(!/\bauthLimit\b/.test(src), 'no shared limiter left');
});
test('every limiter still uses the configured allowance and the 15 minute window', () => {
  assert.ok(/mkAuthLimit = \(\) => rateLimit\(\{ windowMs: 15 \* 60_000, limit: config\.authRateMax,/.test(src));
});
