// Runs the real storefront page (inline scripts included) in jsdom: cart integrity, planning -> quote notes, no script errors.
// jsdom does not provide browser fetch; these offline tests intentionally simulate unavailable API/image requests.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const html = storefrontSource().replace('name="emarket-account" content=""', 'name="emarket-account" content="/account/"');
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
async function shop(cart) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message)); vc.on('error', m => errors.push(String(m)));
  const dom = new JSDOM(html, { url: 'https://shop.test/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.fetch = async u => ({ ok: false, status: String(u).endsWith('/me') ? 401 : 404, json: async () => ({}) }); if (cart) w.localStorage.setItem('sr_cart', JSON.stringify(cart)); w.scrollTo = () => {}; w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })); w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; }; w.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} }; } });
  await wait(100); return { w: dom.window, errors, cart: () => JSON.parse(dom.window.localStorage.getItem('sr_cart') || '{}') };
}
test('storefront loads without script errors and keeps a known list; unknown SKUs added from My Account are preserved, not deleted', async () => {
  const t = await shop({ 'SRTS-SW-UBI-014': 2, 'SV-SRV-002': 1, 'ACCOUNT-ONLY-1': 7 }); assert.deepEqual(t.errors, []);
  t.w.location.hash = '#quote'; await wait(80); assert.equal(t.w.document.querySelector('#cn').textContent, '3'); // only shop-known lines are counted
  t.w.document.querySelector('#cart input[data-q]').value = '4'; t.w.document.querySelector('#cart input[data-q]').dispatchEvent(new t.w.Event('change', { bubbles: true })); await wait();
  assert.equal(t.cart()['ACCOUNT-ONLY-1'], 7); assert.ok(Object.values(t.cart()).includes(4));
});
test('the account is the primary route; the email enquiry is labelled honestly; the account link is visible', async () => {
  const t = await shop({ 'SV-SRV-002': 1 }); const a = t.w.document.querySelector('#acct'); assert.equal(a.hidden, false); assert.match(a.getAttribute('href'), /^\/account\/request-quote$/); assert.match(a.className, /\bbtn\b/); assert.doesNotMatch(a.className, /\bo\b/);
  assert.match(t.w.document.querySelector('#rf button').textContent, /Email this as an enquiry/);
});
test('planning tool result can be added to the quote notes (preliminary, editable) and handed to the account', async () => {
  const t = await shop(); const f = t.w.document.querySelector('form[data-t="wifi"]'); f.dispatchEvent(new t.w.Event('submit', { cancelable: true })); await wait();
  const d=t.w.document, dlg=d.querySelector('#estimate-dialog'), btn=dlg.querySelector('#estimate-add'); assert.ok(dlg.open); assert.equal(f.querySelector('.res'),null); assert.match(dlg.querySelector('#estimate-result').textContent, /Indicative only/); btn.click(); assert.equal(dlg.open,false); await wait();
  const plan = JSON.parse(t.w.localStorage.getItem('sr_plan')); assert.match(plan.text, /Wireless planning assistant/); assert.match(t.w.document.querySelector('#rf [name=notes]').value, /not a confirmed specification/); assert.equal(t.w.location.pathname, '/quote'); assert.equal(t.w.location.hash, '');
});
test('planning tools are grouped by form size with a next-step card, then the audit form', async () => {
  const t = await shop(); const kids = [...t.w.document.querySelector('.grid-tools').children].map(e => e.dataset.t || (e.id === 'audit' ? 'audit' : e.className.includes('tool-next') ? 'next' : '?'));
  assert.deepEqual(kids, ['net', 'wifi', 'srv', 'cctv', 'fw', 'next', 'audit']);
});

test('services render as a searchable, filterable catalogue and retain the existing quote action', async () => {
  const t = await shop(); const d = t.w.document;
  assert.ok(d.querySelectorAll('#slist .svc-product-card').length > 0);
  assert.equal(d.querySelectorAll('#slist .svc-img').length, d.querySelectorAll('#slist .svc-product-card').length);
  assert.match(d.querySelector('#svc-count').textContent, /services/);
  const search = d.querySelector('#svc-q'); search.value = 'network audit'; search.dispatchEvent(new t.w.Event('input', { bubbles: true }));
  assert.equal(d.querySelectorAll('#slist .svc-product-card').length, 1);
  assert.match(d.querySelector('#slist').textContent, /Network audit \/ site survey/);
  d.querySelector('#slist [data-add]').click(); await wait();
  assert.equal(t.cart()['SV-NET-001'], 1);
});
test('service cards use a responsive 4:3 pending-image area and the product dialog footer uses theme tokens', () => {
  const storeCss = fs.readFileSync(new URL('../assets/store/store.css', import.meta.url), 'utf8');
  const detailsCss = fs.readFileSync(new URL('../assets/store/product-details.css', import.meta.url), 'utf8');
  assert.match(storeCss, /\.svc-img\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*3/s);
  assert.match(detailsCss, /\.product-detail-dialog \.pd-footer\s*\{[^}]*background:\s*var\(--glass-solid\)/s);
  assert.match(detailsCss, /\.product-detail-dialog \.pd-footer \.pd-price \.q\s*\{[^}]*color:\s*var\(--accent-ink\)/s);
});

test('all five planning tools use one result dialog, preserve form values and do not change the quote until confirmed', async () => {
  const t=await shop(),d=t.w.document,dlg=d.querySelector('#estimate-dialog');
  try {
    const expected={net:/PoE access switch/,wifi:/access points/,srv:/TB in 3 years/,cctv:/TB usable storage/,fw:/Category:/};
    for(const [key,pattern] of Object.entries(expected)){
      const f=d.querySelector('[data-t="'+key+'"]'),before=[...new t.w.FormData(f)];
      f.dispatchEvent(new t.w.Event('submit',{cancelable:true}));
      assert.ok(dlg.open);assert.equal(dlg.querySelector('#estimate-title').textContent,f.querySelector('h3').textContent);
      assert.match(dlg.querySelector('#estimate-result').textContent,pattern);assert.match(dlg.querySelector('#estimate-result').textContent,/Indicative only/);
      assert.equal(f.querySelector('.res'),null);assert.equal(t.w.localStorage.getItem('sr_plan'),null);
      dlg.querySelector('#estimate-back').click();assert.equal(dlg.open,false);assert.deepEqual([...new t.w.FormData(f)],before);
    }
    d.querySelector('#rf [name=notes]').value='Existing editable notes';
    d.querySelector('[data-t=net]').dispatchEvent(new t.w.Event('submit',{cancelable:true}));dlg.querySelector('#estimate-add').click();
    assert.equal(d.querySelector('#rf [name=notes]').value,'Existing editable notes');assert.match(JSON.parse(t.w.localStorage.getItem('sr_plan')).text,/Network infrastructure builder/);
    assert.deepEqual(t.errors,[]);
  } finally {t.w.close()}
});
