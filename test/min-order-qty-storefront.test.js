// The storefront and account pages honour a product's minimum order quantity when the catalogue API provides one; without it everything stays at 1.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const r = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
test('storefront overlay, basket and request error message use min_order_qty', () => {
  assert.match(r('assets/store/store-live.js'), /min_order_qty/); assert.match(r('assets/store/store.js'), /\.mq\|\|1/); assert.match(r('account/account.js'), /below_min_qty/);
  assert.match(r('assets/store/store.js'), /cart\[d\.add\]\?cart\[d\.add\]\+1:mq/, 'later additions still step by one');
});
