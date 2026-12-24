// AVIF regression: a real decoder, the existing processor, and failed-only retries without changing releases or approvals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadConfig, processFingerprint } from '../assets-worker/config.js';
import { processAll, approve } from '../assets-worker/pipeline.js';
import { loadLedger, saveLedger, loadApprovals } from '../assets-worker/state.js';
import { sha256 } from '../assets-worker/fsutil.js';
import { magic } from '../scripts/product-images.js';

const worker = path.resolve(import.meta.dirname, '../assets-worker');
const python = process.env.ASSET_PYTHON || 'python3';
let hasCodecs = true;
try { execFileSync(python, [path.join(worker, 'check_image_codecs.py')], { stdio: 'pipe' }); }
catch { hasCodecs = false; }
const skip = !hasCodecs && process.env.ASSET_REQUIRE_IMAGE_CODECS !== '1'
  ? 'AVIF-capable Pillow/numpy not installed; see assets-worker/requirements-image.txt' : false;

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-codec-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('worker codec check really decodes AVIF and reads/writes JPEG, PNG, WebP', { skip }, () => {
  const output = execFileSync(python, [path.join(worker, 'check_image_codecs.py')], { encoding: 'utf8' });
  assert.match(output, /AVIF, JPEG, PNG and WebP codecs OK/);
});

function images(dir) {
  execFileSync(python, ['-c', `
from PIL import Image, ImageDraw
import os, sys
d = sys.argv[1]
im = Image.new('RGB', (400, 300), 'white')
draw = ImageDraw.Draw(im)
draw.rectangle((100, 80, 299, 219), fill=(30, 90, 160))
draw.rectangle((145, 120, 195, 179), fill='white')
for ext, fmt in [('avif', 'AVIF'), ('jpg', 'JPEG'), ('png', 'PNG'), ('webp', 'WEBP')]:
    im.save(os.path.join(d, 'photo.' + ext), fmt)
`, dir]);
}

test('retrying a previous AVIF failure produces WebP without changing any approved image or live manifest', { skip }, async t => {
  const dir = temp(t), originals = path.join(dir, 'originals');
  fs.mkdirSync(originals); images(originals);
  const catalogue = path.join(dir, 'catalogue.json'), products = path.join(dir, 'products.json');
  const items = {}, before = new Map();
  for (const ext of ['avif', 'jpg', 'png', 'webp']) {
    const file = 'photo.' + ext, data = fs.readFileSync(path.join(originals, file)), sha256sum = sha256(data);
    assert.equal(magic(data), ext);
    before.set(file, sha256sum);
    items['SKU-' + ext.toUpperCase()] = { file, sha256: sha256sum, w: 400, h: 300, alt: ext, publish: true, flags: [] };
  }
  fs.writeFileSync(catalogue, JSON.stringify({ items }));
  fs.writeFileSync(products, JSON.stringify({ P: Object.keys(items).map(id => ({ id, n: id })) }));
  const { cfg, errors } = loadConfig({
    ASSET_DATA_DIR: dir, ASSET_ORIGINALS_DIR: originals, ASSET_CATALOGUE_FILE: catalogue,
    ASSET_PRODUCTS_FILE: products, ASSET_AUTO_PUBLISH: 'false', ASSET_BG_PROVIDER: 'none',
    ASSET_VARIANT_SIZES: '64,128', ASSET_MIN_FREE_MB: '16', ASSET_PYTHON: python
  });
  assert.deepEqual(errors, []);
  fs.mkdirSync(cfg.publishedDir);
  const mf = path.join(cfg.publishedDir, 'manifest.json'), release = '20261223T095222Z';
  fs.writeFileSync(mf, JSON.stringify({ release, i: {} }));
  const oldManifest = fs.readFileSync(mf);
  // Simulate the old Pillow runtime's recorded permanent failure.
  saveLedger(cfg, { v: 1, items: { 'SKU-AVIF': {
    status: 'FAILED', src_sha: items['SKU-AVIF'].sha256, fp: processFingerprint(cfg.process), reason: 'undecodable'
  } }, drive: {}, jobs: [], current_release: release });
  const first = await processAll(cfg);
  assert.equal(first.processed, 3, 'JPEG, PNG and WebP still process');
  assert.equal(first.failed, 1, 'old AVIF failure is not retried automatically');
  assert.equal(approve(cfg, { sku: 'SKU-PNG', by: 'Test Reviewer' }), 1);
  const approvedBefore = fs.readFileSync(cfg.approvalsFile);
  const retried = await processAll(cfg, { retryFailed: true });
  assert.equal(retried.processed, 1);
  assert.equal(retried.unchanged, 3, 'unchanged processed photos are not regenerated');
  assert.equal(retried.failed, 0);
  const ledger = loadLedger(cfg), avif = ledger.items['SKU-AVIF'];
  assert.equal(avif.status, 'PENDING_APPROVAL');
  assert.equal(avif.approved, false);
  assert.equal(ledger.items['SKU-PNG'].status, 'APPROVED');
  assert.equal(ledger.current_release, release);
  assert.deepEqual(fs.readFileSync(cfg.approvalsFile), approvedBefore);
  assert.equal(loadApprovals(cfg).items['SKU-AVIF'], undefined);
  assert.deepEqual(fs.readFileSync(mf), oldManifest);
  for (const output of avif.outputs.filter(o => o.role === 'webp')) {
    const file = path.join(cfg.stagingDir, 'SKU-AVIF', output.file);
    assert.equal(magic(fs.readFileSync(file)), 'webp');
    assert.equal(sha256(fs.readFileSync(file)), output.sha256);
  }
  assert.ok(avif.outputs.some(o => o.role === 'webp'));
  for (const [file, hash] of before) assert.equal(sha256(fs.readFileSync(path.join(originals, file))), hash, 'original bytes unchanged');
});

test('AVIF and PNG still work with edge-flood; white product surface is retained', { skip }, t => {
  const dir = temp(t);
  images(dir);
  for (const ext of ['avif', 'png']) {
    const file = path.join(dir, 'photo.' + ext), hash = sha256(fs.readFileSync(file));
    const out = path.join(dir, ext);
    const result = JSON.parse(execFileSync(python, [
      path.join(worker, 'process_image.py'), '--in', file, '--out', out, '--stem', 'test', '--provider', 'edge-flood', '--sizes', '64,128'
    ], { encoding: 'utf8' }).trim());
    assert.equal(result.ok, true);
    assert.equal(result.transparent, true);
    const pixels = execFileSync(python, ['-c', `
from PIL import Image
import sys
im = Image.open(sys.argv[1]).convert('RGBA')
w, h = im.size
print(im.getpixel((2,2))[3], im.getpixel((w//2-20, h//2-10))[3])
`, path.join(out, result.master.file)], { encoding: 'utf8' }).trim().split(' ').map(Number);
    assert.deepEqual(pixels, [0, 255]);
    assert.equal(sha256(fs.readFileSync(file)), hash);
  }
});

test('malformed AVIF fails decoding without writing an output or modifying the original', { skip }, t => {
  const dir = temp(t), file = path.join(dir, 'bad.avif'), out = path.join(dir, 'out');
  const bytes = Buffer.from('00000020667479706176696600000000', 'hex');
  fs.writeFileSync(file, bytes);
  assert.throws(() => execFileSync(python, [
    path.join(worker, 'process_image.py'), '--in', file, '--out', out, '--stem', 'bad'
  ], { encoding: 'utf8', stdio: 'pipe' }), err => {
    const result = JSON.parse(String(err.stdout).trim());
    return result.ok === false && result.error === 'undecodable';
  });
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.equal(fs.existsSync(out), false);
});
