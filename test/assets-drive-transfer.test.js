// Regression for separate Docker bind mounts: verified transfers must work across mounts without exposing partial files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../assets-worker/config.js';
import { moveVerifiedFile, sha256 } from '../assets-worker/fsutil.js';
import { syncDrive } from '../assets-worker/sync.js';
import { loadLedger, loadApprovals } from '../assets-worker/state.js';
import { loadCatalogue } from '../assets-worker/catalogue.js';
import { acceptReplacements, rejectReplacement } from '../assets-worker/accept.js';

function temp(t, root = os.tmpdir()) {
  const dir = fs.mkdtempSync(path.join(root, 'assets-drive-transfer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const exdev = () => Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
function simulateEXDEV(t, sourceDir) {
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (src, dest) => {
    if (path.dirname(src) === sourceDir && path.dirname(dest) !== sourceDir) throw exdev();
    return rename(src, dest);
  });
}

test('verified move: ordinary same-filesystem rename replaces the old file', t => {
  const dir = temp(t), src = path.join(dir, 'source'), dest = path.join(dir, 'destination');
  fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'old');
  moveVerifiedFile(src, dest);
  assert.equal(fs.readFileSync(dest, 'utf8'), 'new');
  assert.equal(fs.existsSync(src), false);
  assert.deepEqual(fs.readdirSync(dir), ['destination']);
});

test('verified move: EXDEV fallback copies checked bytes and only then removes the source', t => {
  const dir = temp(t), stage = path.join(dir, 'stage'), orig = path.join(dir, 'originals');
  fs.mkdirSync(stage); fs.mkdirSync(orig);
  const src = path.join(stage, 'incoming'), dest = path.join(orig, 'photo.png');
  const b = Buffer.from('checked image bytes');
  fs.writeFileSync(src, b); fs.writeFileSync(dest, 'prior');
  simulateEXDEV(t, stage);
  moveVerifiedFile(src, dest);
  assert.equal(sha256(fs.readFileSync(dest)), sha256(b));
  assert.equal(fs.existsSync(src), false);
  assert.deepEqual(fs.readdirSync(orig), ['photo.png']);
});

test('verified move: failed copy keeps the source and previous destination intact', t => {
  const dir = temp(t), stage = path.join(dir, 'stage'), orig = path.join(dir, 'originals');
  fs.mkdirSync(stage); fs.mkdirSync(orig);
  const src = path.join(stage, 'incoming'), dest = path.join(orig, 'photo.png');
  fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'old');
  simulateEXDEV(t, stage);
  t.mock.method(fs, 'copyFileSync', (_src, partial) => {
    fs.writeFileSync(partial, 'partial');
    throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
  });
  assert.throws(() => moveVerifiedFile(src, dest), { code: 'ENOSPC' });
  assert.equal(fs.readFileSync(src, 'utf8'), 'new');
  assert.equal(fs.readFileSync(dest, 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(orig), ['photo.png'], 'partial copy must be cleaned up');
});

test('verified move: failed final rename leaves old destination and source intact', t => {
  const dir = temp(t), stage = path.join(dir, 'stage'), orig = path.join(dir, 'originals');
  fs.mkdirSync(stage); fs.mkdirSync(orig);
  const src = path.join(stage, 'incoming'), dest = path.join(orig, 'photo.png');
  fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'old');
  t.mock.method(fs, 'renameSync', (a, b) => {
    assert.equal(b, dest);
    if (a === src) throw exdev();
    throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
  });
  assert.throws(() => moveVerifiedFile(src, dest), { code: 'EACCES' });
  assert.equal(fs.readFileSync(src, 'utf8'), 'new');
  assert.equal(fs.readFileSync(dest, 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(orig), ['photo.png']);
});

test('verified move: other rename errors are propagated, not silently copied', t => {
  const dir = temp(t), src = path.join(dir, 'source'), dest = path.join(dir, 'destination');
  fs.writeFileSync(src, 'new');
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('permission denied'), { code: 'EACCES' }); });
  const copy = t.mock.method(fs, 'copyFileSync');
  assert.throws(() => moveVerifiedFile(src, dest), { code: 'EACCES' });
  assert.equal(copy.mock.callCount(), 0);
  assert.equal(fs.readFileSync(src, 'utf8'), 'new');
  assert.equal(fs.existsSync(dest), false);
});

const red = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
const green = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkaGBgYGBgYmBgYGBgAAAGKgCE5tEtPAAAAABJRU5ErkJggg==', 'base64');
const blue = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkYPjPwMDAxMDAwMDAAAALHwEDmIWXfgAAAABJRU5ErkJggg==', 'base64');

function fixture(t, destinationRoot = os.tmpdir()) {
  const root = temp(t), dst = temp(t, destinationRoot), originalsDir = path.join(dst, 'originals'), quarantineDir = path.join(dst, 'quarantine');
  fs.mkdirSync(originalsDir); fs.mkdirSync(quarantineDir);
  const productsFile = path.join(root, 'products.json'), catalogueFile = path.join(root, 'catalogue.json');
  const { cfg, errors } = loadConfig({
    ASSET_DATA_DIR: root, ASSET_ORIGINALS_DIR: originalsDir, ASSET_QUARANTINE_DIR: quarantineDir,
    ASSET_PRODUCTS_FILE: productsFile, ASSET_CATALOGUE_FILE: catalogueFile, ASSET_MIN_FREE_MB: '16'
  });
  assert.deepEqual(errors, []);
  const entry = (file, bytes) => ({ file, sha256: sha256(bytes), w: 2, h: 2, publish: true, flags: [] });
  fs.writeFileSync(productsFile, JSON.stringify({ P: ['SKU-EXISTING', 'SKU-REPLACE', 'SKU-NEW', 'SKU-BAD'].map(id => ({ id, n: id })) }));
  fs.writeFileSync(catalogueFile, JSON.stringify({ items: {
    'SKU-EXISTING': entry('sku-existing.png', red),
    'SKU-REPLACE': entry('sku-replace.png', green)
  } }));
  fs.writeFileSync(path.join(originalsDir, 'sku-replace.png'), green);
  fs.mkdirSync(cfg.stagingDir); fs.mkdirSync(cfg.publishedDir);
  const manifest = path.join(cfg.publishedDir, 'manifest.json');
  fs.writeFileSync(manifest, 'existing release stays intact');
  const item = (id, name, bytes) => ({ id, name, mimeType: 'image/png', size: String(bytes.length), md5Checksum: crypto.createHash('md5').update(bytes).digest('hex'), bytes });
  const list = [
    item('existing', 'sku-existing.png', red),
    item('replacement', 'sku-replace.png', blue),
    item('new', 'sku-new.png', green),
    item('invalid', 'sku-bad.png', Buffer.from('not an image'))
  ];
  const drive = {
    async *listFiles() { yield* list; },
    async download(f, dest) { fs.writeFileSync(dest, f.bytes); return { bytes: f.bytes.length, sha256: sha256(f.bytes), md5: f.md5Checksum }; }
  };
  return { cfg, drive, manifest };
}

async function verifySync({ cfg, drive, manifest }) {
  const result = await syncDrive(cfg, drive, { full: true });
  assert.equal(result.failed, 0);
  assert.equal(result.downloaded, 2);
  assert.equal(result.quarantined, 2);
  const { drive: ledger } = loadLedger(cfg);
  assert.equal(ledger.existing.status, 'SYNCED');
  assert.equal(ledger.new.status, 'RECORDED');
  assert.equal(ledger.replacement.status, 'CHECKSUM_MISMATCH');
  assert.equal(ledger.replacement.reason, 'replacement_waiting_for_accept');
  assert.equal(ledger.invalid.status, 'QUARANTINED');
  assert.deepEqual(fs.readFileSync(path.join(cfg.originalsDir, 'sku-existing.png')), red);
  assert.deepEqual(fs.readFileSync(path.join(cfg.originalsDir, 'sku-new.png')), green);
  assert.deepEqual(fs.readFileSync(path.join(cfg.originalsDir, 'sku-replace.png')), green, 'prior original cannot be silently overwritten');
  assert.deepEqual(fs.readFileSync(path.join(cfg.quarantineDir, ledger.replacement.quarantined)), blue);
  assert.equal(fs.existsSync(path.join(cfg.originalsDir, 'sku-bad.png')), false);
  assert.equal(loadCatalogue(cfg).items['SKU-NEW'].sha256, sha256(green));
  assert.ok(loadCatalogue(cfg).items['SKU-NEW'].flags.includes('drive_upload_confirm_source_rights'));
  assert.deepEqual(loadApprovals(cfg).items, {});
  assert.equal(fs.readFileSync(manifest, 'utf8'), 'existing release stays intact');
  assert.deepEqual(fs.readdirSync(cfg.stagingDir), [], 'successful transfers remove staging copies');
  const accepted = acceptReplacements(cfg, { sku: 'SKU-REPLACE', by: 'Test Reviewer' });
  assert.deepEqual(accepted.accepted, ['SKU-REPLACE']);
  assert.deepEqual(fs.readFileSync(path.join(cfg.originalsDir, 'sku-replace.png')), blue);
  assert.deepEqual(loadApprovals(cfg).items, {}, 'acceptance is never approval');
  assert.equal(fs.readFileSync(manifest, 'utf8'), 'existing release stays intact');
}

test('Drive sync: EXDEV at every staging transfer preserves originals, quarantine and approvals', async t => {
  const world = fixture(t);
  simulateEXDEV(t, world.cfg.stagingDir);
  await verifySync(world);
});

test('Drive sync: failed quarantine transfer records the real error and preserves the downloaded file', async t => {
  const world = fixture(t), { cfg, drive, manifest } = world;
  simulateEXDEV(t, cfg.stagingDir);
  const copy = fs.copyFileSync;
  t.mock.method(fs, 'copyFileSync', (src, dst, flags) => {
    if (path.basename(src) === 'incoming.replacement') throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
    return copy(src, dst, flags);
  });
  const logs = [];
  t.mock.method(console, 'log', line => logs.push(JSON.parse(line)));
  const result = await syncDrive(cfg, drive, { full: true });
  assert.equal(result.failed, 1);
  assert.equal(result.quarantined, 1, 'only a completed quarantine transfer is counted');
  const entry = loadLedger(cfg).drive.replacement;
  assert.equal(entry.status, 'FAILED');
  assert.equal(entry.reason, 'ENOSPC');
  assert.ok(logs.some(l => l.msg === 'download failed' && l.phase === 'verify_or_place' && l.code === 'ENOSPC' && l.error === 'no space'));
  assert.deepEqual(fs.readFileSync(path.join(cfg.originalsDir, 'sku-replace.png')), green);
  assert.deepEqual(fs.readFileSync(path.join(cfg.stagingDir, 'incoming.replacement')), blue);
  assert.equal(fs.readFileSync(manifest, 'utf8'), 'existing release stays intact');
});

// /dev/shm is a separate mount on typical Linux and Docker hosts. Skip on other platforms
// or when the test environment lacks a suitable mount, while the simulated regression still runs.
test('Drive sync: actual distinct Linux mounts, including quarantine and replacement', async t => {
  const other = process.env.ASSET_TEST_TRANSFER_ROOT || '/dev/shm';
  try { fs.accessSync(other, fs.constants.W_OK); }
  catch { return t.skip('no writable second mount'); }
  const world = fixture(t, other), probe = path.join(world.cfg.stagingDir, 'probe'), dest = path.join(world.cfg.originalsDir, 'probe');
  fs.writeFileSync(probe, 'probe');
  try {
    fs.renameSync(probe, dest);
    return t.skip('second directory is not a separate mount');
  } catch (e) {
    assert.equal(e.code, 'EXDEV', 'the test must reproduce the production error');
  } finally {
    fs.rmSync(probe, { force: true }); fs.rmSync(dest, { force: true });
  }
  await verifySync(world);
});

test('unchanged Drive files rejected by an older catalogue are rechecked when the product catalogue is updated', async t => {
  const { cfg, drive } = fixture(t);
  const ids = ['SRTS-SF-SOP-ENDPOINT', 'SRTS-SF-SOP-FW-STANDARD'];
  const files = ids.map((id, i) => ({ id: 'sop' + i, name: id.toLowerCase() + '.png', mimeType: 'image/png', size: String(red.length), md5Checksum: crypto.createHash('md5').update(red).digest('hex'), bytes: red }));
  let listings = 0;
  drive.listFiles = async function* () { listings++; yield* files; };
  drive.startPageToken = async () => 'token';
  drive.changesSince = async () => ({ changed: false, newToken: 'token' });
  await syncDrive(cfg, drive);
  assert.equal(loadLedger(cfg).drive.sop0.reason, 'name_is_not_a_product_id');
  await syncDrive(cfg, drive); assert.equal(listings, 1);
  const p = JSON.parse(fs.readFileSync(cfg.productsFile, 'utf8')); p.P.push(...ids.map(id => ({ id, n: id }))); fs.writeFileSync(cfg.productsFile, JSON.stringify(p));
  await syncDrive(cfg, drive); assert.equal(listings, 2, 'a new catalogue must cause full reconciliation without a Drive change');
  assert.equal(loadLedger(cfg).drive.sop0.status, 'RECORDED'); assert.equal(loadLedger(cfg).drive.sop1.status, 'RECORDED');
  assert.deepEqual(loadApprovals(cfg).items, {});
});
test('a renamed upload with unchanged bytes is remapped and a removed pending replacement can no longer be accepted', async t => {
  const { cfg, drive } = fixture(t);
  const f = { id: 'r', name: 'SKU-REPLACE.png', mimeType: 'image/png', bytes: blue, size: String(blue.length), md5Checksum: crypto.createHash('md5').update(blue).digest('hex') };
  let files = [f]; drive.listFiles = async function* () { yield* files; };
  await syncDrive(cfg, drive, { full: true }); assert.equal(loadLedger(cfg).drive.r.status, 'CHECKSUM_MISMATCH');
  f.name = 'SKU-EXISTING__2.png'; await syncDrive(cfg, drive, { full: true }); assert.equal(loadLedger(cfg).drive.r.itemId, 'SKU-EXISTING.g2');
  f.name = 'SKU-REPLACE.png'; await syncDrive(cfg, drive, { full: true }); assert.equal(loadLedger(cfg).drive.r.status, 'CHECKSUM_MISMATCH');
  files = []; await syncDrive(cfg, drive, { full: true }); assert.equal(loadLedger(cfg).drive.r.status, 'SOURCE_REMOVED');
  assert.deepEqual(acceptReplacements(cfg, { sku: 'SKU-REPLACE', by: 'Reviewer' }).accepted, []);
});
test('accepting one gallery replacement preserves all other approvals and requires a new review', async t => {
  const { cfg, drive } = fixture(t);
  const f = (id, bytes, name = 'SKU-EXISTING__2.png') => ({ id, name, mimeType: 'image/png', bytes, size: String(bytes.length), md5Checksum: crypto.createHash('md5').update(bytes).digest('hex') });
  let files = [f('g', green)]; drive.listFiles = async function* () { yield* files; };
  await syncDrive(cfg, drive, { full: true });
  assert.equal(loadCatalogue(cfg).items['SKU-EXISTING.g2'].sha256, sha256(green));
  files = [f('g', blue)]; await syncDrive(cfg, drive, { full: true });
  const pending = loadLedger(cfg).drive.g; assert.equal(pending.status, 'CHECKSUM_MISMATCH');
  assert.deepEqual(acceptReplacements(cfg, { sku: 'SKU-EXISTING.g2', by: 'Reviewer', fp: pending.got.slice(0,16) }).accepted, ['SKU-EXISTING.g2']);
  assert.equal(loadCatalogue(cfg).items['SKU-EXISTING.g2'].sha256, sha256(blue)); assert.ok(loadCatalogue(cfg).items['SKU-EXISTING.g2'].flags.includes('drive_upload_confirm_source_rights'));
  assert.deepEqual(loadApprovals(cfg).items, {});
});

test('Drive sync ignores verified identical duplicates and holds conflicting names without modifying the existing release', async t => {
  const { cfg, drive, manifest } = fixture(t);
  const originalList = []; for await (const f of drive.listFiles()) originalList.push(f);
  await syncDrive(cfg, drive, { full: true });
  const item = originalList.find(f => f.id === 'existing');
  const copy = { ...item, id: 'aaa-copy', name: item.name.toUpperCase(), sha256Checksum: sha256(item.bytes) };
  const canonical = { ...item, sha256Checksum: sha256(item.bytes) };
  drive.listFiles = async function* () { yield copy; yield canonical; yield canonical; yield* originalList.filter(f=>f.id !== 'existing'); };
  const second = await syncDrive(cfg, drive, {full:true});
  assert.equal(second.duplicates, 1);
  assert.equal(loadLedger(cfg).drive['aaa-copy'].status, 'DUPLICATE_IDENTICAL');
  assert.equal(loadLedger(cfg).drive['aaa-copy'].canonicalId, 'existing');
  assert.equal(loadLedger(cfg).drive.existing.status, 'SYNCED');
  const conflict = { ...copy, bytes: blue, size: String(blue.length), sha256Checksum: sha256(blue), md5Checksum: crypto.createHash('md5').update(blue).digest('hex') };
  drive.listFiles = async function* () { yield conflict; yield canonical; };
  const third = await syncDrive(cfg, drive, {full:true});
  assert.equal(third.duplicates, 2); assert.equal(third.downloaded, 0);
  assert.equal(loadLedger(cfg).drive.existing.status, 'DUPLICATE_NAME');
  assert.equal(loadLedger(cfg).drive['aaa-copy'].status, 'DUPLICATE_NAME');
  assert.deepEqual(fs.readFileSync(path.join(cfg.originalsDir,'sku-existing.png')),red);
  assert.deepEqual(loadApprovals(cfg).items,{});
  assert.equal(fs.readFileSync(manifest,'utf8'),'existing release stays intact');
  drive.listFiles = async function* () { yield canonical; };
  await syncDrive(cfg, drive, {full:true});
  assert.equal(loadLedger(cfg).drive['aaa-copy'].status, 'SOURCE_REMOVED');
  assert.equal(loadLedger(cfg).drive.existing.status, 'SYNCED');
});

test('Drive sync never re-queues rejected bytes, even under a new file ID; changed bytes become a fresh candidate', async t => {
  const { cfg, drive, manifest }=fixture(t);
  const files=[]; for await(const f of drive.listFiles())files.push(f);
  const original=files.find(f=>f.id==='replacement'), sku='SKU-REPLACE', fp=sha256(blue).slice(0,16);
  await syncDrive(cfg,drive,{full:true});
  const before=loadLedger(cfg).drive.replacement, quarantine=path.join(cfg.quarantineDir,before.quarantined), orig=path.join(cfg.originalsDir,'sku-replace.png');
  assert.equal(rejectReplacement(cfg,{sku,by:'Reviewer A',fp}).ok,true);
  assert.deepEqual(fs.readFileSync(quarantine),blue);
  const download=drive.download; let replacementDownloads=0;
  drive.download=async(f,dest)=>{if(f.name==='sku-replace.png')replacementDownloads++;return download(f,dest);};
  await syncDrive(cfg,drive,{full:true}); assert.equal(replacementDownloads,0);
  assert.equal(loadLedger(cfg).drive.replacement.status,'REPLACEMENT_REJECTED');
  // A reuploaded copy with a different Drive ID is checked by verified content.
  const other={...original,id:'replacement-copy'};
  drive.listFiles=async function*(){yield* files.filter(f=>f.id!=='replacement');yield other;};
  await syncDrive(cfg,drive,{full:true});
  assert.equal(loadLedger(cfg).drive['replacement-copy'].status,'REPLACEMENT_REJECTED');
  assert.deepEqual(fs.readFileSync(orig),green); assert.deepEqual(fs.readFileSync(quarantine),blue);
  const history=loadLedger(cfg).rejectedReplacements[sku+':'+sha256(blue)]; assert.equal(history.by,'Reviewer A');
  const changed={...other,bytes:red,size:String(red.length),md5Checksum:crypto.createHash('md5').update(red).digest('hex')};
  drive.listFiles=async function*(){yield* files.filter(f=>f.id!=='replacement');yield changed;};
  await syncDrive(cfg,drive,{full:true});
  assert.equal(loadLedger(cfg).drive['replacement-copy'].status,'CHECKSUM_MISMATCH');
  assert.equal(loadLedger(cfg).drive['replacement-copy'].got,sha256(red));
  assert.equal(rejectReplacement(cfg,{sku,by:'Reviewer A',fp}).ok,false,'stale fingerprint cannot reject corrected upload');
  assert.deepEqual(fs.readFileSync(orig),green); assert.equal(fs.readFileSync(manifest,'utf8'),'existing release stays intact');
  assert.deepEqual(loadApprovals(cfg).items,{});
});
