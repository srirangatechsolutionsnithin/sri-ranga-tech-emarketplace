import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepUpEnabled, makeStepUpGuard, REAUTH_WINDOW_MINUTES } from '../src/stepUp.js';

test('step-up is on in production, off elsewhere, and can be forced either way', () => {
  assert.equal(stepUpEnabled(undefined, 'production'), true);
  assert.equal(stepUpEnabled(undefined, 'development'), false);
  assert.equal(stepUpEnabled(undefined, undefined), false);
  assert.equal(stepUpEnabled('1', 'development'), true);
  assert.equal(stepUpEnabled('0', 'production'), false);
  assert.equal(stepUpEnabled('yes', 'production'), true); // unknown values fall back to the default
  assert.ok(REAUTH_WINDOW_MINUTES >= 1 && REAUTH_WINDOW_MINUTES <= 15);
});

const run = async (opts) => {
  let nexted = null, failed = null;
  await makeStepUpGuard({ fail: (_r, code, err) => { failed = [code, err]; }, ...opts })({}, {}, e => { nexted = e === undefined ? true : e; });
  return { nexted, failed };
};

test('guard passes when disabled and when the session re-authenticated recently', async () => {
  assert.deepEqual(await run({ enabled: false, isFresh: async () => assert.fail('must not be consulted') }), { nexted: true, failed: null });
  assert.deepEqual(await run({ enabled: true, isFresh: async () => true }), { nexted: true, failed: null });
});

test('guard refuses with reauth_required when the session has not re-authenticated', async () => {
  assert.deepEqual(await run({ enabled: true, isFresh: async () => false }), { nexted: null, failed: [403, 'reauth_required'] });
});

test('guard fails closed: a failing check never lets the request through', async () => {
  const boom = new Error('db down');
  const r = await run({ enabled: true, isFresh: async () => { throw boom; } });
  assert.equal(r.nexted, boom); assert.equal(r.failed, null);
});
