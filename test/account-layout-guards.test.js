import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const r = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('avatar upload does not use blob: URLs (blocked by CSP)', () => {
  for (const f of ['account/account.js', 'admin/admin.js']) assert.ok(!/createObjectURL/.test(r(f)), f);
  assert.match(r('account/account.js'), /readAsDataURL/);
});
test('warranty claim cell uses the wrapped action row', () => {
  assert.match(r('account/service.js'), /cl-act/);
  assert.match(r('design/ui-app.css'), /\.cl-act/);
});
test('content above a full-bleed table gets a gap, in both console stylesheets', () => {
  for (const f of ['design/ui-app.css', 'account/account.css', 'admin/admin.css']) assert.match(r(f), /\.panel>\*:not\(\.tw\)\+\.tw\{margin-top/, f);
});
