// Standalone pages import the shared theme, never copy only the light palette.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { renderIndex } from '../src/productPages.js';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
test('product pages load the same light/dark storefront CSS and both fonts without redefining brand tokens', () => {
  const d = new JSDOM(renderIndex([], '')).window.document;
  const shared = d.querySelector('link[href^="/assets/store/store.css?v="]');
  const page = d.querySelector('link[href^="/products/static/page.css?v="]');
  assert.ok(shared && page && shared.compareDocumentPosition(page) & 4, 'shared CSS precedes page layout');
  const fontCss = d.querySelector('link[rel=stylesheet][href^="/assets/store/google-sans.css"]');
  assert.ok(fontCss && fontCss.compareDocumentPosition(shared) & 4, 'self-hosted Google Sans loads before the shared CSS');
  assert.ok(d.querySelector('link[rel=preload][as=font][href="/assets/store/fonts/google-sans/v77/normal-latin.woff2"][crossorigin]'), 'primary font file is preloaded');
  assert.equal(d.querySelector('link[href*="fonts.googleapis.com"]'), null, 'no third-party font request');
  const css = read('assets/store/store.css');
  assert.match(css, /--saffron:#D4811A/i); assert.match(css, /--sans:'Google Sans'/); assert.match(css, /--serif:var\(--sans\)/);
  assert.match(css, /:root\[data-theme=dark\]/); assert.match(css, /prefers-color-scheme:dark/);
  const layout = read('assets/store/product-page.css');
  assert.doesNotMatch(layout, /--(?:bg|ink|saffron|sans|serif|lum-top)\s*:/, 'no duplicated theme definitions');
  assert.match(layout, /var\(--lum-glass-2\)/); assert.match(layout, /var\(--lum-edge\)/);
  d.defaultView.close();
});
