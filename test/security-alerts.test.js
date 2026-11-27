import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAlerter, RULES } from '../src/securityAlerts.js';

const mk = (over = {}) => { const sent = []; let t = 0; const a = createAlerter({ send: async (s, b) => sent.push([s, b]), now: () => t, ...over }); return { a, sent, at: v => { t = v; } }; };

test('alert fires only when the threshold is reached inside the window', async () => {
  const { a, sent, at } = mk();
  at(0); await a('webhook_bad_signature'); at(1000); await a('webhook_bad_signature');
  assert.equal(sent.length, 0);
  at(2000); assert.equal(await a('webhook_bad_signature'), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0][0], /webhook/);
});

test('events outside the window do not count', async () => {
  const { a, sent, at } = mk();
  at(0); await a('webhook_bad_signature'); at(1); await a('webhook_bad_signature');
  at(RULES.webhook_bad_signature.windowMs + 10); await a('webhook_bad_signature');
  assert.equal(sent.length, 0);
});

test('cooldown stops an alert flood, and fires again afterwards', async () => {
  const { a, sent, at } = mk({ cooldownMs: 100_000 });
  for (let i = 0; i < 10; i++) { at(i); await a('webhook_bad_signature'); }
  assert.equal(sent.length, 1);
  at(100_050); await a('webhook_bad_signature');
  assert.equal(sent.length, 2);
});

test('unknown kinds are ignored and a failing sender never throws', async () => {
  const { a } = mk();
  assert.equal(await a('nope'), false);
  const bad = createAlerter({ send: async () => { throw new Error('smtp down'); }, now: () => 0, rules: { x: { limit: 1, windowMs: 1000, subject: 's' } } });
  await assert.doesNotReject(() => bad('x'));
});

test('app.js wires the alerter into webhook, access-denied and refund paths', () => {
  const s = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.equal((s.match(/alertOp\('webhook_bad_signature'/g) || []).length, 2);
  assert.match(s, /alertOp\('access_denied'\)/);
  assert.match(s, /alertOp\('refund_issued'/);
});
