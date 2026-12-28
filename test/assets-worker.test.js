// Assets worker: config, verification, processing, approval, atomic publish, rollback, lock, Drive client, server route. DB-free; needs python3 + Pillow for the image steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { loadConfig } from '../assets-worker/config.js';
import { processAll, approve, publish, rollback, validateRelease, gc, checkOriginal, report } from '../assets-worker/pipeline.js';
import { acquireLock, loadApprovals, loadLedger } from '../assets-worker/state.js';
import { safeJoin } from '../assets-worker/fsutil.js';
import { DriveClient } from '../assets-worker/drive.js';
import { syncDrive } from '../assets-worker/sync.js';
import { mountProductImages } from '../src/storefront.js';
import { productImage, productGallery, renderProduct } from '../src/productPages.js';
import { scanExtras, writeExtras, loadCatalogue, imageSize } from '../assets-worker/catalogue.js';
import { acceptReplacements } from '../assets-worker/accept.js';

let hasPil = true; try { execFileSync('python3', ['-c', 'import PIL,numpy']); } catch { hasPil = false; }
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

function world(over = {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-')), src = path.join(t, 'src'), bundled = path.join(t, 'bundled');
  fs.mkdirSync(src); fs.mkdirSync(bundled);
  execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw
def mk(p, fmt, grey=(120,120,120)):
    im = Image.new('RGB', (400, 300), 'white'); d = ImageDraw.Draw(im)
    d.rectangle([100,80,299,219], fill=grey); d.rectangle([140,120,199,179], fill='white')   # a white face inside the product
    im.save(p, fmt)
mk('${src}/acme__one.png', 'PNG'); mk('${src}/acme__two.png', 'PNG', (60,60,60)); mk('${src}/acme__three.png', 'PNG', (30,90,30)); mk('${src}/acme__bad.png', 'PNG')
open('${src}/acme__fake.png','wb').write(b'<html>not an image</html>')`]);
  const rec = (sku, file, extra = {}) => { const b = fs.readFileSync(path.join(src, file)); return [sku, { file, w: 400, h: 300, sha256: sha(b), alt: sku, source_kind: 'test', flags: [], publish: true, ...extra }]; };
  const cat = { schema: 1, base: '/assets/store/product-images/', items: Object.fromEntries([rec('SKU-ONE', 'acme__one.png'), rec('SKU-TWO', 'acme__two.png', { publish: false, hold_reason: 'held' }), rec('SKU-THREE', 'acme__three.png'),
    ['SKU-BAD', { ...rec('x', 'acme__bad.png')[1], sha256: '0'.repeat(64) }], rec('SKU-FAKE', 'acme__fake.png')]) };
  fs.writeFileSync(path.join(t, 'cat.json'), JSON.stringify(cat));
  const { cfg, errors } = loadConfig({ ASSET_DATA_DIR: path.join(t, 'data'), ASSET_ORIGINALS_DIR: src, ASSET_CATALOGUE_FILE: path.join(t, 'cat.json'), ASSET_BUNDLED_DIR: bundled, ASSET_BG_PROVIDER: 'edge-flood', ASSET_MIN_FREE_MB: '16', ...over });
  assert.deepEqual(errors, []);
  return { t, src, cfg, cat };
}

test('config: safe defaults, nothing required, bad values are reported not trusted', () => {
  const { cfg, errors } = loadConfig({});
  assert.deepEqual(errors, []); assert.equal(cfg.sync.enabled, false); assert.equal(cfg.process.autoPublish, false); assert.equal(cfg.process.provider, 'none');
  assert.ok(loadConfig({ ASSET_BG_PROVIDER: 'magic' }).errors.length);
  assert.ok(loadConfig({ ASSET_SYNC_ENABLED: 'true' }).errors.length, 'sync on without Drive settings must be reported');
  assert.equal(loadConfig({ ASSET_SYNC_CONCURRENCY: '9999' }).cfg.sync.concurrency, 16);
  assert.ok(!JSON.stringify(cfg).includes('PRIVATE KEY'));
});

test('safeJoin refuses traversal, separators and symlinks', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-')); fs.symlinkSync('/etc/passwd', path.join(d, 'link.png'));
  for (const n of ['../x.png', 'a/b.png', '..', '', 'a\\b.png']) assert.throws(() => safeJoin(d, n), /unsafe|escapes/, n);
  assert.throws(() => safeJoin(d, 'link.png'), /symlink/);
  assert.ok(safeJoin(d, 'ok.png').endsWith('ok.png'));
});

test('lock: a live job blocks a second one; a stale lock is taken over', () => {
  const { cfg } = loadConfig({ ASSET_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'lk-')) });
  const rel = acquireLock(cfg, 'x'); assert.throws(() => acquireLock(cfg, 'x'), e => e.code === 'LOCKED'); rel();
  fs.writeFileSync(path.join(cfg.stateDir, 'y.lock'), JSON.stringify({ pid: 999999, at: Date.now() })); acquireLock(cfg, 'y')();
});

test('originals are checked against the catalogue: checksum, content type, size', { skip: !hasPil }, () => {
  const { cfg, src, cat } = world();
  assert.equal(checkOriginal(cfg, cat.items['SKU-ONE'], src).status, 'OK');
  assert.equal(checkOriginal(cfg, cat.items['SKU-BAD'], src).status, 'CHECKSUM_MISMATCH');
  assert.equal(checkOriginal(cfg, cat.items['SKU-FAKE'], src).status, 'QUARANTINED');
  assert.equal(checkOriginal(cfg, { ...cat.items['SKU-ONE'], file: 'nope.png' }, src).status, 'SOURCE_MISSING');
  assert.equal(checkOriginal(cfg, { ...cat.items['SKU-ONE'], file: '../x.png' }, src).status, 'FAILED');
});

test('process -> approve -> publish -> rollback: held photos stay out, white product faces stay opaque, originals untouched', { skip: !hasPil }, async () => {
  const { cfg, src } = world();
  const before = fs.readdirSync(src).map(f => [f, sha(fs.readFileSync(path.join(src, f)))]);
  const c = await processAll(cfg, {});
  assert.equal(c.skipped_held, 1); assert.equal(c.processed, 2); assert.equal(c.quarantined, 2);
  const l = loadLedger(cfg);
  assert.equal(l.items['SKU-BAD'].status, 'CHECKSUM_MISMATCH'); assert.equal(l.items['SKU-FAKE'].status, 'QUARANTINED'); assert.ok(!l.items['SKU-TWO'], 'held SKU is never processed');
  const one = l.items['SKU-ONE']; assert.equal(one.approved, false, 'nothing is approved by default'); assert.ok(one.outputs.some(o => o.role === 'master') && one.outputs.some(o => o.role === 'webp'));
  assert.ok(one.content[0] <= 210 && one.content[0] >= 195, `product trimmed to its own box, got ${one.content}`);
  const rp = report(cfg); const html = fs.readFileSync(rp.file, 'utf8'); assert.equal(rp.items, 2); assert.match(html, /approve --by .*--sku SKU-ONE/); assert.match(html, /data:image\/webp;base64,/); assert.ok(!html.includes(cfg.root), 'no server paths in the sheet');
  // second run: unchanged inputs do no work
  const again = await processAll(cfg, {}); assert.equal(again.unchanged, 2); assert.equal(again.processed, 0);
  // the white face inside the product was not removed (only background connected to the border is)
  const px = execFileSync('python3', ['-c', `from PIL import Image
im=Image.open('${path.join(cfg.stagingDir, 'SKU-ONE', 'sku-one.master.png')}').convert('RGBA'); w,h=im.size
print(im.getpixel((2,2))[3], im.getpixel((w//2-20, h//2-10))[3])`]).toString().trim().split(' ').map(Number);
  assert.equal(px[0], 0, 'corner background is transparent'); assert.equal(px[1], 255, 'white face of the product is kept');
  // publish with nothing approved: no photo at all (category illustration), never the original
  const p00 = await publish(cfg, {}); assert.equal(p00.skus, 0); assert.equal(p00.without_approved_photo, 4);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cfg.publishedDir, 'manifest.json'), 'utf8')).i, {});
  await new Promise(r => setTimeout(r, 1100));
  // approving needs a named approver; approving the ORIGINAL of one SKU publishes exactly that file
  assert.throws(() => approve(cfg, { sku: 'SKU-THREE', original: true }), /--by/);
  assert.equal(approve(cfg, { sku: 'SKU-THREE', original: true, by: 'Test Reviewer' }), 1);
  assert.equal(approve(cfg, { sku: 'SKU-TWO', original: true, by: 'Test Reviewer' }), 0, 'a held-back photo cannot be approved');
  const p0 = await publish(cfg, {}); assert.equal(p0.derivatives, 0); assert.equal(p0.skus, 1);
  const m0 = JSON.parse(fs.readFileSync(path.join(cfg.publishedDir, 'manifest.json'), 'utf8')); assert.equal(m0.v, 2); assert.ok(!('SKU-TWO' in m0.i) && !('SKU-ONE' in m0.i)); assert.equal(m0.i['SKU-THREE'][0], 'acme__three.png');
  // processed SKU-ONE is still not approved, so it is not published even though processing succeeded
  assert.equal(approve(cfg, { sku: 'SKU-ONE', by: 'Test Reviewer' }), 1);
  await new Promise(r => setTimeout(r, 1100));
  const p1 = await publish(cfg, {}); assert.equal(p1.derivatives, 1);
  const m1 = JSON.parse(fs.readFileSync(path.join(cfg.publishedDir, 'manifest.json'), 'utf8'));
  assert.match(m1.i['SKU-ONE'][0], /^sku-one\.\d+\.[0-9a-f]{8}\.webp$/); assert.ok(m1.s['SKU-ONE'].length >= 1); assert.equal(m1.i['SKU-THREE'][0], 'acme__three.png');
  assert.deepEqual(await validateRelease(cfg, m1), []);
  // rejecting withdraws every approval of the SKU: the next release has no photo for it
  assert.equal(approve(cfg, { sku: 'SKU-ONE', reject: true }), 1);
  await new Promise(r => setTimeout(r, 1100));
  const p2 = await publish(cfg, {}); assert.equal(p2.derivatives, 0); assert.ok(!('SKU-ONE' in JSON.parse(fs.readFileSync(path.join(cfg.publishedDir, 'manifest.json'), 'utf8')).i));
  await rollback(cfg, p1.release);
  // rollback restores an earlier release exactly, no rebuild
  const rb = await rollback(cfg, p0.release); assert.equal(rb.release, p0.release);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cfg.publishedDir, 'manifest.json'), 'utf8')), m0);
  await assert.rejects(rollback(cfg, '../../etc/passwd'), /release id/);
  assert.deepEqual(gc(cfg, {}).unreferenced, [], 'nothing older than the retention period');
  // originals never modified
  assert.deepEqual(fs.readdirSync(src).map(f => [f, sha(fs.readFileSync(path.join(src, f)))]), before);
});

test('a bulk approval skips flagged images and auto-publish never approves them', { skip: !hasPil }, async () => {
  const { cfg } = world({ ASSET_AUTO_PUBLISH: 'true', ASSET_BG_PROVIDER: 'none' });
  await processAll(cfg, {});
  const l = loadLedger(cfg); for (const k of ['SKU-ONE', 'SKU-THREE']) assert.equal(l.items[k].approved, !l.items[k].flags.length);
  assert.ok(Object.values(loadApprovals(cfg).items['SKU-ONE'] || {}).every(a => a.by === 'policy:ASSET_AUTO_PUBLISH'), 'auto-publish records who approved');
  l.items['SKU-ONE'].flags = ['low_resolution']; l.items['SKU-ONE'].approved = false; l.items['SKU-ONE'].status = 'PENDING_APPROVAL';
  fs.writeFileSync(path.join(cfg.stateDir, 'ledger.json'), JSON.stringify(l));
  assert.equal(approve(cfg, { allReviewed: true, by: 'Test Reviewer' }), 0, 'bulk approval must skip flagged items');
  const w = world({ ASSET_AUTO_PUBLISH: 'false' }); await processAll(w.cfg, {}); assert.deepEqual(loadApprovals(w.cfg).items, {}, 'without the policy nothing is approved by processing');
});

test('a failed publish keeps the previous release serving', { skip: !hasPil }, async () => {
  const { cfg } = world(); await processAll(cfg, {}); approve(cfg, { sku: 'SKU-THREE', original: true, by: 'Test Reviewer' }); await publish(cfg, {});
  const good = fs.readFileSync(path.join(cfg.publishedDir, 'manifest.json'), 'utf8');
  approve(cfg, { sku: 'SKU-ONE', by: 'Test Reviewer' }); fs.rmSync(path.join(cfg.stagingDir, 'SKU-ONE'), { recursive: true });   // staged bytes vanish
  await new Promise(r => setTimeout(r, 1100));
  await assert.rejects(publish(cfg, {}), /not published/);
  assert.equal(fs.readFileSync(path.join(cfg.publishedDir, 'manifest.json'), 'utf8'), good);
});

test('Drive client: pagination, retry with backoff, md5 check, partial download removed', async () => {
  const calls = []; const sleeps = [];
  const mk = (handler) => new DriveClient({ token: async () => 't', sleep: async ms => sleeps.push(ms), fetchImpl: async (u, i) => { calls.push(String(u)); return handler(String(u), i); } });
  const json = o => new Response(JSON.stringify(o), { status: 200 });
  let n = 0;
  const d = mk((u) => { if (u.includes('pageToken=P2')) return json({ files: [{ id: 'b', name: 'b.png', mimeType: 'image/png' }] }); if (n++ === 0) return new Response('', { status: 429 }); return json({ files: [{ id: 'a', name: 'a.png', mimeType: 'image/png' }, { id: 'f', name: 'sub', mimeType: 'application/vnd.google-apps.folder' }], nextPageToken: 'P2' }); });
  const got = []; for await (const f of d.listFiles('FOLDER12345', { recursive: false })) got.push(f.id);
  assert.deepEqual(got, ['a', 'b']); assert.equal(sleeps.length, 1, 'one backoff after HTTP 429');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-')), body = Buffer.from('hello');
  const ok = mk(() => new Response(body)); const r = await ok.download({ id: 'x', md5Checksum: crypto.createHash('md5').update(body).digest('hex') }, path.join(dir, 'x.png'), { maxBytes: 100 });
  assert.equal(r.sha256, sha(body)); assert.ok(fs.existsSync(path.join(dir, 'x.png')));
  await assert.rejects(ok.download({ id: 'x', md5Checksum: 'deadbeef' }, path.join(dir, 'y.png'), { maxBytes: 100 }), /Drive checksum/);
  assert.ok(!fs.existsSync(path.join(dir, 'y.png')) && !fs.existsSync(path.join(dir, 'y.png.part')));
  await assert.rejects(ok.download({ id: 'x' }, path.join(dir, 'z.png'), { maxBytes: 2 }), /larger/);
  await assert.rejects(mk(() => new Response('', { status: 403 })).request('https://x'), e => e.category === 'auth_or_access');
});

test('Drive sync: unchanged files are not downloaded again, mismatches go to quarantine, unmapped are not published, missing files are marked not deleted', { skip: !hasPil }, async () => {
  const { cfg, src } = world({ ASSET_SYNC_ENABLED: 'true', ASSET_DRIVE_AUTH_MODE: 'metadata', ASSET_DRIVE_FOLDER_ID: 'FOLDER12345' });
  cfg.originalsDir = path.join(cfg.root, 'orig'); cfg.stagingDir = path.join(cfg.root, 'stg'); cfg.stateDir = path.join(cfg.root, 'st'); cfg.quarantineDir = path.join(cfg.root, 'q');
  const bytes = f => fs.readFileSync(path.join(src, f)), md5 = b => crypto.createHash('md5').update(b).digest('hex');
  const list = [{ id: '1', name: 'acme__one.png', mimeType: 'image/png', md5Checksum: md5(bytes('acme__one.png')) }, { id: '2', name: 'acme__bad.png', mimeType: 'image/png', md5Checksum: md5(bytes('acme__bad.png')) },
    { id: '3', name: 'brand-new.png', mimeType: 'image/png', md5Checksum: 'x' }, { id: '4', name: '../evil.png', mimeType: 'image/png' }, { id: '5', name: 'doc.pdf', mimeType: 'application/pdf' }];
  let downloads = 0; const drive = { async *listFiles() { yield* list; }, async download(f, dest) { downloads++; const b = bytes(f.name); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, b); return { sha256: sha(b), md5: md5(b), bytes: b.length }; } };
  const r1 = await syncDrive(cfg, drive, {});
  assert.equal(r1.downloaded, 1); assert.equal(r1.quarantined, 2); assert.equal(r1.unmapped, 1); assert.equal(downloads, 2);   // acme__bad downloaded, then quarantined by checksum
  assert.ok(fs.existsSync(path.join(cfg.originalsDir, 'acme__one.png'))); assert.ok(!fs.existsSync(path.join(cfg.originalsDir, 'acme__bad.png')) && !fs.existsSync(path.join(cfg.originalsDir, 'brand-new.png')));
  assert.equal(fs.readdirSync(cfg.quarantineDir).length, 1);
  downloads = 0; list.shift(); const r2 = await syncDrive(cfg, drive, {});
  assert.equal(r2.missing, 1, 'a vanished source is marked, not deleted'); assert.ok(fs.existsSync(path.join(cfg.originalsDir, 'acme__one.png')));
  const r3 = await syncDrive(cfg, drive, { dryRun: true }); assert.ok(r3.discovered >= 3);
});

test('Drive sync: an idle run asks the changes feed and skips the listing; changes, a due full reconcile, --full or a feed error trigger the full listing', { skip: !hasPil }, async () => {
  const { cfg, src } = world({ ASSET_SYNC_ENABLED: 'true', ASSET_DRIVE_AUTH_MODE: 'metadata', ASSET_DRIVE_FOLDER_ID: 'FOLDER12345' });
  cfg.originalsDir = path.join(cfg.root, 'orig'); cfg.stagingDir = path.join(cfg.root, 'stg'); cfg.stateDir = path.join(cfg.root, 'st'); cfg.quarantineDir = path.join(cfg.root, 'q');
  const bytes = f => fs.readFileSync(path.join(src, f)), md5 = b => crypto.createHash('md5').update(b).digest('hex');
  const list = [{ id: '1', name: 'acme__one.png', mimeType: 'image/png', md5Checksum: md5(bytes('acme__one.png')) }];
  let listings = 0, changed = false, feedFails = false, tokenSeq = 0;
  const drive = {
    async *listFiles() { listings++; yield* list; },
    async download(f, dest) { const b = bytes(f.name); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, b); return { sha256: sha(b), md5: md5(b), bytes: b.length }; },
    async startPageToken() { return `t${++tokenSeq}`; },
    async changesSince() { if (feedFails) throw Object.assign(new Error('gone'), { category: 'request' }); return { changed, newToken: `t${++tokenSeq}` }; },
  };
  await syncDrive(cfg, drive, {}); assert.equal(listings, 1, 'first run lists');
  const r2 = await syncDrive(cfg, drive, {}); assert.equal(listings, 1, 'nothing changed: no listing'); assert.equal(r2.unchanged, true);
  changed = true; await syncDrive(cfg, drive, {}); assert.equal(listings, 2, 'a reported change lists again');
  changed = false; await syncDrive(cfg, drive, { full: true }); assert.equal(listings, 3, '--full lists');
  feedFails = true; await syncDrive(cfg, drive, {}); assert.equal(listings, 4, 'a feed error falls back to the listing');
  feedFails = false;
  const led = JSON.parse(fs.readFileSync(path.join(cfg.stateDir, 'ledger.json'), 'utf8')); led.lastFullSync = Date.now() - 48 * 3600e3; fs.writeFileSync(path.join(cfg.stateDir, 'ledger.json'), JSON.stringify(led));
  await syncDrive(cfg, drive, {}); assert.equal(listings, 5, 'a due full reconcile lists even when the feed is quiet');
  const dry = await syncDrive(cfg, drive, { dryRun: true }); assert.ok(dry.unchanged, 'dry run may skip but never stores a token');
});

test('Drive client changes feed: start token, pagination, change detection', async () => {
  const urls = [], pages = [{ nextPageToken: 'p2', changes: [] }, { newStartPageToken: 'NEW', changes: [{ fileId: 'a' }] }];
  const c = new DriveClient({ token: async () => 't', sleep: async () => {}, fetchImpl: async u => { urls.push(String(u)); return String(u).includes('startPageToken') ? Response.json({ startPageToken: 'S1' }) : Response.json(pages.shift()); } });
  assert.equal(await c.startPageToken(), 'S1');
  assert.deepEqual(await c.changesSince('S1'), { changed: true, newToken: 'NEW' });
  assert.ok(urls.some(u => u.includes('pageToken=p2')) && urls.every(u => !u.includes('trashed')));
});

test('extra photos: found by name, recorded outside git, processed and approved one by one, shown on the product page only with an approved main photo', { skip: !hasPil }, async () => {
  const { cfg, src } = world();
  execFileSync('python3', ['-c', `from PIL import Image, ImageDraw
for n,f in [('acme__one__2.png','PNG'),('acme__one__3.jpg','JPEG'),('acme__one__4.webp','WEBP'),('acme__zzz__2.png','PNG'),('acme__two__2.png','PNG')]:
    im=Image.new('RGB',(321,123),'white'); ImageDraw.Draw(im).rectangle([60,20,260,100],fill=(90,90,200)); im.save('${src}/'+n,f)
open('${src}/acme__one__5.png','wb').write(b'<html>nope</html>')`]);
  for (const [n, e] of [['acme__one__2.png', 'png'], ['acme__one__3.jpg', 'jpg'], ['acme__one__4.webp', 'webp']]) assert.deepEqual(imageSize(fs.readFileSync(path.join(src, n)), e), { w: 321, h: 123 }, n);
  const r = scanExtras(cfg); assert.deepEqual(Object.keys(r.add).sort(), ['SKU-ONE.g2', 'SKU-ONE.g3', 'SKU-ONE.g4']);
  assert.deepEqual(Object.fromEntries(r.skipped), { 'acme__one__5.png': 'content_type_mismatch', 'acme__two__2.png': 'parent_photo_held_back', 'acme__zzz__2.png': 'no_matching_product' });
  assert.equal(r.add['SKU-ONE.g2'].publish, true); assert.match(r.add['SKU-ONE.g2'].alt, /photo 2$/);
  assert.equal(Object.keys(loadCatalogue(cfg).items).filter(k => k.includes('.g')).length, 0, 'nothing is recorded until --write');
  writeExtras(cfg, r.add); assert.equal(scanExtras(cfg).changed.length, 0, 'a second scan finds nothing new');
  assert.equal(loadCatalogue(cfg).items['SKU-ONE.g2'].parent, 'SKU-ONE');
  const base = JSON.parse(fs.readFileSync(cfg.catalogueFile, 'utf8')); assert.ok(!Object.keys(base.items).some(k => k.includes('.g')), 'the committed catalogue is never edited');
  const c = await processAll(cfg, {}); assert.equal(c.processed, 5, 'SKU-ONE, SKU-THREE and three extras'); assert.equal(c.failed, 0);
  assert.equal(approve(cfg, { sku: 'SKU-ONE.g2', by: 'Tester' }), 1, 'an extra is approved by its own id');
  const p0 = await publish(cfg, {}); assert.equal(p0.skus, 1); assert.equal(p0.extra_photos, 1); assert.equal(p0.without_approved_photo, 4, 'extras are not counted as products without a photo');
  const pubDir = cfg.publishedDir, mf = JSON.parse(fs.readFileSync(path.join(pubDir, 'manifest.json'), 'utf8'));
  assert.ok(mf.i['SKU-ONE.g2'] && !mf.i['SKU-ONE'] && !mf.i['SKU-ONE.g3'], 'only the approved extra is listed');
  assert.deepEqual(productGallery('SKU-ONE', path.join(pubDir, 'manifest.json')), [], 'no gallery while the main photo is not live');
  approve(cfg, { sku: 'SKU-ONE', by: 'Tester' }); approve(cfg, { sku: 'SKU-ONE.g3', by: 'Tester' }); await publish(cfg, {});
  const mf2 = path.join(pubDir, 'manifest.json'), g = productGallery('SKU-ONE', mf2); assert.deepEqual(g.map(x => x.n), [2, 3]);
  const html = renderProduct({ sku: 'SKU-ONE', name: 'One', kind: 'product', section: 'X' }, [], 'https://example.test', productImage('SKU-ONE', mf2), g);
  assert.equal((html.match(/class="more-shots"/g) || []).length, 1); assert.equal((html.match(/alt="One photo \d"/g) || []).length, 2);
  assert.ok(!renderProduct({ sku: 'SKU-ONE', name: 'One', kind: 'product', section: 'X' }, [], 'https://example.test', null, []).includes('more-shots'));
});

test('Drive uploads: product-id names, new products, extras, replacements wait for accept, unknown names are never mapped', { skip: !hasPil }, async () => {
  const { t, cfg, src } = world({ ASSET_SYNC_ENABLED: 'true', ASSET_DRIVE_AUTH_MODE: 'metadata', ASSET_DRIVE_FOLDER_ID: 'FOLDER12345' });
  const up = path.join(t, 'up'); fs.mkdirSync(up);
  cfg.originalsDir = path.join(t, 'orig'); cfg.stagingDir = path.join(t, 'stg'); cfg.stateDir = path.join(t, 'st'); cfg.quarantineDir = path.join(t, 'q');
  cfg.driveItemsFile = path.join(cfg.stateDir, 'drive-items.json'); cfg.overridesFile = path.join(cfg.stateDir, 'overrides.json'); cfg.extrasFile = path.join(cfg.stateDir, 'extras.json');
  cfg.productsFile = path.join(t, 'products.json');
  fs.writeFileSync(cfg.productsFile, JSON.stringify({ P: ['SKU-ONE', 'SKU-TWO', 'SKU-THREE', 'SRTS-NEW-1'].map(id => ({ id, n: `Product ${id}` })) }));
  execFileSync('python3', ['-c', `from PIL import Image, ImageDraw
def mk(n, fmt, c):
    im = Image.new('RGB', (400, 300), 'white'); ImageDraw.Draw(im).rectangle([100, 80, 299, 219], fill=c); im.save('${up}/' + n, fmt)
mk('new1.jpg', 'JPEG', (10, 80, 160)); mk('three_new.png', 'PNG', (200, 40, 40)); mk('extra.png', 'PNG', (40, 120, 40)); mk('random.png', 'PNG', (5, 5, 5)); mk('held.png', 'PNG', (9, 9, 9)); mk('newextra.png', 'PNG', (90, 10, 90))`]);
  const rd = f => fs.readFileSync(path.join(up, f)), md5 = b => crypto.createHash('md5').update(b).digest('hex');
  const mkf = (id, name, file, by = 'staff@example.test') => ({ id, name, mimeType: 'image/png', md5Checksum: md5(file === 'ONE' ? fs.readFileSync(path.join(src, 'acme__one.png')) : rd(file)), size: '1000', modifiedTime: '2026-12-24T10:00:00Z', lastModifyingUser: { emailAddress: by }, _f: file });
  const list = [mkf('1', 'ACME__ONE.PNG', 'ONE'), mkf('2', 'SRTS-NEW-1__2.png', 'newextra.png'), mkf('3', 'SRTS-NEW-1.JPEG', 'new1.jpg'), mkf('4', 'SKU-THREE.png', 'three_new.png'), mkf('5', 'SKU-ONE__2.png', 'extra.png'), mkf('6', 'random.png', 'random.png'), mkf('7', 'SKU-TWO.png', 'held.png'), mkf('8', 'SKU-ONE.png', 'ONE')];
  const drive = { async *listFiles() { yield* list; }, async download(f, dest) { const b = f._f === 'ONE' ? fs.readFileSync(path.join(src, 'acme__one.png')) : rd(f._f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, b); return { sha256: sha(b), md5: md5(b), bytes: b.length }; } };
  const r1 = await syncDrive(cfg, drive, { full: true }), led = () => JSON.parse(fs.readFileSync(path.join(cfg.stateDir, 'ledger.json'), 'utf8')).drive;
  assert.equal(led()['1'].status, 'SYNCED'); assert.ok(fs.existsSync(path.join(cfg.originalsDir, 'acme__one.png')), 'name is matched case-insensitively');
  assert.equal(led()['3'].status, 'RECORDED'); assert.equal(led()['3'].itemId, 'SRTS-NEW-1'); assert.ok(fs.existsSync(path.join(cfg.originalsDir, 'srts-new-1.jpg')), '.JPEG is stored as .jpg');
  assert.equal(led()['2'].status, 'RECORDED', 'main photos are mapped before extras even if Drive lists extras first');
  assert.equal(led()['5'].status, 'RECORDED'); assert.equal(led()['5'].itemId, 'SKU-ONE.g2');
  assert.equal(led()['8'].status, 'SAME_AS_CURRENT', 'the same picture under the product id is not a change');
  assert.equal(led()['6'].reason, 'name_is_not_a_product_id'); assert.equal(led()['7'].reason, 'held_back_product');
  assert.equal(led()['4'].status, 'CHECKSUM_MISMATCH'); assert.equal(led()['4'].reason, 'replacement_waiting_for_accept'); assert.ok(!fs.existsSync(path.join(cfg.originalsDir, 'sku-three.png')), 'a replacement never reaches originals before it is accepted');
  assert.ok(fs.readdirSync(cfg.quarantineDir).some(n => n.startsWith('4.')));
  let c = loadCatalogue(cfg).items; assert.ok(c['SRTS-NEW-1'] && c['SKU-ONE.g2']); assert.equal(c['SRTS-NEW-1'].alt, 'Product SRTS-NEW-1'); assert.deepEqual(c['SRTS-NEW-1'].flags, ['drive_upload_confirm_source_rights']); assert.equal(c['SRTS-NEW-1'].w, 400);
  assert.equal(c['SKU-THREE'].file, 'acme__three.png', 'the verified catalogue entry is untouched');
  await syncDrive(cfg, drive, { full: true }); assert.equal(led()['2'].status, 'RECORDED', 'a recorded extra stays recorded on the next pass'); assert.ok(loadCatalogue(cfg).items['SRTS-NEW-1.g2']);
  assert.throws(() => acceptReplacements(cfg, { sku: 'SKU-THREE', by: '' }), /--by/); assert.throws(() => acceptReplacements(cfg, { by: 'Tester' }), /which product/);
  assert.deepEqual(acceptReplacements(cfg, { sku: 'SKU-ONE', by: 'Tester' }).accepted, [], 'nothing waiting for that product');
  const ac = acceptReplacements(cfg, { sku: 'SKU-THREE', by: 'Tester' }); assert.deepEqual(ac.accepted, ['SKU-THREE']);
  assert.ok(fs.existsSync(path.join(cfg.originalsDir, 'sku-three.png'))); c = loadCatalogue(cfg).items; assert.equal(c['SKU-THREE'].file, 'sku-three.png'); assert.equal(c['SKU-THREE'].sha256, sha(rd('three_new.png'))); assert.equal(c['SKU-THREE'].replaced.by, 'Tester');
  assert.equal(JSON.parse(fs.readFileSync(cfg.overridesFile, 'utf8')).items['SKU-THREE'].previous_sha256, sha(fs.readFileSync(path.join(src, 'acme__three.png'))));
  assert.equal(led()['4'].status, 'ACCEPTED'); const r3 = await syncDrive(cfg, drive, { full: true }); assert.equal(r3.downloaded, 0, 'accepted and unchanged files are not downloaded again');
  const pr = await processAll(cfg, { source: cfg.originalsDir }); assert.equal(pr.failed, 0); assert.ok(pr.processed >= 4, 'new, replaced and extra photos are processed');
  const lg = JSON.parse(fs.readFileSync(path.join(cfg.stateDir, 'ledger.json'), 'utf8')).items;
  assert.ok(['SRTS-NEW-1', 'SKU-ONE.g2', 'SRTS-NEW-1.g2', 'SKU-THREE'].every(k => lg[k].flags.includes('drive_upload_confirm_source_rights')), 'Drive uploads carry the confirm-source-rights flag into review');
  approve(cfg, { allReviewed: true, by: 'Tester' }); const apd = () => JSON.parse(fs.readFileSync(cfg.approvalsFile, 'utf8')).items;
  assert.ok(!apd()['SRTS-NEW-1'] && !apd()['SKU-ONE.g2'] && !apd()['SRTS-NEW-1.g2'], 'bulk approval never takes Drive uploads or extras');
  assert.equal(approve(cfg, { sku: 'SRTS-NEW-1', by: 'Tester' }), 1, 'a flagged photo can still be approved deliberately, one at a time');
  assert.equal(approve(cfg, { sku: 'SKU-THREE', by: 'Tester' }), 1);
  const pub = await publish(cfg, {}); assert.equal(pub.skus, 2, 'only what a person approved is published');
});

test('website image route and product pages read the published folder first and fall back to the bundled copy', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-')), pub = path.join(t, 'pub'), bun = path.join(t, 'bun');
  fs.mkdirSync(path.join(pub, 'files'), { recursive: true }); fs.mkdirSync(bun);
  fs.writeFileSync(path.join(bun, 'old.png'), Buffer.from('bundled')); fs.writeFileSync(path.join(bun, 'manifest.json'), '{"v":1,"i":{"B":["old.png",1,1,"abcd1234"]}}'); fs.writeFileSync(path.join(pub, 'files', 'new.webp'), Buffer.from('published')); fs.writeFileSync(path.join(pub, 'manifest.json'), '{"v":2,"i":{"S":["new.webp",640,640,"abcd1234"],"T":["old.png",1,1,"abcd1234"]},"base":"/assets/store/product-images/"}');
  let h; mountProductImages({ get: (_p, fn) => { h = fn; } }, bun, () => pub);
  const call = name => { const r = { set() { return this; }, send(b) { this.body = String(b); } }; let nx = false; h({ params: { name } }, r, () => { nx = true; }); return { r, nx }; };
  assert.equal(call('new.webp').r.body, 'published'); assert.equal(call('old.png').r.body, 'bundled'); fs.writeFileSync(path.join(bun, 'unlisted.png'), 'z'); assert.equal(call('unlisted.png').nx, true, 'a bundled file the active manifest does not name is not served'); assert.match(call('manifest.json').r.body, /"v":2/); assert.equal(call('nope.webp').nx, true);
  assert.equal(productImage('S', path.join(pub, 'manifest.json')).url.split('?')[0], '/assets/store/product-images/new.webp');
  mountProductImages({ get: (_p, fn) => { h = fn; } }, bun, () => undefined); assert.match(call('manifest.json').r.body, /"v":1/, 'without the variable nothing changes');
});

test('service Drive primary and gallery require named approval and preserve scenes despite product auto-approval settings', { skip: !hasPil }, async t => {
  const { cfg, src, t: root } = world({ ASSET_AUTO_PUBLISH: 'true', ASSET_VARIANT_SIZES: '128,320' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  cfg.productsFile = path.join(root, 'products.json');
  fs.writeFileSync(cfg.productsFile, JSON.stringify({ P: [], S: [{ id: 'SV-NET-001', n: 'Site survey' }] }));
  const a = fs.readFileSync(path.join(src, 'acme__one.png')), b = fs.readFileSync(path.join(src, 'acme__three.png'));
  const f = (id, name, bytes) => ({ id, name, mimeType: 'image/png', size: bytes.length, md5Checksum: crypto.createHash('md5').update(bytes).digest('hex'), bytes });
  const drive = { async *listFiles() { yield f('variant', 'SV-NET-001__2.png', b); yield f('unknown', 'SV-NET-999.png', a); yield f('primary', 'SV-NET-001.png', a); },
    async download(file, dest) { fs.writeFileSync(dest, file.bytes); return { bytes: file.bytes.length, sha256: sha(file.bytes) }; } };
  const sync = await syncDrive(cfg, drive, { full: true }); assert.equal(sync.downloaded, 2); assert.equal(sync.unmapped, 1);
  const cat = loadCatalogue(cfg); assert.equal(cat.items['SV-NET-001'].alt, 'Site survey'); assert.equal(cat.items['SV-NET-001.g2'].parent, 'SV-NET-001');
  for (const id of ['SV-NET-001','SV-NET-001.g2']) {
    await processAll(cfg, { sku: id });
    const e = loadLedger(cfg).items[id]; assert.equal(e.provider, 'none'); assert.equal(e.status, 'PENDING_APPROVAL'); assert.equal(e.outputs.find(o=>o.role==='master').w, 400, 'whole scene, no product crop');
  }
  await publish(cfg); let m = JSON.parse(fs.readFileSync(path.join(cfg.publishedDir,'manifest.json'))); assert.ok(!m.i['SV-NET-001']); assert.ok(!m.i['SV-NET-001.g2']);
  approve(cfg,{ sku:'SV-NET-001',by:'Reviewer A' }); approve(cfg,{ sku:'SV-NET-001.g2',by:'Reviewer A' }); await publish(cfg);
  m = JSON.parse(fs.readFileSync(path.join(cfg.publishedDir,'manifest.json'))); assert.ok(m.i['SV-NET-001']); assert.ok(m.i['SV-NET-001.g2']); assert.equal(m.s['SV-NET-001'].length,2);
});

test('unchanged legacy service rejections are retried, all 31 service IDs and variants map, dry run plans both', { skip: !hasPil }, async t => {
  const { cfg, src, t: root } = world();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const services = JSON.parse(fs.readFileSync(new URL('../db/catalogue.json', import.meta.url))).S;
  assert.equal(services.length, 31);
  cfg.productsFile = path.join(root, 'products.json');
  fs.writeFileSync(cfg.productsFile, JSON.stringify({ P: [], S: services }));
  const bytes = fs.readFileSync(path.join(src, 'acme__one.png')), md5Checksum = crypto.createHash('md5').update(bytes).digest('hex');
  const files = services.flatMap(({ id }) => [id + '__2.png', id + '.png']).map((name, i) => ({ id: String(i), name, mimeType: 'image/png', size: bytes.length, md5Checksum }));
  const unknown = { ...files[0], id: 'unknown', name: 'SV-NOT-IN-CATALOGUE.png' };
  const identicalServiceCopy = { ...files[1], id: 'zz-identical-copy', name: files[1].name.toUpperCase() };
  const l = loadLedger(cfg);
  l.catalogueFingerprint = sha(Buffer.concat([fs.readFileSync(cfg.productsFile), fs.readFileSync(cfg.catalogueFile)]));
  l.servicePhotoSchema = 2; l.duplicateSchema = 1; l.changeToken = 'unchanged'; l.lastFullSync = Date.now();
  l.drive = Object.fromEntries(files.map(f => [f.id, { name: f.name.toLowerCase(), status: 'UNMAPPED', reason: 'name_is_not_a_product_id', md5: md5Checksum }]));
  fs.mkdirSync(cfg.stateDir, { recursive: true }); const ledgerFile = path.join(cfg.stateDir,'ledger.json'); fs.writeFileSync(ledgerFile, JSON.stringify(l));
  const before = fs.readFileSync(ledgerFile, 'utf8'); let listings = 0, downloads = 0;
  const drive = { async startPageToken() { return 'token'; }, async changesSince() { return { changed: false, newToken: 'token' }; },
    async *listFiles() { listings++; yield identicalServiceCopy; yield* files; yield unknown; }, async download(_file, dest) { downloads++; fs.writeFileSync(dest, bytes); return { bytes: bytes.length, sha256: sha(bytes) }; } };
  const plan = await syncDrive(cfg, drive, { dryRun: true });
  assert.equal(plan.downloaded, 62); assert.equal(plan.unmapped, 1); assert.equal(plan.duplicates, 1); assert.equal(downloads, 0); assert.equal(fs.readFileSync(ledgerFile,'utf8'), before);
  const result = await syncDrive(cfg, drive);
  assert.equal(listings, 2, 'the unchanged changes feed cannot hide recognized legacy rejects'); assert.equal(result.downloaded, 62); assert.equal(result.unmapped, 1);
  const cat = loadCatalogue(cfg), led = loadLedger(cfg);
  for (const { id } of services) { assert.ok(cat.items[id]); assert.equal(cat.items[id+'.g2'].parent,id); }
  assert.equal(led.drive.unknown.reason, 'name_is_not_a_service_id'); assert.equal(led.servicePhotoSchema, 2); assert.equal(led.duplicateSchema, 1);
  assert.equal(led.drive['zz-identical-copy'].status, 'DUPLICATE_IDENTICAL');
  assert.ok(files.every(f => led.drive[f.id].status === 'RECORDED'));
  const next = await syncDrive(cfg, drive); assert.equal(next.unchanged, true); assert.equal(downloads, 62);
});

test('49-megapixel product source is processed into review-sized variants without modifying or approving the original', { skip: !hasPil }, async t => {
  const { cfg, src, cat, t: root } = world({ ASSET_BG_PROVIDER: 'none' });
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file = path.join(src,'acme__one.png');
  execFileSync('python3',['-c','from PIL import Image,ImageDraw; import sys; im=Image.new("RGB",(7000,7000),"white"); ImageDraw.Draw(im).rectangle((1000,2500,6000,4500),fill="#364050"); im.save(sys.argv[1])',file]);
  const hash=sha(fs.readFileSync(file));
  Object.assign(cat.items['SKU-ONE'],{w:7000,h:7000,sha256:hash});
  fs.writeFileSync(cfg.catalogueFile,JSON.stringify(cat));
  const p=await processAll(cfg,{sku:'SKU-ONE'}); assert.equal(p.processed,1); assert.equal(p.failed,0);
  const e=loadLedger(cfg).items['SKU-ONE']; assert.equal(e.status,'PENDING_APPROVAL'); assert.ok(e.flags.includes('large_source_working_copy_scaled'));
  assert.ok(e.outputs.some(o=>o.role==='webp'&&o.size===1280));
  assert.equal(sha(fs.readFileSync(file)),hash); assert.deepEqual(loadApprovals(cfg).items,{});
});
