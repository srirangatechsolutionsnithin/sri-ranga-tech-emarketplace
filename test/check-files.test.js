// scripts/check-files.js must pass in a source checkout, and inside the runtime-only production image it must check just the runtime files and refuse `npm test` with an explanation.
import test from 'node:test'; import assert from 'node:assert/strict'; import { spawnSync } from 'node:child_process'; import { cpSync, mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path';
const root = path.join(import.meta.dirname, '..'), run = (cwd, env = {}) => spawnSync(process.execPath, ['scripts/check-files.js'], { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
test('source checkout passes the full check', () => { const r = run(root); assert.equal(r.status, 0, r.stderr); assert.doesNotMatch(r.stdout, /runtime image/); });
test('runtime image: checks runtime files only, and pretest refuses with guidance', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'rt-')); try {
    for (const x of ['src', 'scripts', 'migrations', 'db', 'assets', 'admin', 'account', 'legal', 'package.json', 'sri-ranga-emarket.html']) cpSync(path.join(root, x), path.join(d, x), { recursive: true });
    const ok = run(d, { npm_lifecycle_event: 'check' }); assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /runtime image/);
    const pre = run(d, { npm_lifecycle_event: 'pretest' }); assert.equal(pre.status, 1); assert.match(pre.stderr, /cannot run inside the production container/); assert.match(pre.stderr, /README\.md/);
    rmSync(path.join(d, 'src/app.js')); const bad = run(d); assert.equal(bad.status, 1); assert.match(bad.stderr, /src\/app\.js/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
