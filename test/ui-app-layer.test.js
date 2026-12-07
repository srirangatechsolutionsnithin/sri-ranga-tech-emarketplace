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

// Regression guards for the phone layout bugs (stacked tables clipped, ragged top bar, off-centre logo pencil).
test('stacked tables never keep the 36rem table minimum and never scroll sideways', () => {
  for (const f of ['account/account.css', 'admin/admin.css']) {
    const c = read(f);
    assert.match(c, /\.tw>table\[data-stack\]\[data-stack\]\{min-width:0;width:100%\}/, `${f}: stacked table must override the 36rem minimum`);
    assert.match(c, /\.tw:has\(table\[data-stack\]\)\{overflow-x:hidden\}/, `${f}: stacked cards must not scroll sideways`);
    assert.match(c, /grid-template-columns:repeat\(auto-fill,minmax\(min\(10rem,100%\),1fr\)\)/, `${f}: card columns must be able to shrink`);
    assert.match(c, /@media\(max-width:700px\)\{[^]*?grid-template-columns:minmax\(5\.5rem,36%\) minmax\(0,1fr\)/, `${f}: phone cards are label/value rows`);
  }
});
test('status pills and cell buttons share one height; phone top bar is a grid', () => {
  for (const f of ['account/account.css', 'admin/admin.css']) {
    const c = read(f);
    assert.match(c, /\.hit \.pill\{box-sizing:border-box;[^}]*min-height:2\.25rem;min-width:6\.5rem/);
    assert.match(c, /@media\(max-width:40rem\)\{[^]*?\.who\{display:grid;grid-template-columns:minmax\(0,1fr\) auto auto minmax\(0,1fr\)/, `${f}: phone top bar grid`);
  }
});
test('the logo pencil is a centred grid badge that beats the generic span rule', () => {
  const c = read('account/account.css');
  assert.match(c, /\.pro-hd span\.pro-pen\{[^}]*display:grid;place-items:center[^}]*margin:0/);
  assert.match(c, /\.pro-hd span\.pro-pen svg\{display:block;/);
});
test('spacing safety net: a control group or block never touches the block above it (account and admin consoles)', () => {
  for (const f of ['account/account.css', 'admin/admin.css']) {
    const c = read(f);
    assert.match(c, /spacing safety net/, f);
    assert.match(c, /\.row,\.form,\.grid,\.tw,\.callout,\.panel,\.glass,table,pre,ul,ol,dl,p,details,fieldset,blockquote,hr,h3,h4,\.btn,button\)\+:is\([^)]*\):not\(\[class\*="mt-"\]\)\{margin-top:var\(--sp-4\)\}/, `${f}: row/paragraph/callout spacing`);
    assert.match(c, /\+p:not\(\[class\*="mt-"\]\)/, `${f}: row followed by a paragraph`);
    assert.match(c, /:is\(p,li,td,dd,label\)>:is\(\.btn,button,\.pill,select/, `${f}: inline controls`);
    assert.match(c, /:is\(h2,h3\)>:is\(\.pill,\.chip\)/, `${f}: heading badges`);
  }
});
