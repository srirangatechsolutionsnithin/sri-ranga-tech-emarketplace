// The December 2026 catalogue: file integrity, legacy mapping, price conversion, quote-only products and the embedded storefront copy.
// None of this needs a database; the database-side refresh is exercised by `node scripts/catalogue-refresh.js` (dry run) on a copy of live data.
import vm from 'node:vm';
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
import { validate } from '../scripts/catalogue-validate.js';
const read = f => JSON.parse(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
const cat = read('db/catalogue.json'), map = read('db/catalogue-legacy-map.json');

test('catalogue file is valid: unique SKUs, sane prices and GST, legacy replacements exist', () => {
  assert.deepEqual(validate(cat, map), []); assert.equal(cat.P.length, 389); assert.equal(cat.S.length, 31);
});
test('the 23 old combined Cisco rows are mapped to exact models and are no longer offered', () => {
  assert.equal(map.records.length, 23); const ids = new Set(cat.P.map(p => p.id));
  for (const r of map.records) { assert.equal(ids.has(r.sku), false, r.sku); assert.equal(r.retain_database_row, true); assert.ok(r.replacement_skus.length >= 1 && r.replacement_skus.every(s => ids.has(s))); }
});
test('only products with a public price observation carry a price; the rest are quote-only', () => {
  const priced = cat.P.filter(p => p.p !== null), quote = cat.P.filter(p => p.p === null);
  assert.equal(priced.length, 49); assert.equal(quote.length, 340);
  for (const p of priced) { assert.ok(Number.isInteger(Math.round(p.p * 100)) && p.p > 0); assert.match(p.pb, /ex-GST; final supplier quote required|ex-GST; final supplier quote required/); }
  for (const p of quote) assert.match(p.pb, /quot/i);
});
test('original service count and additional Sophos offerings are present', () => { assert.equal(cat.S.length, 31); assert.ok(cat.S.every(s => /^SV-/.test(s.id) && s.sac)); });
test('the storefront copy embedded in store.js matches db/catalogue.json', () => {
  const r = spawnSync(process.execPath, ['scripts/sync-store-catalogue.js', '--check'], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
});
test('the evidence files stay out of the web root', () => {
  assert.ok(fs.existsSync(new URL('../db/evidence/catalogue-master-2026-12-21.json', import.meta.url)));
  const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'); assert.doesNotMatch(app, /express\.static\([^)]*['"]db['"]/);
});

// The compressed public offline copy must round-trip every field, not merely the IDs.
test('compressed public catalogue expands exactly to the canonical products and services', () => {
  const js = fs.readFileSync(new URL('../assets/store/store.js', import.meta.url), 'utf8').split('\n').slice(0,3).join('\n');
  const decoded = vm.runInNewContext(js+'\nJSON.stringify(D)');
  assert.deepEqual(JSON.parse(decoded), cat);
  assert.ok(fs.statSync(new URL('../assets/store/store.js', import.meta.url)).size < 150*1024); // same ceiling as test/a11y-perf-guards.test.js: embedded catalogue plus storefront code
});
