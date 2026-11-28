// UI regressions: no viewport-driven root font size (Windows enlargement), shared base kept identical across the three UIs,
// no global zoom/scale hacks, balanced grids and equal-height tool cards.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const FILES = ['assets/store/store.css', 'account/account.css', 'admin/admin.css'];

test('no stylesheet changes the root font size by viewport width; the baseline is 100% (16px by default)', () => {
  for (const f of FILES) {
    const css = read(f);
    assert.equal(/@media[^{]*\(\s*min-width:\s*(1[5-9]\d\d|[2-9]\d{3})px\s*\)\s*\{\s*html\s*\{[^}]*font-size/.test(css), false, f + ': viewport-based root font-size');
    assert.equal(/(^|[}\s])html\s*\{[^}]*font-size:\s*(1[0-9]{2}\.\d+%|1[1-9]\d%|1[7-9]px|[2-9]\d px)/.test(css), false, f);
    assert.match(css, /html\{font-size:100%\}/, f);
  }
});
test('no global zoom or scale transforms on html/body/root', () => {
  for (const f of FILES) assert.equal(/(html|body|:root)\s*\{[^}]*(\bzoom\s*:|transform\s*:\s*scale)/.test(read(f)), false, f);
});
test('the shared base (tokens, reset, components) is identical in storefront, account and admin', () => {
  const [a, b, c] = FILES.map(f => read(f).split('\n').slice(0, 282).join('\n'));
  assert.equal(a, b, 'account base drifted'); assert.equal(a, c, 'admin base drifted');
});
test('small fixed sets use the balanced grid (no orphan rows) and planning tools use equal-height cards', () => {
  const html = read('sri-ranga-emarket.html'), css = read('assets/store/store.css');
  assert.ok((html.match(/class="grid bal /g) || []).length >= 4);
  assert.match(css, /\.grid\.bal:has\(>:nth-child\(6\):last-child\)/);
  assert.match(css, /\.grid-tools\{[^}]*align-items:stretch\}/);
  assert.match(css, /\.grid-tools>\.card \.fg\+\.btn\{[^}]*margin:auto 0 0\}/);
});
test('portal dashboard panels stretch to equal height per row', () => {
  assert.match(read('account/account.css'), /\.dash\{[^}]*align-items:stretch\}/);
});
