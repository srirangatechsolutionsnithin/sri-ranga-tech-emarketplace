// The account and staff consoles share one application-surface layer (design/ui-app.css) and place late-added tabs in their groups.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('shared layer is in sync and present in both consoles', () => {
  execFileSync('node', ['scripts/sync-ui-base.js', '--check'], { cwd: new URL('../', import.meta.url) });
  for (const f of ['account/account.css', 'admin/admin.css']) { const c = read(f); assert.ok(c.includes('/*@APP:START*/') && c.includes('.callout{') && c.includes('.pill::before')); }
});
test('every tab sits in a nav group (no orphan buttons)', () => {
  const a = read('admin/shell.js'), c = read('account/shell.js');
  for (const k of ['organisations', 'solution', 'framework']) assert.match(a, new RegExp(`'${k}'`));
  assert.match(c, /'requirements'/); assert.match(c, /findIndex\(g => g\[1\]\.includes\(b\.dataset\.tab\)\)/);
});
test('solution and requirements screens use the shared components, not ad-hoc markup', () => {
  for (const f of ['admin/solution.js', 'account/requirements.js']) { const s = read(f); assert.ok(!/panel tw mt-16/.test(s), f + ' still uses the old table panel'); assert.ok(!/onclick=|<script/.test(s), f + ' must be CSP-safe'); }
});
