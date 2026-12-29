import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');

test('compact shared density keeps normal text scaling, touch hit targets and synchronized console styles',()=>{
 const base=read('design/ui-base.css'),app=read('design/ui-app.css');
 assert.match(base,/--ui-control:2\.125rem;--ui-control-sm:2rem;--ui-icon:1rem;--ui-field:2\.25rem/);
 assert.match(base,/@media \(hover:none\),\(pointer:coarse\),\(max-width:40rem\)\{\s*html\{font-size:100%\}\s*:root\{--ui-control:2\.75rem;--ui-control-sm:2\.75rem;--ui-field:2\.75rem/);
 assert.match(base,/html\{font-size:100%\}/);
 assert.match(base,/\.btn\{[^}]*min-height:var\(--ui-control\)/);
 for(const file of ['account/account.css','admin/admin.css']){
  const css=read(file),block=css.split('/*@APP:START*/\n')[1].split('\n/*@APP:END*/')[0];
  assert.equal(block,app.trimEnd(),file);
 }
 assert.match(app,/#view \.pill,dialog \.pill\{min-width:0;min-height:0/);
 assert.match(app,/#view \.tw td \.btn,dialog \.tw td \.btn,#view \.hit \.btn\{min-width:0;min-height:var\(--ui-control-sm\)/);
});
test('planner palette uses uniform tiles, not global fixed toolbar button widths',()=>{
 const css=read('assets/store/solution-workspace.css'),ux=read('assets/store/solution-ux.js');
 assert.match(ux,/extra\.dataset\.columns=String\(Math\.min\(4,Math\.max\(1,visible\.length\)\)\)/);
 assert.match(css,/\.sp-ux-more-grid\{display:grid;grid-template-columns:repeat\(var\(--sp-more-cols\),minmax\(0,1fr\)\);grid-auto-rows:1fr;gap:\.2rem/);
 assert.match(css,/\.sp-toolbar \.sp-ux-more-grid \.sp-icon-tool\{width:100%;min-width:0;height:auto;min-height:var\(--ui-control\)/);
 assert.match(css,/#v-solutions\{--sp-control-h:var\(--ui-control\);--sp-icon-size:var\(--ui-icon\)/);
});
