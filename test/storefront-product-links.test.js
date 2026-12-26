// The storefront links to the server-rendered product pages: real anchors (crawlable), no 404s, plain clicks still open the details dialog.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const { boot, Client } = await import('./helpers.js');
const html = storefrontSource().replace('name="emarket-account" content=""', 'name="emarket-account" content="/account/"');
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
async function shop() {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message)); vc.on('error', m => errors.push(String(m)));
  const dom = new JSDOM(html, { url: 'https://shop.test/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { /* JSDOM has no native fetch; exercise the real offline fallback rather than aborting storefront boot. */ w.fetch = async () => ({ ok: false, status: 503 }); w.scrollTo = () => {}; w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; } });
  await wait(100); return { w: dom.window, errors };
}
const staticSkus = () => { const s = fs.readFileSync('assets/store/store.js', 'utf8'); let i = s.indexOf('{'), d = 0, j = i, str = false, esc = false; for (; j < s.length; j++) { const ch = s[j]; if (str) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') str = false; continue; } if (ch === '"') { str = true; continue; } if (ch === '{') d++; if (ch === '}') { d--; if (!d) break; } } return JSON.parse(s.slice(i, j + 1)).P.map(x => x.id); };

test('product names are real links to /products/<sku>; a plain click opens the details dialog without leaving the page; modified clicks are left to the browser', async () => {
  const t = await shop(); assert.deepEqual(t.errors, []); const w = t.w, a = w.document.querySelector('#plist a.pc-link, #feat a.pc-link'); assert.ok(a, 'a product link is rendered');
  assert.equal(a.getAttribute('href'), '/products/' + encodeURIComponent(a.dataset.det));
  const plain = new w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }); a.dispatchEvent(plain); await wait(); assert.equal(plain.defaultPrevented, true, 'no navigation on a plain click');
  assert.ok(w.document.querySelector('#dlg').hasAttribute('open')); const full = w.document.querySelector('#dlg a[href^="/products/"]'); assert.ok(full, 'details dialog has a Full page link'); assert.equal(full.getAttribute('href'), a.getAttribute('href')); assert.match(full.textContent, /Full page/);
  const ctrl = new w.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }); a.dispatchEvent(ctrl); assert.equal(ctrl.defaultPrevented, false, 'ctrl-click opens the page in a new tab');
  const mid = new w.MouseEvent('click', { bubbles: true, cancelable: true, button: 1 }); a.dispatchEvent(mid); assert.equal(mid.defaultPrevented, false); w.close();
});

test('every storefront SKU has a live product page (no 404 from the new links)', async () => {
  const app = await boot(); try { const c = new Client(app.base), missing = [];
    for (const sku of staticSkus()) { const r = await fetch(app.base + '/products/' + encodeURIComponent(sku)); if (r.status !== 200) missing.push(sku + ':' + r.status); }
    assert.deepEqual(missing, []);
  } finally { await app.close(); }
});
