import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');

test('compact shared density keeps normal text scaling, touch hit targets and synchronized console styles',()=>{
 const base=read('design/ui-base.css'),app=read('design/ui-app.css');
 assert.match(base,/--ui-control:1\.75rem;--ui-control-sm:max\(24px,1\.5rem\);--ui-icon:1rem;--ui-field:2rem;--ui-nav:max\(24px,1\.625rem\);--ui-arrow:max\(24px,1\.5rem\)/);
 assert.match(base,/@media \(hover:none\),\(pointer:coarse\),\(max-width:40rem\)\{\s*html\{font-size:100%\}\s*:root\{--ui-control:2\.125rem;--ui-control-sm:1\.875rem;--ui-field:2\.375rem;--ui-nav:1\.875rem;--ui-arrow:1\.75rem/);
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

test('scrolling comparison has an opaque pinned header/attribute column and aligned group labels; mobile drawer has no desktop underline',()=>{
 const css=read('assets/store/shortlist.css'),js=read('assets/store/shortlist.js');
 assert.match(css,/header\.site \.mnav\.open::after\{display:none;animation:none\}/);
 assert.match(css,/header\.site \.mnav:has\(\.mega:not\(\[hidden\]\)\)::after\{display:none;animation:none\}/);
 assert.match(css,/\.compare-scroll\{padding:0;min-width:0;isolation:isolate;position:relative;overflow:auto/);
 assert.match(css,/\.compare-table thead th\{position:sticky;top:0;z-index:3;background:var\(--glass-strong\)/);
 assert.match(css,/\.compare-table thead th:first-child\{width:var\(--compare-attribute\);left:0;z-index:4/);
 assert.match(css,/\.compare-table tbody th\[scope=row\]\{position:sticky;left:0;z-index:2;background:var\(--glass-solid\)/);
 assert.match(js,/<tr class="compare-group" role="row"><th scope="row" role="rowheader">/);
 assert.match(css,/\.compare-table tr\{display:grid;grid-template-columns:repeat\(var\(--compare-count\),minmax\(0,1fr\)\)/);
 assert.match(css,/\.compare-table \.compare-mobile-heading\{position:sticky;top:0/);
 assert.match(css,/\.compare-table tbody th\[scope=row\]\{position:static;grid-column:1\/-1/);
 assert.match(css,/\.compare-product-actions \.btn\{min-height:var\(--ui-control-sm\);[^}]*white-space:nowrap/);
 assert.match(css,/\.compare-table tbody th\[scope=row\],\.compare-table \.compare-overview>th:first-child\{text-align:center\}/);
 assert.match(css,/\.compare-table tbody th \.compare-label\{[^}]*width:min\(100%,calc\(100cqw - \.9rem\)\);text-align:center/);
 assert.match(css,/\.compare-table tbody td\.compare-value-short\{text-align:center\}/);
 assert.match(css,/\.compare-table tbody td\.compare-value-long\{text-align:left\}/);
 assert.match(css,/\.compare-product \.pc-img\{width:min\(100%,8rem\);height:auto;max-height:none;aspect-ratio:1\/1/);
 assert.match(css,/\.compare-product-actions\{grid-template-columns:minmax\(0,1fr\) var\(--ui-control-sm\)/);
 assert.match(css,/\.compare-product-actions\{[^}]*width:100%;[^}]*border-top:1px solid var\(--line-strong\);padding-top:\.2rem/);
 assert.match(css,/\.compare-product-actions\{display:grid;grid-template-columns:minmax\(0,1\.3fr\) minmax\(0,1fr\);width:100%/);
 assert.match(css,/\.compare-footer \.actions \.btn\{flex:none;width:auto/);
});
test('notification bands are full bleed and wide quote panels stay equal with independent scrolling lists',()=>{
 const css=read('account/account.css');
 assert.match(css,/#view \.panel\.nt\{padding:0;overflow:hidden;scrollbar-gutter:auto\}/);
 assert.match(css,/#view \.nt-h\{[^}]*background:transparent/);
 assert.match(css,/#view \.nt-f\{[^}]*background:transparent/);
 assert.match(css,/#view \.qwork\{align-items:stretch;min-width:0\}/);
 assert.match(css,/#view \.qwork>\.panel\{height:auto;min-height:0;min-width:0;overflow:visible\}/);
 assert.match(css,/@media\(min-width:960px\)\{\s*#view \.qwork>\.panel\{display:flex;flex-direction:column;height:clamp\(32rem,calc\(100dvh - 10rem\),38rem\);overflow:auto\}/);
 assert.match(css,/#view \.qwork #sel\{[^}]*overflow:auto;overscroll-behavior:contain/);
 assert.match(css,/#view \.qwork>\.qfind #hits\{flex:1 1 auto;min-height:5rem;max-height:none\}/);
 assert.match(css,/#view \.qwork>\.qlist #sel\{flex:1 1 auto;min-height:5rem;max-height:none;border-bottom:1px solid var\(--line\)/);
 assert.match(css,/#view \.pro>\.pro-card\{position:static;align-self:stretch;grid-row:1\/span 2;display:flex;flex-direction:column\}/);
});

test('store and planner navigation use compact shared control sizes, including the rail arrows',()=>{
 const store=read('assets/store/store.css'),rails=read('assets/store/scroll-rails.css'),app=read('design/ui-app.css');
 assert.match(store,/#mainnav>a,\.mt\{[^}]*min-height:var\(--ui-nav\);padding:\.1rem \.45rem/);
 assert.match(rails,/\.sr-tab-rail>\.sr-rail-arrow\{width:var\(--ui-arrow\);height:var\(--ui-arrow\)/);
 assert.match(rails,/\.sr-tab-rail>\.sr-rail-track>button\{min-height:var\(--ui-nav\);padding:\.1rem \.35rem/);
 assert.match(app,/#view \.subtabs \[role=tab\],dialog \.subtabs \[role=tab\]\{min-height:var\(--ui-nav\);padding:\.1rem \.4rem/);
});


test('homepage heading bands have a scoped gold divider and reserved space before the cards',()=>{
  const css=read('assets/store/store.css'),html=read('sri-ranga-emarket.html');
  for(const id of ['h-dom','h-flow','h-feat','h-size','h-br','h-why']) assert.ok(html.includes('aria-labelledby="'+id+'"'),id);
  assert.match(css,/#v-home :is\(\.sec>\.sec-hd,\.why-lead\)\{position:relative;padding-bottom:clamp\(\.65rem,1vw,\.9rem\);margin-bottom:clamp\(\.65rem,1vw,\.9rem\)\}/);
  assert.match(css,/#v-home :is\(\.sec>\.sec-hd,\.why-lead\)::after\{[^}]*bottom:0;height:2px;background:linear-gradient\(90deg,var\(--accent-ink\),var\(--lum-edge-hi\)\);pointer-events:none\}/);
  assert.match(css,/#v-home \.why\{grid-template-columns:minmax\(0,1fr\);gap:0\}/);
});

test('home benefits retain compact spacing and sign-in uses warm glass with accessible atomic motion',()=>{
 const store=read('assets/store/store.css'),app=read('design/ui-app.css'),account=read('account/index.html'),admin=read('admin/index.html');
 assert.match(store,/#v-home \.why-grid\{gap:clamp\(\.55rem,1vw,\.8rem\)\}/);
 assert.match(app,/:is\(#auth,#login\)\.wrapc\{[^}]*radial-gradient/);
 assert.match(app,/:root\[data-theme=dark\] :is\(#auth,#login\)\.wrapc\{[^}]*--auth-plate-a:/);
 assert.match(app,/:is\(#auth,#login\)\.wrapc::before\{[^}]*pointer-events:none;[^}]*radial-gradient/);
 assert.doesNotMatch(app,/:is\(#auth,#login\)\.wrapc::after\{/);
 assert.doesNotMatch(app,/--auth-(?:green|card-green|plate-c):/);
 assert.match(app,/:is\(#auth,#login\) \.login\{[^}]*var\(--auth-rim\) border-box/);
 assert.match(app,/#auth \.auth-art\{[^}]*linear-gradient\(145deg,#342415/);
 assert.match(account,/<div class="auth-atom auth-atom--hero" aria-hidden="true"><div class="auth-atomic-orbits" aria-hidden="true">/);
 assert.doesNotMatch(account,/<svg class="art-topo"/);
 assert.match(app,/\.auth-orbit-plane\{[^}]*rotateZ\(var\(--atom-angle\)\) rotateX\(var\(--atom-incline\)\)/);
 assert.match(app,/@media\(prefers-reduced-motion:no-preference\)\{\s*:is\(#auth,#login\) \.auth-atomic-orbits\{animation:sr-auth-atom-precess/);
 assert.match(app,/:is\(#auth,#login\):has\(>\.auth-motion input:checked\) :is\(\.auth-atomic-orbits,\.auth-orbit-track\)\{animation-play-state:paused\}/);
 assert.match(app,/@media\(prefers-reduced-motion:reduce\)\{\s*:is\(#auth,#login\)>\.auth-motion\{display:none\}\s*:is\(#auth,#login\) :is\(\.auth-atomic-orbits,\.auth-orbit-track\)\{animation:none\}/);
 for(const html of [account,admin]){
  assert.match(html,/<label class="auth-motion"><input type="checkbox"><span>Pause motion<\/span><\/label>/);
  assert.match(html,/<div class="auth-atom auth-atom--mark"><div class="auth-atomic-orbits" aria-hidden="true">/);
  assert.match(html,/<img src="logo.png" alt="Sri Ranga Tech Solutions" width="84" height="84">/);
 }
 assert.match(app,/@media\(max-width:63\.99rem\)\{\s*#auth\.auth2\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
 assert.match(app,/:is\(#auth,#login\) \.login input:-webkit-autofill\{[^}]*-webkit-text-fill-color:var\(--ink\)/);
 for(const id of ['f-login','f-register','f-forgot','f-reset','amsg']) assert.ok(account.includes('id="'+id+'"'));
 for(const id of ['lf','lmsg']) assert.ok(admin.includes('id="'+id+'"'));
 assert.match(admin,/name="totp"[^>]*required[^>]*autocomplete="one-time-code"/);
});
