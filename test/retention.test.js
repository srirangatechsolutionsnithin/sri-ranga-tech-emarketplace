import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDays, REDACT_SQL } from '../src/retention.js';
test('retention window must be explicit and at least 30 days', () => {
  assert.equal(parseDays(['--apply']), null);
  assert.equal(parseDays(['--days']), null);
  for (const bad of ['29', '0', '-1', '1.5', 'abc', '99999']) assert.equal(parseDays(['--days', bad]), null, bad);
  assert.equal(parseDays(['--days', '180']), 180);
});
test('redaction keeps idempotency columns and is not repeatable', () => {
  assert.ok(!/DELETE/i.test(REDACT_SQL)); // rows stay, so a replayed event id is still recognised
  assert.ok(/NOT \(payload \? 'redacted'\)/.test(REDACT_SQL));
  assert.ok(/\$1::int/.test(REDACT_SQL)); // the window is a bound parameter, never concatenated
});
