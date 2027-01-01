// Brand, design rules and SKU integrity across storefront, account and admin.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { storefrontSource } from './support/storefront.js';
const read = f => f === 'sri-ranga-emarket.html' ? storefrontSource() : fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const UI = ['sri-ranga-emarket.html', 'account/index.html', 'account/account.js', 'account/account.css', 'admin/index.html', 'admin/admin.js', 'admin/admin.css', 'src/app.js', 'legal/terms.html', 'legal/privacy.html', 'legal/contact.html', 'legal/shipping.html', 'legal/pricing.html', 'legal/refund-cancellation.html'];
test('the marketplace is only ever called "Sri Ranga Tech Emarket" in customer-facing files', () => {
  for (const f of UI) { const s = read(f); assert.doesNotMatch(s, /Sri Ranga Tech eMarket/, f); assert.doesNotMatch(s, /Sri Ranga eMarket/i, f); assert.doesNotMatch(s, /Sri Ranga Emarket/, f); assert.doesNotMatch(s, /Sri Ranga Tech Emarketplace/i, f); }
  assert.match(read('sri-ranga-emarket.html'), /<title>Sri Ranga Tech Emarket \|/); assert.match(read('account/index.html'), /<title>My Account \| Sri Ranga Tech Emarket<\/title>/); assert.match(read('admin/index.html'), /<title>Sri Ranga Tech Emarket Admin<\/title>/);
  assert.match(read('src/app.js'), /Verify your Sri Ranga Tech Emarket account/);
});
test('no corner-bracket or corner-frame decoration in any stylesheet', () => {
  for (const f of ['sri-ranga-emarket.html', 'account/account.css', 'admin/admin.css']) {
    const s = read(f); assert.doesNotMatch(s, /--tech-(len|tick)/, f); assert.doesNotMatch(s, /(\.card|\.stat|\.panel|\.tile)::before/, f);
    assert.doesNotMatch(s, /(0 0|100% 0|0 100%|100% 100%)\/[^,;]*1px no-repeat[^;]*(0 0|100% 0|0 100%|100% 100%)\/[^,;]*1px no-repeat/, f + ' four-corner gradient');
    assert.doesNotMatch(s, /\.(corner|bracket|hud)[\w-]*\s*[{,]/i, f);
  }
});
test('brand palette stays unchanged and Google Sans is used for all UI typography', () => {
  for (const f of ['sri-ranga-emarket.html', 'account/account.css', 'admin/admin.css']) { const s = read(f).toLowerCase(); for (const c of ['#d4811a', '#e8a040', '#9e5c10', '#f5e6c0', '#4a7c3f', '#6aab5e', '#1c130a']) assert.ok(s.includes(c), f + ' ' + c); assert.match(s, /--sans:'google sans'/, f); assert.match(s, /--serif:var\(--sans\)/, f); assert.doesNotMatch(s, /playfair display|dm sans|ui-monospace/, f); }
});
test('every SKU offered by the storefront exists in the catalogue seed (no silent loss between shop and account)', () => {
  const line = read('sri-ranga-emarket.html').split('\n').find(l => l.startsWith('const D=')); assert.ok(line, 'embedded catalogue present'); const D = JSON.parse(line.slice(8, line.indexOf('},P=D.P') + 1)); const shop = D.P.map(x => x.id).concat((D.S || []).map(x => x.id)).filter(Boolean); assert.ok(shop.length > 50);
  const seed = JSON.parse(read('db/catalogue.json')); const seedSkus = new Set([...(seed.P || []), ...(seed.S || [])].map(x => x.id)); assert.ok(seedSkus.size > 50);
  const missing = shop.filter(s => !seedSkus.has(s)); assert.deepEqual(missing, []);
});
test('storefront keeps unknown SKUs in sr_cart instead of deleting them, and quote submission goes through the account', () => {
  const s = read('sri-ranga-emarket.html'); assert.match(s, /cartExtra/); assert.match(s, /\{\.\.\.cartExtra,\.\.\.cart\}/); assert.match(s, /addEventListener\('storage'/);
  assert.match(s, /Continue in my account to submit/); assert.match(s, /Email this as an enquiry/);
});
test('account: server basket, visible unavailable-item notice, search errors are not shown as empty results, success only with an RFQ number', () => {
  const a = read('account/account.js'); assert.match(a, /'\/basket'/); assert.match(a, /data-dismiss-lost/); assert.match(a, /This is not an empty result/); assert.match(a, /if \(!r \|\| !r\.number\) throw/); assert.match(a, /removeSubmitted/); assert.match(a, /if \(sending\) return/);
  assert.match(read('account/index.html'), /<script src="basket\.js"><\/script><script src="account\.js(?:\?v=[A-Za-z0-9._-]+)?">/); assert.ok(!/<script>[^<]/.test(read('account/index.html')));
});
test('planning tools layout, phone list reflow and admin overview rules are present', () => {
  const s = read('sri-ranga-emarket.html'); assert.match(s, /\.grid-tools>#audit \.fg\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/); assert.match(s, /\.grid-tools>\[data-t=cctv\]\{order:5\}/);
  const c = read('account/account.css'); assert.match(c, /\.qwork\{display:grid/); assert.match(c, /\.sel-table tr:has\(th\)\{display:none\}/); assert.match(c, /\.dash\{display:grid/);
  assert.match(read('admin/admin.css'), /#view>\.grid\.ov\{/); assert.match(read('admin/admin.js'), /<div class="grid ov">/);
});
