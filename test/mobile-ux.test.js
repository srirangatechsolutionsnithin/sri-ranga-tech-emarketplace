// Phone and tablet layout: the quote basket is three sequential sub-tabs (same design as the account portal), the signed-in button keeps
// its avatar on phones, and the account top bar / table action buttons are laid out for narrow screens.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'); const wait = (ms = 20) => new Promise(r => setTimeout(r, ms));
const html = storefrontSource();

async function page(phone) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(html, { url: 'https://shop.test/#quote', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.scrollTo = () => {}; w.fetch = () => Promise.reject(new Error('offline')); w.HTMLDialogElement && (w.HTMLDialogElement.prototype.showModal = function () { this.open = true; });
    w.matchMedia = q => ({ matches: /max-width:63\.99rem/.test(q) ? phone : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  } });
  await wait(300); return { w: dom.window, d: dom.window.document, errors };
}
const cartWith = (d, qty) => { d.getElementById('cart').innerHTML = `<div class="card"><div class="tw"><table class="qt"><tr><th>Item</th></tr><tr><td class="qt-i">Switch</td><td data-l="Qty"><input class="w-qty" type="number" value="${qty}" data-q="SW-1"></td></tr></table></div></div>`; };
const step = d => d.getElementById('v-quote').dataset.step; const tab = (d, n) => d.getElementById('qs-' + n);
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const check = (w, el, on = true) => { el.checked = on; el.dispatchEvent(new w.Event('change', { bubbles: true })); };

test('quote basket on a phone: each step opens only after the one before it is acknowledged', async () => {
  const { w, d, errors } = await page(true);
  assert.ok(d.getElementById('v-quote').classList.contains('wz'), 'step mode is on for narrow screens');
  assert.equal(step(d), '1'); assert.equal(d.getElementById('wz1').hidden, true, 'nothing to acknowledge while the basket is empty');
  cartWith(d, 1); await wait();
  assert.equal(d.getElementById('wz1').hidden, false); assert.equal(d.getElementById('go2').disabled, true, 'Continue needs the acknowledgement');
  assert.equal(tab(d, 2).getAttribute('aria-disabled'), 'true'); assert.equal(tab(d, 3).getAttribute('aria-disabled'), 'true');
  click(w, tab(d, 2)); click(w, tab(d, 3)); assert.equal(step(d), '1', 'locked tabs do not open');
  check(w, d.getElementById('ack1')); assert.equal(d.getElementById('go2').disabled, false);
  click(w, d.getElementById('go2')); assert.equal(step(d), '2'); assert.equal(tab(d, 2).getAttribute('aria-selected'), 'true'); assert.ok(tab(d, 1).classList.contains('done'));
  click(w, tab(d, 3)); assert.equal(step(d), '2', 'step 3 stays locked until the details are acknowledged');
  // details: required fields must be filled, GSTIN must look right
  check(w, d.getElementById('ack2')); click(w, d.getElementById('go3')); assert.equal(step(d), '2', 'missing required details block the next step');
  const f = d.getElementById('rf'); const set = (n, v) => { f.elements[n].value = v; };
  set('name', 'Asha Rao'); set('organisation', 'Rao Textiles'); set('phone', '9876543210'); set('email', 'asha@example.com'); set('delivery', 'Peenya, Bengaluru'); set('gstin', '29ABC');
  check(w, d.getElementById('ack2')); click(w, d.getElementById('go3')); assert.equal(step(d), '2'); assert.equal(d.getElementById('wz2m').hidden, false, 'a wrong GSTIN is explained on this step');
  set('gstin', '29ABCDE1234F1Z5'); f.querySelector('.fg').dispatchEvent(new w.Event('input', { bubbles: true })); check(w, d.getElementById('ack2'));
  click(w, d.getElementById('go3')); assert.equal(step(d), '3'); assert.ok(tab(d, 2).classList.contains('done'));
  click(w, f.querySelector('[data-back="2"]')); assert.equal(step(d), '2', 'going back is always allowed');
  click(w, tab(d, 3)); assert.equal(step(d), '3', 'an acknowledged step can be revisited');
  // the list changes: it has to be reviewed again from the start
  cartWith(d, 2); await wait(); assert.equal(step(d), '1'); assert.equal(d.getElementById('ack1').checked, false); assert.equal(tab(d, 2).getAttribute('aria-disabled'), 'true');
  cartWith(d, 2); d.getElementById('cart').innerHTML = ''; await wait(); assert.equal(d.getElementById('wz1').hidden, true);
  assert.deepEqual(errors, []);
});

test('quote basket on a wide screen is unchanged: list and form side by side, no steps', async () => {
  const { d } = await page(false);
  assert.equal(d.getElementById('v-quote').classList.contains('wz'), false); assert.equal(d.getElementById('v-quote').dataset.step, '1');
  assert.ok(d.querySelector('#v-quote ol.steps'), 'the numbered list is still there for desktop');
  const css = read('assets/store/store.css');
  assert.match(css, /\.qsteps,\.wz-nav\{display:none\}/, 'tabs and step buttons are hidden unless step mode is on');
  assert.match(css, /#v-quote\.wz\[data-step="1"\] \[data-p="2"\]/);
});

test('quote form still submits as before: fields, consent and send buttons are in the form', () => {
  const d = new JSDOM(html).window.document, f = d.getElementById('rf');
  for (const n of ['name', 'organisation', 'phone', 'email', 'gstin', 'delivery', 'notes', 'installation']) assert.ok(f.elements[n], n);
  assert.ok(f.querySelector('input[type=checkbox][required]')); assert.ok(f.querySelector('#wa')); assert.ok(f.querySelector('#acct')); assert.ok(f.querySelector('#rm'));
  const css = read('assets/store/store.js'); assert.match(css, /<table class="qt">/); assert.match(css, /data-l="Qty"/);
});

test('sub-tab design matches the account portal; phone rules for the signed-in button, cart cards, top bar and table buttons', () => {
  const store = read('assets/store/store.css'), acct = read('account/account.css');
  for (const rule of ['.subtabs [role=tab][aria-selected=true]{color:var(--accent-ink);border-color:var(--lum-edge-hi);background:linear-gradient(180deg,var(--lum-top),transparent),var(--lum-tint);box-shadow:0 0 14px var(--lum-glow)}',
    '.st-n{display:inline-grid;place-items:center;min-width:1.4rem;height:1.4rem;padding:0 .4rem;border-radius:999px;border:1px solid var(--lum-edge);background:var(--lum-glass-2);font-size:.75rem;font-weight:700;line-height:1}']) {
    assert.ok(acct.includes(rule), 'account portal has the reference rule'); assert.ok(store.includes(rule), 'storefront uses the same rule');
  }
  assert.match(store, /\.act\.in>span\.act-av\{display:grid\}/); assert.match(store, /\.act\.in::after\{content:'';/);
  assert.match(store, /#cart \.qt tr:first-child\{display:none\}/); assert.match(store, /#v-quote \.pg-hd::after/);
  assert.match(acct, /@media\(max-width:40rem\)\{\s*\/\* the section name[^]*?\.crumbs-t\{display:none\}/);
  assert.match(acct, /\.who a\.btn::before\{content:''\}/); assert.match(acct, /td\.act>\.btn[^{]*\{flex:1 1 100%;width:100%/);
});
