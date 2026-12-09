// Static guards for the database-driven storefront catalogue (the embedded copy stays the fallback). Runtime behaviour is covered in storefront-live-catalogue.test.js.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const r = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8'), live = r('assets/store/store-live.js'), store = r('assets/store/store.js');
test('live overlay refreshes descriptive fields and adds new products', () => {
  for (const f of ['section', 'brand', 'model', 'name', 'description', 'hsn_sac', 'gst_bps']) assert.ok(live.includes(f), f);
  assert.match(live, /P\.push\(/, 'adds products the embedded copy lacks'); assert.match(live, /l\.kind !== 'product'/, 'services keep their embedded text');
  assert.match(live, /catch \{ \/\* keep the embedded values \*\/ \}/, 'a failed request keeps the embedded catalogue');
});
test('navigation chips can be redrawn so a new section gets a chip', () => {
  assert.match(store, /window\.drawNav=nav/); assert.match(live, /typeof drawNav === 'function'/);
});
test('products added by staff are registered everywhere the page looks products up', () => {
  assert.match(live, /ALL\.push\(x\); byId\[x\.id\] = x/, 'basket, compare and detail views find them by id');
});
