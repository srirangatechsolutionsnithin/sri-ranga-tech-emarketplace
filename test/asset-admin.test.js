// Admin "Photos" overview: read-only, derives a state per SKU from the worker's ledger/approvals and the active manifest; degrades when nothing is mounted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assetOverview } from '../src/assetAdmin.js';

const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
function world() {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-')), st = path.join(t, 'state'), pub = path.join(t, 'pub');
  const cat = { items: { A: { alt: 'Alpha' }, B: { alt: 'Beta' }, C: { alt: 'Gamma' }, D: { alt: 'Delta', publish: false, hold_reason: 'duplicate_bytes' }, E: { alt: 'Eps' }, F: { alt: 'Phi' }, G: { alt: 'Gee' } } };
  w(path.join(t, 'cat.json'), cat); w(path.join(t, 'bundled.json'), { base: '/assets/store/product-images/', i: {} });
  w(path.join(pub, 'manifest.json'), { v: 2, base: '/assets/store/product-images/', release: 'r1', i: { A: ['alpha.320.abcd1234.webp', 320, 320, 'abcd1234'] } });
  w(path.join(st, 'ledger.json'), { items: { A: { status: 'APPROVED' }, B: { status: 'PENDING_APPROVAL', flags: ['large_part_removed_review'] }, C: { status: 'CHECKSUM_MISMATCH' }, E: { status: 'REJECTED' }, F: { status: 'PENDING_APPROVAL' } }, jobs: [{ type: 'sync', mode: 'full', finished: 'x', failed: 0 }] });
  w(path.join(st, 'approvals.json'), { items: { A: { 'alpha.320.abcd1234.webp': { sha256: 'x', kind: 'processed', by: 'Nithin', at: '2026-12-23' } }, F: { 'f.webp': { sha256: 'y', kind: 'processed', by: 'Nithin', at: '2026-12-23' } } } });
  return { t, opts: { stateDir: st, publishedDir: pub, catalogueFile: path.join(t, 'cat.json'), bundledManifest: path.join(t, 'bundled.json') } };
}

test('every SKU gets one state; problems and pending sort first; flags and approver are shown', () => {
  const { opts } = world(), r = assetOverview(opts), by = Object.fromEntries(r.items.map(i => [i.sku, i]));
  assert.equal(by.A.state, 'live'); assert.match(by.A.thumb, /alpha\.320\.abcd1234\.webp\?v=abcd1234$/); assert.equal(by.A.approved_by, 'Nithin');
  assert.equal(by.B.state, 'pending'); assert.deepEqual(by.B.flags, ['large_part_removed_review']);
  assert.equal(by.C.state, 'problem'); assert.equal(by.D.state, 'held'); assert.equal(by.D.reason, 'duplicate_bytes'); assert.equal(by.E.state, 'rejected');
  assert.equal(by.F.state, 'approved_not_live'); assert.equal(by.G.state, 'no_photo'); assert.equal(by.G.thumb, null);
  assert.equal(r.counts.catalogue, 7); assert.equal(r.counts.live, 1); assert.equal(r.counts.flagged, 1); assert.equal(r.release, 'r1'); assert.equal(r.items[0].state, 'problem'); assert.equal(r.items.at(-1).state, 'live');
  assert.equal(r.jobs[0].type, 'sync'); assert.equal(r.hint, null);
});
test('nothing mounted or never run: no crash, a hint, and no photo is invented', () => {
  const { opts } = world(); const none = assetOverview({ ...opts, stateDir: undefined, publishedDir: undefined });
  assert.equal(none.worker_state, false); assert.match(none.hint, /not mounted/); assert.equal(none.counts.live, 0); assert.ok(none.items.every(i => i.thumb === null));
  const empty = assetOverview({ ...opts, stateDir: path.join(opts.stateDir, 'missing') }); assert.match(empty.hint, /not run yet/);
  fs.writeFileSync(path.join(opts.stateDir, 'ledger.json'), '{broken'); assert.equal(assetOverview(opts).worker_state, false, 'a corrupt ledger is treated as absent, not as an error');
});
test('the overview never writes into the worker folders', () => {
  const { opts } = world(), snap = d => fs.readdirSync(d, { recursive: true }).sort().join('|'), a = snap(path.dirname(opts.stateDir));
  assetOverview(opts); assert.equal(snap(path.dirname(opts.stateDir)), a);
});
test('extra (gallery) photos are not product rows; they are counted per product and overall', () => {
  const { opts } = world();
  w(path.join(opts.publishedDir, 'manifest.json'), { v: 2, base: '/assets/store/product-images/', release: 'r2', i: { A: ['a.webp', 1, 1, 'aaaaaaaa'], 'A.g2': ['a2.webp', 1, 1, 'bbbbbbbb'], 'A.g3': ['a3.webp', 1, 1, 'cccccccc'] } });
  w(path.join(opts.stateDir, 'extras.json'), { v: 1, items: { 'A.g2': {}, 'A.g3': {}, 'A.g4': {} } });
  const r = assetOverview(opts), a = r.items.find(i => i.sku === 'A');
  assert.equal(r.counts.catalogue, 7); assert.ok(!r.items.some(i => /\.g\d$/.test(i.sku))); assert.equal(r.extra_photos_live, 2); assert.equal(a.extra_live, 2); assert.equal(a.extra_candidates, 3);
});
test('Drive uploads: new products from Drive appear as waiting, replacements show why, and unmatched uploads are listed with the reason', () => {
  const { opts } = world(), L = path.join(opts.stateDir, 'ledger.json'), led = JSON.parse(fs.readFileSync(L, 'utf8'));
  led.drive = { d1: { name: 'random.png', status: 'UNMAPPED', reason: 'name_is_not_a_product_id', by: 'a@x.test', modified: '2026-12-24T10:00:00Z' }, d2: { name: 'b.png', status: 'CHECKSUM_MISMATCH', reason: 'replacement_waiting_for_accept', itemId: 'B', by: 'c@x.test', modified: '2026-12-24T11:00:00Z' }, d3: { name: 'ok.png', status: 'SYNCED' } };
  fs.writeFileSync(L, JSON.stringify(led)); w(path.join(opts.stateDir, 'drive-items.json'), { v: 1, items: { NEW1: { alt: 'Brand new' }, 'A.g2': { alt: 'x' } } });
  const r = assetOverview(opts), by = Object.fromEntries(r.items.map(i => [i.sku, i]));
  assert.equal(by.NEW1.state, 'pending'); assert.match(by.NEW1.reason, /waiting for processing/); assert.equal(by.NEW1.name, 'Brand new'); assert.ok(!by['A.g2']);
  assert.match(by.B.reason, /waiting for accept/); assert.equal(r.counts.catalogue, 8);
  assert.deepEqual(r.uploads.map(u => u.name), ['b.png', 'random.png'], 'newest first; synced files are not listed'); assert.equal(r.uploads[1].reason, 'name_is_not_a_product_id');
});
