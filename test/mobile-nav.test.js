// Mobile navigation pass: sub-tab buttons no longer open the stock dialog ("undefined" box), the profile menu holds Sign out
// (and Profile in the customer account), the portals share one phone menu with section headings, and the layout rules are in place.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { JSDOM } from 'jsdom';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'); const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const mq = on => q => ({ matches: on && /max-width:47\.99rem/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });

test('clicking a sub-tab no longer opens the stock dialog; the stock buttons still do', async () => {
  const dom = new JSDOM('<body><nav id="nav"></nav><main id="view"><div class="subtabs"><button role="tab" data-st="check">Validation</button></div><button data-st="receipt" data-sku="X1">Receive</button></main><dialog id="dlg"></dialog></body>', { runScripts: 'outside-only' });
  const w = dom.window; let opened = 0;
  w.$ = s => w.document.querySelector(s); w.esc = String; w.when = String; w.toast = () => {}; w.go = () => {}; w.TABS = {}; w.ROLE_TABS = {}; w.VIEWS = {}; w.me = { role: 'super_admin' };
  w.api = async () => ({ items: [] }); w.openDlg = () => { opened++; };
  w.eval(read('admin/stock.js'));
  click(w, w.document.querySelector('[role=tab]')); await wait();
  assert.equal(opened, 0, 'a sub-tab click must not open the stock dialog'); assert.equal(w.document.getElementById('dlg').innerHTML, '');
  click(w, w.document.querySelector('[data-sku]')); await wait();
  assert.equal(opened, 1, 'the real stock button still opens it'); assert.match(w.document.getElementById('dlg').innerHTML, /Receive stock/);
});

const shell = (f, body, phone) => { const dom = new JSDOM(`<body data-portal="x"><div id="app"><aside class="side"><div class="brand"></div><p class="ptag">x</p><div class="subnav" data-subnav><nav id="nav"><button data-tab="home">Home</button><button data-tab="profile">Profile</button></nav></div></aside><div class="work"><header class="top"><nav class="crumbs-t"><span id="crumb">Home</span></nav><div class="who">${body}</div></header><main id="view"></main></div></div></body>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window; w.matchMedia = mq(phone); w.requestAnimationFrame = f => setTimeout(f, 0); w.eval(read(f)); return w; };

test('customer account: the profile button opens a menu with Profile and Sign out, right beneath it; same slide-over menu as the console', async () => {
  const w = shell('account/shell.js', '<button class="btn s cta" data-goto="new">Request a quote</button><a class="btn s o" href="/">Storefront</a><button type="button" class="idc" data-goto="profile"><span class="av" id="av">RT</span><span id="who">Rao</span></button><button class="theme-toggle"></button><button id="out" class="btn s o">Sign out</button>', true); await wait(80);
  const d = w.document, idc = d.querySelector('.idc'), menu = d.getElementById('um');
  assert.ok(idc.parentElement.classList.contains('um-wrap') && menu.parentElement === idc.parentElement, 'menu sits in the wrapper that hugs the button');
  assert.equal(idc.hasAttribute('data-goto'), false); assert.equal(menu.hidden, true);
  assert.deepEqual([...menu.querySelectorAll('button')].map(b => b.textContent.trim()), ['Profile', 'Sign out']); assert.equal(menu.querySelector('#out') !== null, true);
  click(w, idc); assert.equal(menu.hidden, false); assert.equal(idc.getAttribute('aria-expanded'), 'true');
  click(w, d.body); assert.equal(menu.hidden, true, 'a click elsewhere closes it');
  assert.ok(d.querySelector('.nav-toggle') && d.querySelector('.nav-scrim') && d.querySelector('.nav-search'), 'phone drawer is built');
  click(w, d.querySelector('.nav-toggle')); assert.ok(d.body.classList.contains('nav-open'));
});

test('admin console: only Sign out in the profile menu; on phones the buttons sit in the header and the bar below goes away', async () => {
  const body = '<a class="btn s o" href="/">Storefront</a><span class="idc"><span class="av" id="av">SS</span><span id="who">a</span></span><button class="theme-toggle"></button><button id="out" class="btn s o">Sign out</button>';
  const w = shell('admin/shell.js', body, true); await wait(80); const d = w.document, menu = d.getElementById('um');
  assert.deepEqual([...menu.querySelectorAll('button')].map(b => b.textContent.trim()), ['Sign out']);
  assert.equal(d.querySelector('.who').parentElement.matches('aside.side'), true, 'buttons moved into the header row');
  assert.ok(d.querySelector('header.top').classList.contains('moved'));
  const wide = shell('admin/shell.js', body, false); await wait(80);
  assert.equal(wide.document.querySelector('.who').parentElement.matches('header.top'), true, 'desktop keeps them in the top bar'); assert.equal(wide.document.querySelector('header.top').classList.contains('moved'), false);
});

test('admin header: a Needs-attention bell on every screen size; on phones a quick button to the main work queue (role aware) fills the row', async () => {
  const body = '<a class="btn s o" href="/">Storefront</a><span class="idc"><span class="av" id="av">SS</span><span id="who">a</span></span><button class="theme-toggle"></button><button id="out" class="btn s o">Sign out</button>';
  const w = shell('admin/shell.js', body, true); await wait(80); const d = w.document, kids = [...d.querySelector('.who').children];
  assert.deepEqual(kids.slice(0, 3).map(k => k.classList.contains('who-go') ? 'who-go' : k.classList.contains('who-bell') ? 'who-bell' : 'btn'), ['who-go', 'who-bell', 'btn'], 'quick button, bell, then the Storefront button');
  assert.equal(d.querySelector('.who-bell').getAttribute('aria-label'), 'Needs attention: nothing waiting'); assert.equal(d.querySelector('.who-n').hidden, true, 'no count badge when nothing waits');
  assert.equal(d.querySelector('.who-go').hidden, true, 'hidden while this role has no work queue');
  assert.equal(d.querySelector('.who-search, .nav-search .who-q'), null, 'the search bar is gone from the header row');
  const nav = d.getElementById('nav'); let hit = 0; nav.insertAdjacentHTML('beforeend', '<button data-tab="orders">Orders</button><button data-tab="rfqs">RFQs &amp; quotations</button>'); nav.querySelector('[data-tab=rfqs]').addEventListener('click', () => hit++); await wait(30);
  const go = d.querySelector('.who-go'); assert.equal(go.hidden, false); assert.equal(go.querySelector('span').textContent, 'RFQs'); assert.equal(go.getAttribute('aria-label'), 'Open RFQs');
  click(w, go); assert.equal(hit, 1, 'opens the RFQs tab');
  nav.querySelector('[data-tab=rfqs]').remove(); await wait(30); assert.equal(go.querySelector('span').textContent, 'Orders', 'a role without RFQs gets Orders');
  const css = read('admin/admin.css'); assert.match(css, /\.who \.who-go\{display:none\}/, 'quick button hidden on wider screens'); assert.match(css, /\.who \.btn\.who-bell\{display:inline-flex/, 'the bell shows on every size');
  assert.match(css, /\.side \.who \.who-go\{display:inline-flex;flex:1 1 0/, 'the quick button takes the free space on phones');
  assert.match(read('admin/shell.js'), /attnN = found\.reduce/, 'the bell count comes from the overview figures');
});

test('account header: a Notifications bell with the unread count next to a compact Request a quote button', async () => {
  assert.match(read('account/index.html'), /<button type="button" class="btn s cta" data-goto="new">Request a quote<\/button><button type="button" class="btn s o who-ic who-help" data-goto="support" aria-label="Support"[^>]*>[^]*?<\/button><button type="button" class="btn s o who-bell" data-goto="inbox" aria-label="Notifications"/, 'quote, Support, then the bell');
  const dom = new JSDOM('<body><div class="who"><button class="btn s o who-bell" data-goto="inbox" aria-label="Notifications"><span class="who-n" hidden></span></button></div><nav id="nav"><button data-tab="inbox">Notifications</button></nav><main id="view"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window; w.VIEWS = {}; w.TABS = {}; w.api = async () => ({ unread: 3, items: [] }); w.esc = String; w.$ = s => w.document.querySelector(s); w.toast = () => {}; w.go = () => {};
  w.eval(read('account/inbox.js')); await wait(80);
  const b = w.document.querySelector('.who-bell'); assert.equal(b.querySelector('.who-n').hidden, false); assert.equal(b.querySelector('.who-n').textContent, '3'); assert.equal(b.getAttribute('aria-label'), 'Notifications, 3 unread');
  const css = read('account/account.css'); assert.match(css, /\.side \.who>\.btn\.cta\{[^}]*flex:1 1 0;min-width:0;margin:0/, 'the quote button fills only the space left by the fixed-width controls'); assert.match(css, /\.who \.btn\.who-bell\{display:inline-flex/); assert.match(css, /\.who \.btn\.who-help\{display:inline-flex;flex:none;width:2\.375rem/, 'Support is an icon button of the same size');
  for (const f of ['account/account.css', 'admin/admin.css']) { const c = read(f);
    assert.match(c, /\.who\{--hb:2\.375rem;flex-wrap:nowrap\}/, f + ': one shared button height, never wrapping');
    assert.match(c, /\.who>\.btn,\.who>\.who-go,\.who>\.theme-toggle,\.who>\.um-wrap>\.idc\{box-sizing:border-box;height:var\(--hb\);min-height:var\(--hb\);max-height:var\(--hb\)/, f + ': every header control uses it');
    assert.match(c, /\.side \.who\{--hb:clamp\(1\.75rem,8\.9vw,2\.375rem\);flex-wrap:nowrap;/, f + ': phones scale the buttons down instead of wrapping');
    assert.doesNotMatch(c, /\.side \.who\{flex-wrap:wrap\}/, f + ': no wrapping rule'); }
  assert.match(css, /\.side \.who>\.btn\.cta\{height:var\(--hb\)/, 'the quote button follows the shared height too');
  const dom2 = new JSDOM(read('account/index.html')); const who = dom2.window.document.querySelector('.who'); assert.ok(who.querySelector('[data-goto=support]'), 'in the header'); assert.deepEqual([...who.querySelectorAll('[data-goto]')].map(x => x.dataset.goto), ['new', 'support', 'inbox', 'profile'].filter(x => who.querySelector(`[data-goto=${x}]`)));
});

test('phone layout rules: headings in the menu, vertical sub-tabs under the page heading, spaced bars and no reserved scrollbar strip', () => {
  for (const f of ['admin/admin.css', 'account/account.css']) {
    const css = read(f);
    for (const re of [/\.side \.subnav nav \.ng\{display:block/, /#view:has\(>\.subtabs\)>\.subtabs\{order:2\}/, /\.subtabs\{flex-direction:column/, /\.subtabs\{margin:var\(--sp-5\) 0 var\(--sp-5\)\}/, /dialog,\.panel\{scrollbar-gutter:auto\}/, /\.um\{position:absolute/, /\.um-wrap\{position:relative/, /\.who \.idc\{width:auto/])
      assert.match(css, re, f + ' ' + re);
    assert.doesNotMatch(css, /scrollbar-gutter:\s*stable/, f + ' must not reserve a hidden scrollbar');
  }
  assert.match(read('admin/admin.css'), /\.top\.moved\{display:none\}/); assert.match(read('account/account.css'), /\.who \.btn\.cta\{flex:1 1 100%;width:100%;min-height:2\.375rem/);
});

test('account requirements: Open shows the requirement in the same kind of pop-up as a quotation, and Close returns to the list', async () => {
  const dom = new JSDOM('<body><main id="view"></main><dialog id="dlg"></dialog></body>', { runScripts: 'outside-only' }); const w = dom.window; const d = w.document;
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { if (this.hasAttribute('open')) { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); } };
  const R = { id: 'r1', number: 'REQ-1', title: 'Slow internet', status: 'submitted', description: 'The internet is slow', site_count: 1, user_count: 10, updated_at: '2026-12-01T10:00:00Z' };
  w.$ = s => d.querySelector(s); w.esc = x => String(x ?? ''); w.when = x => x; w.pill = x => `<i>${x}</i>`; w.toast = () => {}; w.TABS = { profile: 'Profile' }; w.VIEWS = {}; w.tab = 'requirements'; w.csrf = 'x';
  w.openDlg = x => { if (!x.open) x.showModal(); };
  w.api = async (m, p) => p === '/solution/requirements' ? { requirements: [R] } : { requirement: R, clarifications: [], specifications: [], survey: null, proposal: null, files: [] };
  w.eval(read('account/requirements.js')); await w.VIEWS.requirements(); await wait(5);
  assert.ok(d.querySelector('[data-rq=open]'), 'list shows an Open button');
  click(w, d.querySelector('[data-rq=open]')); await wait(60);
  const dlg = d.getElementById('dlg'); assert.ok(dlg.hasAttribute('open'), 'the requirement opens in the pop-up'); assert.ok(dlg.querySelector('.as-view .dl-sec'), 'stacked cards'); assert.ok(dlg.querySelector('.as-told'), 'details as tiles');
  assert.match(dlg.textContent, /REQ-1 · Slow internet/); assert.equal(d.querySelector('#view').textContent.includes('REQ-1 · Slow internet'), false, 'not a separate page any more');
  click(w, dlg.querySelector('[data-rq=close]')); await wait(60); assert.equal(dlg.hasAttribute('open'), false); assert.ok(d.querySelector('[data-rq=open]'), 'back on the list');
  click(w, d.querySelector('[data-rq=open]')); await wait(60); dlg.close(); await wait(60); assert.ok(d.querySelector('[data-rq=open]'), 'Escape/close also leaves the list in place');
});

test('storefront quote steps are left aligned; the portal badge moves into the phone menu; layout rules exist', () => {
  assert.match(read('assets/store/store.css'), /#v-quote\.wz \.qwork\{[^}]*max-width:72rem;margin-inline:0\}/);
  for (const f of ['admin/shell.js', 'account/shell.js']) { const s = read(f); assert.match(s, /sb\.prepend\(ptag\)/); assert.match(s, /br\.after\(ptag\)/); }
  for (const f of ['admin/admin.css', 'account/account.css']) { const css = read(f);
    for (const re of [/\.side \.subnav>\.ptag\{order:-3/, /\.side \.nav-toggle\{order:1;margin-left:auto\}/, /\.as-view \.as-told\{display:grid/, /td\.act>\.btn[^{]*\{flex:1 1 100%;width:100%/, /\.side \.who a\.btn\{display:inline-flex;align-items:center;justify-content:center;gap:0/]) assert.match(css, re, f + ' ' + re); }
  assert.match(read('admin/admin.css'), /\.fw-state\{display:grid/);
  const a = read('admin/assessments.js'); assert.match(a, /openDlg\(d\)/); assert.doesNotMatch(a, /data-asb/);
});

test('layout polish: desktop quote width, button/text spacing, status tiles, framework tiles, org strip and framework gap on phones', () => {
  const store = read('assets/store/store.css'), adm = read('admin/admin.css'), sol = read('admin/solution.js'), orgs = read('admin/orgs.js');
  assert.match(store, /@media\(min-width:64rem\)\{\s*#v-quote\.wz \.qwork\{max-width:56rem\}/, 'desktop quote steps get a reading width');
  assert.match(store, /#v-quote\.wz \.qwork\{[^}]*max-width:72rem;margin-inline:0\}/, 'phones/tablets keep their rule');
  for (const re of [/\.dl-sec>\.row\{margin-top:var\(--sp-4\)\}/, /\.dl-sec>\.row\+p,\.dl-sec>\.row\+\.muted\{margin-top/, /\.sol-st::before\{content:'Status'/, /\.sol-st>div\{justify-content:space-between/,
    /\.fw-top>label\.fw-ver\{/, /\.fw-state \.fw-src\{/, /\.stat-strip\.org-strip>div:not\(:first-child\)\{border-top:1px solid var\(--line\)\}/,
    /#view:has\(>\.subtabs\)>:not\(\.subtabs\):not\(\.st-panel\):not\(\.pg-hd\):not\(h2\)~\.st-panel\{margin-top:var\(--sp-4\)\}/, /\.tw table\[data-stack\] tr\{margin:\.75rem \.6rem\}/, /\.panel p,\.dl-sec p\{overflow-wrap:anywhere\}/])
    assert.match(adm, re, String(re));
  assert.doesNotMatch(adm, /\.tw table\[data-stack\] tr\{margin:0\}/, 'stacked cards are never pushed together');
  assert.match(sol, /<label class="fw-ver"><span class="fw-sh"><span class="fw-k">Framework version<\/span><\/span><select id="fv">/);
  assert.match(sol, /<div class="fw-state"><div class="fw-sh">[^]*?<p class="fw-src muted">/);
  assert.match(sol, /filter\(Boolean\)/, 'the customer line skips empty parts instead of printing a double dot');
  assert.match(orgs, /<dl class="stat-strip org-strip">/);
});

test('phone desktop-site mode uses the same coarse-pointer drawer breakpoint as normal mobile, with shell ready before boot',()=>{
  for(const p of ['account','admin']){
    const js=read(p+'/shell.js'),css=read(p+'/'+p+'.css'),html=read(p+'/index.html'),core=read(p+'/'+p+'.js');
    const query='(max-width:47.99rem), (pointer:coarse) and (max-width:63.99rem)';
    assert.ok(js.includes("matchMedia('"+query+"')"));assert.ok(css.includes('@media '+query+'{'));
    assert.ok(html.indexOf('/assets/store/store-theme.js')<html.indexOf('rel="stylesheet"'));
    assert.match(core,/document.readyState === 'loading'\) document.addEventListener\('DOMContentLoaded', (start|boot), \{ once: true \}\)/);
    assert.match(html,/id="app" class="shell" hidden/);
  }
});
