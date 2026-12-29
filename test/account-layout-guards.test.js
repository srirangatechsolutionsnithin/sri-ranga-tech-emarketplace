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

test('mobile account header: quote fills spare space and retains its plus without changing navigation', () => {
  const css = r('account/account.css');
  const mobile = css.match(/\.side \.who>\.btn\.cta\{([^}]+)\}/)?.[1] || '';
  assert.match(mobile, /flex:1 1 0;/);
  assert.match(mobile, /min-width:0;margin:0;/);
  assert.match(css, /\.side \.who>\.btn\.cta::before\{content:'\+';flex:none;margin:0\}/);
  assert.doesNotMatch(css, /\.side \.who \.btn\.cta::before\{[^}]*content:none/);
  assert.match(css, /\.side \.who>\.btn\.who-help,\.side \.who>\.btn\.who-bell\{width:var\(--hb\)\}/);
  assert.match(css, /\.who>\.theme-toggle,\.who>\.btn\.who-bell,\.who>\.btn\.who-help\{width:var\(--hb\)\}/);
  assert.match(r('account/index.html'), /<button type="button" class="btn s cta" data-goto="new">Request a quote<\/button>/);
});
