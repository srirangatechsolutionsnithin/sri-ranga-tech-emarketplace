import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordProblem, isCommonPassword } from '../src/security.js';
import { sessionStatements } from '../src/dbSession.js';

test('common passwords are refused whatever digits or symbols follow them', () => {
  for (const pw of ['Password2024!!!!', 'password12345678', 'WELCOME-123456', 'Qwertyuiop123!', 'SriRangaTech@2026', 'Emarket-2026!!!']) {
    assert.ok(passwordProblem(pw), `${pw} should be refused`);
  }
  assert.equal(isCommonPassword('Admin123456789'), true);
});

test('long unrelated phrases and the passwords used elsewhere in the test suite stay valid', () => {
  for (const pw of ['Correct-Horse-Battery-9', 'Another-Strong-Pass-77', 'Brand-New-Passw0rd!', 'Another-New-Passw0rd!', 'purple-kettle-orbit-41']) {
    assert.equal(passwordProblem(pw), null, pw);
  }
});

test('existing length, repeat and email-name rules still apply', () => {
  assert.ok(passwordProblem('short'));
  assert.ok(passwordProblem('aaaaaaaaaaaaaa'));
  assert.ok(passwordProblem('zebra-nithin-pass-1', 'nithin@example.com'));
});

test('database session limits are off by default and only accept sane integers', () => {
  assert.deepEqual(sessionStatements({}), []);
  assert.deepEqual(sessionStatements({ DB_STATEMENT_TIMEOUT_MS: '60000' }), ['SET statement_timeout = 60000']);
  assert.deepEqual(sessionStatements({ DB_STATEMENT_TIMEOUT_MS: '1000', DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: '5000' }).length, 2);
  for (const bad of ['0', '-5', '1.5', 'abc', '60000; DROP TABLE users', '99999999999']) {
    assert.deepEqual(sessionStatements({ DB_STATEMENT_TIMEOUT_MS: bad }), [], bad);
  }
});
