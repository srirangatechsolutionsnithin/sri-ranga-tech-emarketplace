// Runs the offline installer test-suite (bash) inside the existing node:test run. Skipped where bash is unavailable.
import test from 'node:test'; import assert from 'node:assert/strict'; import { spawnSync } from 'node:child_process';
const bash = spawnSync('bash', ['-c', 'exit 0']);
test('deploy/linux offline installer tests pass', { skip: bash.error ? 'bash not available' : false }, () => {
  const r = spawnSync('bash', [new URL('../deploy/linux/test/run-tests.sh', import.meta.url).pathname], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /installer tests: \d+ passed, 0 failed/);
});
