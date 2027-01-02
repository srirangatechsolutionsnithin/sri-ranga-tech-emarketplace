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

test('comparison uses two visible product columns and full-width attribute bands at every viewport; mobile drawer has no desktop underline',()=>{
 const css=read('assets/store/shortlist.css'),js=read('assets/store/shortlist.js');
 assert.match(css,/header\.site \.mnav\.open::after\{display:none;animation:none\}/);
 assert.match(css,/header\.site \.mnav:has\(\.mega:not\(\[hidden\]\)\)::after\{display:none;animation:none\}/);
 assert.match(css,/\.compare-scroll\{padding:0;min-width:0;isolation:isolate;position:relative;overflow:auto/);
 assert.match(css,/\.compare-table\{--compare-count:2;display:block;width:calc\(var\(--compare-count\) \* 50%\)/);
 assert.match(css,/\.compare-table \.compare-overview>th:first-child\{display:none\}/);
 assert.match(css,/\.compare-table thead th\{position:static;width:auto;min-width:0/);
 assert.match(js,/<tr class="compare-group" role="row"><th scope="row" role="rowheader">/);
 assert.match(css,/\.compare-table tr\{display:grid;grid-template-columns:repeat\(var\(--compare-count\),minmax\(0,1fr\)\)/);
 assert.match(css,/\.compare-table \.compare-mobile-heading\{position:sticky;top:0/);
 assert.match(css,/\.compare-table tbody th\[scope=row\]\{position:static;grid-column:1\/-1/);
 assert.match(css,/\.compare-product-actions \.btn\{min-height:var\(--ui-control-sm\);[^}]*white-space:nowrap/);
 assert.match(css,/\.compare-table tbody th\[scope=row\]\{text-align:center\}/);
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
 assert.match(css,/#view \.pro>\.pro-card\{position:static;align-self:start;grid-row:auto;display:block;min-width:0\}/);
 assert.match(css,/#view \.pro>#secpanel\{grid-column:1\/-1;min-width:0;container-type:inline-size\}/);
 assert.match(css,/#secpanel \.security-section:first-child\{grid-column:1\/-1\}/);
 assert.match(css,/#secpanel #pwf\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
 assert.doesNotMatch(css,/#secpanel \.security-grid\{grid-template-columns:repeat\(3,/);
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

test('mobile account welcome content reserves a safe-area-aware gap below the motion and theme controls',()=>{
 const css=read('account/account.css');
 assert.match(css,/@media\(max-width:63\.99rem\)\{\s*#auth \.auth-intro\{padding-top:calc\(max\(var\(--sp-5\),env\(safe-area-inset-top,0px\)\) \+ max\(2\.125rem,var\(--ui-control\)\) \+ var\(--sp-6\)\)\}/);
});

test('home benefits retain compact spacing; customer sign-in uses the actual storefront network art and admin stays static',()=>{
 const store=read('assets/store/store.css'),app=read('design/ui-app.css'),account=read('account/index.html'),admin=read('admin/index.html'),home=read('sri-ranga-emarket.html'),motion=read('account/signin-motion.js');
 assert.match(store,/#v-home \.why-grid\{gap:clamp\(\.55rem,1vw,\.8rem\)\}/);
 assert.match(app,/:is\(#auth,#login\)\.wrapc\{[^}]*radial-gradient/);
 assert.match(app,/:root\[data-theme=dark\] :is\(#auth,#login\)\.wrapc\{[^}]*--auth-plate-a:/);
 assert.match(app,/:is\(#auth,#login\)\.wrapc::before\{[^}]*pointer-events:none;[^}]*radial-gradient/);
 assert.doesNotMatch(app,/:is\(#auth,#login\)\.wrapc::after\{/);
 assert.doesNotMatch(app,/--auth-(?:green|card-green|plate-c):/);
 assert.match(app,/:is\(#auth,#login\) \.login\{[^}]*var\(--auth-rim\) border-box/);
 assert.doesNotMatch(app,/auth-atom|auth-orbit|sr-auth-electron/);
 const original=home.match(/<svg class="topo"[^>]*>[\s\S]*?<\/svg>/)?.[0];
 const reused=account.match(/<svg class="topo auth-motion-paused"[^>]*>[\s\S]*?<\/svg>/)?.[0];
 assert.ok(original&&reused);
 assert.equal(reused.replace('class="topo auth-motion-paused"','class="topo"')
  .replace('aria-hidden="true" focusable="false"','role="img" aria-label="Sri Ranga network illustration"')
  .replaceAll('auth-net-gl','gl').replaceAll('auth-net-lc','lc').replace('href="logo.png"','id="hlimg"')
,original,'Network geometry, labels and animation timings must match the storefront');
 const from=store.indexOf('.topo{display:block;'),to=store.indexOf('.telemetry{',from);
 const expected=store.slice(from,to).replaceAll('.topo','#auth .auth-network .topo').replace('.topo .links path{animation:srflow','.topo:not(.auth-motion-paused) .links path{animation:srflow');
 assert.ok(app.includes(expected),'Use storefront styling and animation rules with customer-only scope');
 assert.match(account,/<label class="auth-motion" hidden><input type="checkbox"><span>Pause motion<\/span><\/label>/);
 assert.match(account,/<script defer src="signin-motion\.js"><\/script>/);
 assert.doesNotMatch(admin,/auth-motion|auth-network|<animateMotion|signin-motion\.js|auth-atom/);
 assert.match(motion,/svg\.pauseAnimations\(\)/);
 assert.match(motion,/svg\.unpauseAnimations\(\)/);
 assert.match(motion,/auth\.hidden \|\| document\.hidden \|\| reduced\.matches \|\| forced\.matches \|\| toggle\.checked/);
 assert.match(app,/@media\(max-width:63\.99rem\)\{\s*#auth\.auth2\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
 assert.match(app,/#auth \.auth-network\{\s*grid-row:3/);
 assert.match(app,/:is\(#auth,#login\) \.login input:-webkit-autofill\{[^}]*-webkit-text-fill-color:var\(--ink\)/);
 for(const html of [account,admin]) assert.match(html,/<img src="logo.png" alt="Sri Ranga Tech Solutions" width="56" height="56">/);
 for(const id of ['f-login','f-register','f-forgot','f-reset','amsg']) assert.ok(account.includes('id="'+id+'"'));
 for(const id of ['lf','lmsg']) assert.ok(admin.includes('id="'+id+'"'));
 assert.match(admin,/name="totp"[^>]*autocomplete="one-time-code"[^>]*disabled/);
});

test('account login network art scales with available width and viewport height without letterboxing',()=>{
 const css=read('account/account.css');
 assert.match(css,/#auth \.auth-art\{padding:clamp\(1\.5rem,3vw,2\.75rem\);padding-block:clamp\(1rem,3dvh,2\.75rem\)\}/);
 assert.match(css,/#auth \.auth-network \.topo\{width:min\(100%,35rem,58dvh\);height:auto;max-height:none\}/);
 assert.match(css,/@media\(max-width:63\.99rem\)\{\s*#auth \.auth-intro\{[^}]*\}[\s\S]*?#auth \.auth-network \.topo\{width:min\(100%,24rem\);height:auto\}/);
 assert.doesNotMatch(css,/#auth \.auth-network \.topo\{[^}]*max-height:28dvh/);
});
