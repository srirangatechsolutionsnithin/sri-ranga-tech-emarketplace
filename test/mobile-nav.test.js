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

test('phone layout rules: headings in the menu, vertical sub-tabs under the page heading, spaced bars, scroll bars not glued to content', () => {
  for (const f of ['admin/admin.css', 'account/account.css']) {
    const css = read(f);
    for (const re of [/\.side \.subnav nav \.ng\{display:block/, /#view:has\(>\.subtabs\)>\.subtabs\{order:2\}/, /\.subtabs\{flex-direction:column/, /\.subtabs\{margin:var\(--sp-5\) 0 var\(--sp-5\)\}/, /\.tw\{padding-bottom:\.65rem\}/, /\.um\{position:absolute/, /\.um-wrap\{position:relative/, /\.who \.idc\{width:auto/])
      assert.match(css, re, f + ' ' + re);
  }
  assert.match(read('admin/admin.css'), /\.top\.moved\{display:none\}/); assert.match(read('account/account.css'), /\.who \.btn\.cta\{flex:1 1 100%;width:100%;min-height:2\.375rem/);
});
