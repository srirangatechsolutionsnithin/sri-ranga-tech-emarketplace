// The server-rendered product pages keep a small, light-only copy of the brand tokens. It must never drift from the shared design source.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const r = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const light = r('design/ui-base.css').match(/:root,:root\[data-theme=light\]\{([\s\S]*?)\n\}/)[1], page = r('assets/store/product-page.css').split('\n')[1];
const val = (css, name) => (css.match(new RegExp(`--${name}:([^;]+);`)) || [])[1]?.trim();
test('product page tokens equal the shared light tokens', () => {
  for (const n of ['bg', 'bg-alt', 'ink', 'ink-2', 'ink-3', 'link', 'line']) assert.ok(val(page, n), `product-page.css defines --${n}`), assert.equal(val(page, n), val(light, n), `--${n}`);
});
