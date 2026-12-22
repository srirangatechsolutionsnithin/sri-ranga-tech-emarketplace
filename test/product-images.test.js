// Product photos: the catalogue (db/product-images.json), the files in assets/store/product-images/, the published manifest, the server route,
// the storefront rendering and the dropdown scroll fix. DB-free.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readSource, verify, buildManifest, NAME, DIR } from '../scripts/product-images.js';
import { mountProductImages } from '../src/storefront.js';
import { productImage, renderProduct } from '../src/productPages.js';

const read = f => fs.readFileSync(path.join(import.meta.dirname, '..', f), 'utf8');
const src = readSource();
const cat = JSON.parse(read('db/catalogue.json'));
const skus = new Set(cat.P.map(x => x.id));

test('every photo record belongs to a catalogue product, has a safe file name, size, checksum and alt text', () => {
  assert.ok(Object.keys(src.items).length > 300);
  for (const [sku, it] of Object.entries(src.items)) {
    assert.ok(skus.has(sku), `${sku} is not in the catalogue`);
    assert.match(it.file, NAME);
    assert.ok(it.w > 0 && it.h > 0 && /^[0-9a-f]{64}$/.test(it.sha256) && it.alt, sku);
    assert.equal(typeof it.publish, 'boolean');
    if (!it.publish) assert.ok(it.hold_reason, `${sku}: a held photo needs a reason`);
  }
});

test('photos that could show the wrong hardware are held back, never published', () => {
  const held = Object.entries(src.items).filter(([, i]) => i.flags.includes('identical_image_bytes_used_for_different_hardware_groups'));
  assert.ok(held.length >= 8);
  for (const [sku, i] of held) assert.equal(i.publish, false, sku);
  const { manifest } = buildManifest();
  for (const [sku] of held) assert.ok(!(sku in manifest.i), sku);
});

test('files on disk match their checksums and content types; the committed manifest is exactly what the build produces', () => {
  const { problems, ok } = verify();
  assert.deepEqual(problems, []);
  assert.ok(ok.size >= 1);
  assert.deepEqual(JSON.parse(read('assets/store/product-images/manifest.json')), buildManifest().manifest);
  for (const f of fs.readdirSync(DIR)) assert.ok(f === 'manifest.json' || NAME.test(f), `unexpected file ${f}`);
});

test('product page: a published SKU gets a photo with size and alt text; an unknown SKU gets none', () => {
  const [sku] = Object.keys(buildManifest().manifest.i);
  const im = productImage(sku); assert.ok(im && im.w > 0 && im.url.includes('?v='));
  assert.equal(productImage('NO-SUCH-SKU'), null);
  const p = { sku, name: 'Name', brand: 'B', model: 'M', section: 'S', gst_bps: 1800, price_type: 'quote' };
  assert.match(renderProduct(p, [], '', im), /<figure class="shot"><img src="\/assets\/store\/product-images\//);
  assert.doesNotMatch(renderProduct(p, [], '', null), /class="shot"/);
});

test('image route: fixed names only, right content type, nosniff, long cache for photos and no-cache for the manifest', () => {
  let h; mountProductImages({ get: (_p, fn) => { h = fn; } });
  const call = name => { const r = { h: {}, set(x) { this.h = x; return this; }, send(b) { this.body = b; } }; let nexted = false; h({ params: { name } }, r, () => { nexted = true; }); return { r, nexted }; };
  const file = fs.readdirSync(DIR).find(f => f !== 'manifest.json');
  const a = call(file); assert.equal(a.nexted, false); assert.match(a.r.h['Cache-Control'], /immutable/); assert.equal(a.r.h['X-Content-Type-Options'], 'nosniff'); assert.match(a.r.h['Content-Type'], /^image\//);
  const m = call('manifest.json'); assert.equal(m.r.h['Cache-Control'], 'no-cache'); assert.match(m.r.h['Content-Type'], /json/);
  for (const bad of ['..%2Fstore.js', '../store.js', 'a.svg', 'x.html', 'UPPER.png', '.png']) assert.equal(call(bad).nexted, true, bad);
});

test('storefront: photo tile with fallback, status row below the picture, manifest fetched lazily, no inline handler', () => {
  const js = read('assets/store/store.js'), css = read('assets/store/store.css');
  assert.match(js, /product-images\/'/); assert.match(js, /loading="lazy"/); assert.match(js, /width="\$\{e\[1\]\}" height="\$\{e\[2\]\}"/);
  assert.match(js, /Product image pending/); assert.match(js, /Digital subscription/);
  assert.doesNotMatch(js, /onerror=/);
  assert.match(css, /\.pc-strip\{[^}]*gap:var\(--sp-3\)/); assert.match(css, /\.pc-photo\{[^}]*object-fit:contain/);
  assert.match(css, /\.pc-ph \.pc-ill\{position:static/);
});

test('custom dropdown: scrolling the list does not re-measure it (it reset to the top), the scrollbar can be dragged, the position is kept', () => {
  for (const f of ['assets/store/store.js', 'account/account.js', 'admin/admin.js']) {
    const s = read(f);
    assert.match(s, /cur\.pop\.contains\(e\.target\)\) return;/, f);
    assert.match(s, /pop\.scrollTop = keep/, f);
    assert.match(s, /mousedown', e => \{ if \(e\.target\.closest\('\.sel-opt'\)\) e\.preventDefault\(\); \}/, f);
  }
});
