import test from 'node:test'; import assert from 'node:assert/strict';
import { createHttpClient } from '../src/integrations/http.js';
import { ProviderError } from '../src/integrations/status.js';
const res = (status, body = '{}', headers = {}) => ({ status, headers: new Map(Object.entries(headers)), text: async () => body });
const mk = (seq, o = {}) => { const calls = []; let i = 0; const fetchImpl = async (url, opts) => { calls.push({ url, opts }); const r = seq[Math.min(i++, seq.length - 1)]; if (r instanceof Error) throw r; return typeof r === 'function' ? r(opts) : r; };
  let t = 0; return { calls, c: createHttpClient({ name: 't', allowedHosts: ['api.example.test'], fetchImpl, sleep: async () => {}, random: () => 0.5, now: () => (t += 1), ...o }) }; };
const U = 'https://api.example.test/x';
test('refuses http, unknown hosts, credentials in URL and bad URLs before any network call', async () => {
  const { c, calls } = mk([res(200)]);
  for (const [u, code] of [['http://api.example.test/x', 'insecure_url'], ['https://evil.test/x', 'host_not_allowed'], ['https://u:p@api.example.test/x', 'credentials_in_url'], ['nonsense', 'invalid_url'], ['https://api.example.test.evil.test/', 'host_not_allowed']])
    await assert.rejects(() => c.request({ url: u }), { code });
  assert.equal(calls.length, 0);
});
test('redirects are not followed', async () => { const { c } = mk([res(302, '', { location: 'https://evil.test' })]); await assert.rejects(() => c.request({ url: U }), { code: 'unexpected_redirect' }); });
test('retries 503/429/network errors with backoff for GET, then succeeds; reports attempts', async () => {
  const { c, calls } = mk([res(503), new Error('boom'), res(429), res(200, '{"ok":1}')], { retries: 3 }); const r = await c.request({ url: U }); assert.equal(r.status, 200); assert.equal(r.attempts, 4); assert.equal(calls.length, 4);
});
test('does not retry non-idempotent requests; 4xx is not retried', async () => {
  let m = mk([res(503), res(200)]); await assert.rejects(() => m.c.request({ method: 'POST', url: U, body: '{}' }), { code: 'provider_5xx' }); assert.equal(m.calls.length, 1);
  m = mk([res(400), res(200)]); assert.equal((await m.c.request({ url: U })).status, 400); assert.equal(m.calls.length, 1);
});
test('timeout aborts a hung call and is classified retryable', async () => {
  const hang = opts => new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const { c } = mk([hang], { timeoutMs: 20, retries: 0 }); await assert.rejects(() => c.request({ url: U }), e => e.code === 'timeout' && e.retryable === true);
});
test('response size cap', async () => { const { c } = mk([res(200, 'x'.repeat(50))], { maxBytes: 10 }); await assert.rejects(() => c.request({ url: U }), { code: 'response_too_large' }); });
test('circuit breaker opens after repeated failures, short-circuits, then half-opens after cooldown', async () => {
  let t = 1000; const { c, calls } = mk([res(503)], { retries: 0, breaker: { threshold: 3, cooldownMs: 5000 }, now: () => t });
  for (let i = 0; i < 3; i++) await assert.rejects(() => c.request({ url: U }), { code: 'provider_5xx' });
  assert.equal(c.circuit(), 'open'); await assert.rejects(() => c.request({ url: U }), { code: 'circuit_open' }); assert.equal(calls.length, 3, 'no call while open');
  t += 6000; assert.equal(c.circuit(), 'half-open'); await assert.rejects(() => c.request({ url: U }), { code: 'provider_5xx' }); assert.equal(calls.length, 4); assert.equal(c.circuit(), 'open');
});
test('a success resets the failure count', async () => {
  const { c } = mk([res(503), res(200), res(503), res(200)], { retries: 0, breaker: { threshold: 2, cooldownMs: 1e9 } });
  await assert.rejects(() => c.request({ url: U })); await c.request({ url: U }); await assert.rejects(() => c.request({ url: U })); await c.request({ url: U }); assert.equal(c.circuit(), 'closed');
});
