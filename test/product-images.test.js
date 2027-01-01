// Product photos: the catalogue (db/product-images.json), the files in assets/store/product-images/, the published manifest, the server route,
// the storefront rendering and the dropdown scroll fix. DB-free.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readSource, verify, buildManifest, readApprovals, isApproved, NAME, DIR } from '../scripts/product-images.js';
import { mountProductImages } from '../src/storefront.js';
import os from 'node:os';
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

const present = () => { const f = fs.readdirSync(DIR).find(x => x !== 'manifest.json'); const sku = Object.keys(src.items).find(k => src.items[k].file === f); return { f, sku, it: src.items[sku] }; };
const approvalFor = (sku, it, over = {}) => ({ schema: 1, approvals: { [sku]: { file: it.file, sha256: it.sha256, by: 'Test Reviewer', at: '2026-12-23T00:00:00Z', ...over } } });

test('a photo is published only when its exact SKU, file and checksum are approved', () => {
  const { sku, it } = present();
  assert.deepEqual(buildManifest(src, DIR, { approvals: {} }).manifest.i, {}, 'no approval, no photo');
  assert.ok(sku in buildManifest(src, DIR, approvalFor(sku, it)).manifest.i);
  assert.ok(!(sku in buildManifest(src, DIR, approvalFor(sku, it, { sha256: '0'.repeat(64) })).manifest.i), 'approval of a different checksum does not count');
  assert.ok(!(sku in buildManifest(src, DIR, approvalFor(sku, it, { file: 'other.png' })).manifest.i), 'approval of a different file does not count');
  assert.ok(!(sku in buildManifest(src, DIR, approvalFor(sku, it, { by: '' })).manifest.i), 'an approval needs an approver');
  const other = Object.keys(src.items).find(k => k !== sku);
  assert.ok(!(sku in buildManifest(src, DIR, approvalFor(other, it)).manifest.i), 'approving one SKU does not approve another');
  assert.equal(isApproved(readApprovals('/nonexistent/x.json'), sku, it.file, it.sha256), false);
  const bad = buildManifest(src, DIR, approvalFor(sku, it, { sha256: '1'.repeat(64) })).problems;
  assert.ok(bad.some(p => /approval is for a different file/.test(p)), 'stale approvals are reported');
});

test('the committed manifest lists only approved photos', () => {
  const m = JSON.parse(read('assets/store/product-images/manifest.json')), appr = readApprovals();
  for (const [sku, r] of Object.entries(m.i)) assert.ok(isApproved(appr, sku, r[0], src.items[sku].sha256), `${sku} is in the manifest without an approval`);
});

test('product page: an approved SKU gets a photo with size and alt text; an unapproved or unknown SKU gets none', () => {
  const { sku, it } = present(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-')), mf = path.join(tmp, 'manifest.json');
  fs.writeFileSync(mf, JSON.stringify(buildManifest(src, DIR, approvalFor(sku, it)).manifest));
  const im = productImage(sku, mf); assert.ok(im && im.w > 0 && im.url.includes('?v='));
  assert.equal(productImage('NO-SUCH-SKU', mf), null);
  fs.writeFileSync(mf, JSON.stringify(buildManifest(src, DIR, { approvals: {} }).manifest)); assert.equal(productImage(sku, mf), null);
  const p = { sku, name: 'Name', brand: 'B', model: 'M', section: 'S', gst_bps: 1800, price_type: 'quote' };
  assert.match(renderProduct(p, [], '', im), /<figure class="shot"><img src="\/assets\/store\/product-images\//);
  assert.doesNotMatch(renderProduct(p, [], '', null), /class="shot"/);
});

test('image route serves only files the active manifest names: fixed names, right type, nosniff, cache rules', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'rt2-')), bun = path.join(t, 'bun'); fs.mkdirSync(bun);
  fs.writeFileSync(path.join(bun, 'ok.png'), Buffer.from('x')); fs.writeFileSync(path.join(bun, 'unapproved.png'), Buffer.from('y'));
  fs.writeFileSync(path.join(bun, 'manifest.json'), JSON.stringify({ v: 1, i: { S: ['ok.png', 1, 1, 'abcd1234'] } }));
  let h; mountProductImages({ get: (_p, fn) => { h = fn; } }, bun, () => undefined);
  const call = name => { const r = { h: {}, set(x) { this.h = x; return this; }, send(b) { this.body = b; } }; let nexted = false; h({ params: { name } }, r, () => { nexted = true; }); return { r, nexted }; };
  const a = call('ok.png'); assert.equal(a.nexted, false); assert.match(a.r.h['Cache-Control'], /immutable/); assert.equal(a.r.h['X-Content-Type-Options'], 'nosniff'); assert.equal(a.r.h['Content-Type'], 'image/png');
  assert.equal(call('unapproved.png').nexted, true, 'a file the manifest does not name is not served');
  const m = call('manifest.json'); assert.equal(m.r.h['Cache-Control'], 'no-cache'); assert.match(m.r.h['Content-Type'], /json/);
  for (const bad of ['..%2Fstore.js', '../store.js', 'a.svg', 'x.html', 'UPPER.png', '.png']) assert.equal(call(bad).nexted, true, bad);
});

test('storefront: photo tile with fallback, status row below the picture, manifest fetched lazily, no inline handler', () => {
  const js = read('assets/store/store.js'), css = read('assets/store/store.css');
  assert.match(js, /product-images\/'/); assert.match(js, /loading="lazy"/); assert.match(js, /width="\$\{e\[1\]\}" height="\$\{e\[2\]\}"/);
  assert.match(js, /Product image pending/); assert.match(js, /Digital subscription/);
  assert.doesNotMatch(js, /onerror=/);
  assert.match(css, /\.pc-strip\{[^}]*gap:var\(--sp-[23]\)/); assert.match(css, /\.pc-photo\{[^}]*object-fit:contain/);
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
