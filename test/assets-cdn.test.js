// Cloud Storage copy + CDN switch: nothing changes unless configured; the website only uses the CDN for a release that is fully copied; a CDN failure falls back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cdnBase, cdnOrigin, cdnManifest } from '../src/cdn.js';
import { mountProductImages } from '../src/storefront.js';
import { loadConfig } from '../assets-worker/config.js';
import { mirrorRelease, autoMirror } from '../assets-worker/mirror.js';
import { GcsClient } from '../assets-worker/gcs.js';
import worker from '../deploy/cloudflare/assets-proxy/worker.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cdn-'));
const md5 = b => crypto.createHash('md5').update(b).digest('base64');
const BASE = 'https://assets.sri-ranga.com/product-images/';

function published(release = '20261223T100000Z', files = { 'a.320.aaaaaaaa.webp': 'AAA', 'a.640.aaaaaaaa.webp': 'AAAA', 'orig.png': 'PNG' }) {
  const t = tmp(), pub = path.join(t, 'pub'); fs.mkdirSync(path.join(pub, 'files'), { recursive: true });
  for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(pub, 'files', n), c);
  const m = { v: 2, release, base: '/assets/store/product-images/', i: { SKU1: ['orig.png', 1, 1, 'deadbeef'] }, s: { SKU1: [[320, 'a.320.aaaaaaaa.webp'], [640, 'a.640.aaaaaaaa.webp']] } };
  fs.writeFileSync(path.join(pub, 'manifest.json'), JSON.stringify(m) + '\n');
  const { cfg, errors } = loadConfig({ ASSET_DATA_DIR: path.join(t, 'data'), ASSET_PUBLISHED_DIR: pub, ASSET_STATE_DIR: path.join(t, 'state'), ASSET_GCS_BUCKET: 'my-assets', ASSET_BUNDLED_DIR: path.join(t, 'nob') });
  assert.deepEqual(errors, []); return { t, pub, cfg, m };
}
const fakeBucket = (fail = null) => { const objs = new Map(), log = []; return { objs, log,
  async head(k) { const o = objs.get(k); return o ? { md5Hash: md5(o.b) } : null; },
  async put(k, b, meta) { if (fail && fail(k)) throw new Error('boom ' + k); objs.set(k, { b: Buffer.from(b), meta }); log.push(k); } }; };

test('ASSET_CDN_BASE is honoured only when it is a plain https URL ending in /', () => {
  assert.equal(cdnBase(BASE), BASE); assert.equal(cdnOrigin(BASE), 'https://assets.sri-ranga.com');
  for (const bad of [undefined, '', 'http://assets.sri-ranga.com/product-images/', 'https://assets.sri-ranga.com/product-images', 'https://u:p@assets.sri-ranga.com/x/', 'https://assets.sri-ranga.com/../x/', 'https://assets.sri-ranga.com/a?b=1/', 'javascript:alert(1)//', 'https://localhost/x/'])
    assert.equal(cdnBase(bad), null, String(bad));
});

test('cdnManifest switches the base only for a release that mirror.json says is fully copied', () => {
  const { pub, m } = published(), buf = fs.readFileSync(path.join(pub, 'manifest.json'));
  assert.equal(cdnManifest(buf, pub, BASE), null, 'no mirror.json yet: same-origin');
  fs.writeFileSync(path.join(pub, 'mirror.json'), JSON.stringify({ release: '20260101T000000Z' })); assert.equal(cdnManifest(buf, pub, BASE), null, 'mirror of another release: same-origin');
  fs.writeFileSync(path.join(pub, 'mirror.json'), JSON.stringify({ release: m.release }));
  const out = JSON.parse(cdnManifest(buf, pub, BASE)); assert.equal(out.base, BASE); assert.deepEqual(out.i, m.i); assert.deepEqual(out.s, m.s);
  assert.equal(cdnManifest(buf, pub, null), null, 'CDN not configured'); assert.equal(cdnManifest(Buffer.from('{bad'), pub, BASE), null);
});

test('the manifest route rewrites base only when configured and mirrored; image URLs stay same-origin and allow-listed', () => {
  const { pub, m } = published(), routes = {}, app = { get: (p, h) => { routes[p] = h; } };
  mountProductImages(app, path.join(tmp(), 'bundled'), () => pub);
  const call = n => { const r = { h: {}, body: null, set(x) { Object.assign(this.h, x); return this; }, send(b) { this.body = b; } }; let next = false; routes['/assets/store/product-images/:name']({ params: { name: n } }, r, () => { next = true; }); return { ...r, next }; };
  const prev = process.env.ASSET_CDN_BASE;
  try {
    delete process.env.ASSET_CDN_BASE; fs.writeFileSync(path.join(pub, 'mirror.json'), JSON.stringify({ release: m.release }));
    assert.equal(JSON.parse(call('manifest.json').body).base, '/assets/store/product-images/', 'unset: unchanged');
    process.env.ASSET_CDN_BASE = BASE; assert.equal(JSON.parse(call('manifest.json').body).base, BASE);
    fs.writeFileSync(path.join(pub, 'mirror.json'), JSON.stringify({ release: 'other' })); assert.equal(JSON.parse(call('manifest.json').body).base, '/assets/store/product-images/', 'stale mirror: unchanged');
    assert.equal(call('a.320.aaaaaaaa.webp').body.toString(), 'AAA', 'the same-origin image route still serves approved files (also the CDN fallback)');
    assert.equal(call('not-in-manifest.webp').next, true);
  } finally { if (prev === undefined) delete process.env.ASSET_CDN_BASE; else process.env.ASSET_CDN_BASE = prev; }
});

test('STORE_CSP gains the CDN origin only when ASSET_CDN_BASE is set', () => {
  const get = env => execFileSync(process.execPath, ['-e', "import('./src/storefront.js').then(m=>console.log(m.STORE_CSP))"], { env: { ...process.env, ASSET_CDN_BASE: '', ...env }, cwd: path.join(import.meta.dirname, '..') }).toString();
  assert.match(get({}), /img-src 'self' data:;/); assert.match(get({ ASSET_CDN_BASE: BASE }), /img-src 'self' data: https:\/\/assets\.sri-ranga\.com;/);
  assert.match(get({ ASSET_CDN_BASE: 'http://evil.example/x/' }), /img-src 'self' data:;/);
});

test('nginx CSPs allow the CDN origin and the storefront falls back to same-origin when a CDN image fails', () => {
  for (const f of ['deploy/nginx-marketplace.conf', 'deploy/linux/nginx/emarket.conf']) assert.match(fs.readFileSync(path.join(import.meta.dirname, '..', f), 'utf8'), /img-src 'self' data: https:\/\/assets\.sri-ranga\.com;/, f);
  const js = fs.readFileSync(path.join(import.meta.dirname, '..', 'assets/store/store.js'), 'utf8');
  assert.match(js, /let B=PH;/); assert.match(js, /B!==PH&&!t\.dataset\.fb/); assert.match(js, /t\.src=PH\+t\.src\.split\('\/'\)\.pop\(\)/); assert.ok(!js.includes('src="${PH}'), 'photos use the manifest base');
});

test('mirror: files first, then release record, then manifest; mirror.json last; a second run uploads nothing; changed bytes are re-uploaded', async () => {
  const { pub, cfg } = published(), b = fakeBucket();
  const r = await mirrorRelease(cfg, { client: b }); assert.equal(r.uploaded, 3);
  const keys = b.log; assert.equal(keys.at(-1), 'product-images/manifest.json'); assert.equal(keys.at(-2), 'product-images/releases/20261223T100000Z.json'); assert.ok(keys.slice(0, 3).every(k => /product-images\/(a\.|orig)/.test(k)));
  assert.equal(b.objs.get('product-images/a.320.aaaaaaaa.webp').meta.cacheControl, 'public, max-age=31536000, immutable'); assert.equal(b.objs.get('product-images/manifest.json').meta.cacheControl, 'public, max-age=60');
  assert.equal(b.objs.get('product-images/orig.png').meta.contentType, 'image/png');
  const mj = JSON.parse(fs.readFileSync(path.join(pub, 'mirror.json'), 'utf8')); assert.equal(mj.release, '20261223T100000Z'); assert.equal(Object.keys(mj.files).length, 3);
  b.log.length = 0; const r2 = await mirrorRelease(cfg, { client: b }); assert.equal(r2.uploaded, 0); assert.deepEqual(b.log.filter(k => !/releases|manifest/.test(k)), []);
  fs.writeFileSync(path.join(pub, 'files', 'orig.png'), 'NEWPNG'); b.log.length = 0; const r3 = await mirrorRelease(cfg, { client: b }); assert.equal(r3.uploaded, 1); assert.equal(b.objs.get('product-images/orig.png').b.toString(), 'NEWPNG');
  const dry = await mirrorRelease(cfg, { client: fakeBucket(), dryRun: true, full: true }); assert.equal(dry.would_upload, 3);
});

test('mirror failure: the local release is untouched, mirror.json is not advanced, autoMirror reports instead of throwing', async () => {
  const { pub, cfg } = published(), b = fakeBucket(k => k.endsWith('manifest.json'));
  const before = fs.readFileSync(path.join(pub, 'manifest.json'), 'utf8');
  await assert.rejects(mirrorRelease(cfg, { client: b }), /boom/); assert.ok(!fs.existsSync(path.join(pub, 'mirror.json')));
  const a = await autoMirror(cfg, { client: b }); assert.equal(a.ok, false); assert.match(a.error, /boom/);
  assert.equal(fs.readFileSync(path.join(pub, 'manifest.json'), 'utf8'), before);
  const none = loadConfig({ ASSET_DATA_DIR: tmp() }).cfg; assert.equal(await autoMirror(none), undefined, 'not configured: publish output is unchanged');
});

test('config validates the bucket settings', () => {
  const e = env => loadConfig({ ASSET_DATA_DIR: '/tmp/x', ...env }).errors.join('|');
  assert.equal(e({}), ''); assert.equal(e({ ASSET_GCS_BUCKET: 'sri-ranga-tech-solutions-assets' }), '');
  assert.match(e({ ASSET_GCS_BUCKET: 'Bad Bucket!' }), /bucket name/); assert.match(e({ ASSET_GCS_BUCKET: 'ok-bucket', ASSET_GCS_PREFIX: '../x/' }), /PREFIX/);
  assert.match(e({ ASSET_GCS_BUCKET: 'ok-bucket', ASSET_GCS_AUTH_MODE: 'service_account_file' }), /CREDENTIALS_FILE/);
});

test('GcsClient: 404 on head is "absent"; put sends multipart with Cache-Control and the bearer token', async () => {
  const seen = [];
  const c = new GcsClient({ bucket: 'my-assets', token: async () => 'T', sleep: async () => {}, fetchImpl: async (u, i = {}) => { seen.push([String(u), i]); return String(u).includes('/o/gone') ? new Response('', { status: 404 }) : String(u).includes('/upload/') ? Response.json({}) : Response.json({ md5Hash: 'x', size: '3' }); } });
  assert.equal(await c.head('gone'), null); assert.deepEqual(await c.head('here'), { md5Hash: 'x', size: 3 });
  await c.put('product-images/a.webp', Buffer.from('DATA'), { contentType: 'image/webp', cacheControl: 'public, max-age=1' });
  const [u, i] = seen.at(-1); assert.match(u, /upload\/storage\/v1\/b\/my-assets\/o\?uploadType=multipart/); assert.equal(i.headers.Authorization, 'Bearer T'); assert.match(i.headers['Content-Type'], /^multipart\/related; boundary=/);
  const body = Buffer.from(i.body).toString(); assert.match(body, /"cacheControl":"public, max-age=1"/); assert.match(body, /DATA/);
});

test('Cloudflare proxy worker: only GET/HEAD of known file names under the prefix; query and cookies are not forwarded', async () => {
  const env = { BUCKET: 'my-assets', PREFIX: 'product-images/' }, calls = [], real = globalThis.fetch;
  globalThis.fetch = async (u, init) => { calls.push([String(u), init]); return new Response('IMG', { status: 200, headers: { 'Content-Type': 'image/webp', 'Set-Cookie': 'x=1', 'x-goog-meta-secret': 's' } }); };
  try {
    const get = (p, m = 'GET') => worker.fetch(new Request('https://assets.sri-ranga.com' + p, { method: m, headers: { Cookie: 'a=b' } }), env, {});
    const ok = await get('/product-images/a.320.aaaaaaaa.webp?x=1'); assert.equal(ok.status, 200); assert.equal(calls[0][0], 'https://storage.googleapis.com/my-assets/product-images/a.320.aaaaaaaa.webp');
    assert.equal(ok.headers.get('Cache-Control'), 'public, max-age=31536000, immutable'); assert.equal(ok.headers.get('Set-Cookie'), null); assert.equal(ok.headers.get('x-goog-meta-secret'), null); assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal((await get('/product-images/manifest.json')).headers.get('Cache-Control'), 'public, max-age=60');
    const n = calls.length;
    for (const p of ['/', '/product-images/', '/product-images/../secret.png', '/product-images/a.html', '/other/a.webp', '/product-images/%2e%2e/x.png', '/product-images/sub/a.webp']) assert.equal((await get(p)).status, 404, p);
    assert.equal((await get('/product-images/a.webp', 'POST')).status, 405); assert.equal(calls.length, n, 'nothing reached the bucket');
    assert.equal((await worker.fetch(new Request('https://assets.sri-ranga.com/product-images/a.webp'), { BUCKET: 'Bad!' }, {})).status, 500);
  } finally { globalThis.fetch = real; }
});
