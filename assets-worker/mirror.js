// Copies the CURRENT published release into the Cloud Storage bucket: image files first (immutable, long cache), then the release record, then
// manifest.json last, and only after all of that succeeds writes published/mirror.json. The website switches to the CDN only while mirror.json names the
// release it is serving, so a failed or half-finished copy can never send customers to missing files. Local files stay the source of truth.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NAME } from '../scripts/product-images.js';
import { GcsClient, gcsAuth } from './gcs.js';
import { atomicWrite, exists, log, readJson, safeJoin } from './fsutil.js';
import { acquireLock } from './state.js';

const MIME = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', avif: 'image/avif' };
const md5b64 = b => crypto.createHash('md5').update(b).digest('base64');
const IMMUTABLE = 'public, max-age=31536000, immutable';

export const mirrorClient = cfg => new GcsClient({ bucket: cfg.mirror.bucket, token: gcsAuth(cfg.mirror) });

export async function mirrorRelease(cfg, { client = mirrorClient(cfg), dryRun = false, full = false } = {}) {
  if (!cfg.mirror.bucket) throw new Error('Cloud Storage is not configured (ASSET_GCS_BUCKET)');
  const mf = path.join(cfg.publishedDir, 'manifest.json'), m = readJson(mf, null);
  if (!m?.release || !m.i) throw new Error('no published release to copy (run publish first)');
  const names = new Set([...Object.values(m.i).map(r => r[0]), ...Object.values(m.s || {}).flatMap(l => l.map(r => r[1]))]);
  const prev = readJson(path.join(cfg.publishedDir, 'mirror.json'), null), known = !full && prev?.bucket === cfg.mirror.bucket && prev?.prefix === cfg.mirror.prefix ? (prev.files || {}) : {};
  const done = {}, todo = [];
  for (const n of [...names].sort()) {
    if (!NAME.test(n)) throw new Error(`refusing to copy ${n}`);
    const f = [path.join(cfg.publishedDir, 'files', n), path.join(cfg.bundledDir, n)].find(exists);
    if (!f) throw new Error(`${n} is listed by the release but not found locally`);
    const b = fs.readFileSync(safeJoin(path.dirname(f), n)), md5 = md5b64(b);
    if (known[n] === md5) { done[n] = md5; continue; }
    todo.push([n, b, md5]);
  }
  const c = { release: m.release, files: names.size, uploaded: 0, already_there: names.size - todo.length, dry_run: dryRun || undefined };
  if (dryRun) return { ...c, would_upload: todo.length };
  const release = acquireLock(cfg, 'mirror', 3600e3);
  try {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(cfg.mirror.concurrency, todo.length) }, async () => {
      while (i < todo.length) {
        const [n, b, md5] = todo[i++], key = cfg.mirror.prefix + n, h = await client.head(key);
        if (h && h.md5Hash === md5) { done[n] = md5; c.already_there++; continue; }
        await client.put(key, b, { contentType: MIME[n.split('.').pop()], cacheControl: IMMUTABLE }); done[n] = md5; c.uploaded++;
      }
    }));
    const text = fs.readFileSync(mf);
    await client.put(`${cfg.mirror.prefix}releases/${m.release}.json`, text, { contentType: 'application/json', cacheControl: IMMUTABLE });
    await client.put(`${cfg.mirror.prefix}manifest.json`, text, { contentType: 'application/json', cacheControl: 'public, max-age=60' });
    atomicWrite(path.join(cfg.publishedDir, 'mirror.json'), JSON.stringify({ v: 1, release: m.release, bucket: cfg.mirror.bucket, prefix: cfg.mirror.prefix, at: new Date().toISOString(), files: done }) + '\n');
    return c;
  } finally { release(); }
}

// Used by publish/rollback: a mirror problem never fails the publish (the local release is already live); it is reported in the result.
export async function autoMirror(cfg, opts = {}) {
  if (!cfg.mirror.bucket) return undefined;
  try { return { ok: true, ...(await mirrorRelease(cfg, opts)) }; }
  catch (e) { log('warn', 'Cloud Storage copy failed; the website keeps serving its own copy', { category: e.category || 'mirror', message: String(e.message).slice(0, 200) }); return { ok: false, error: String(e.message).slice(0, 200) }; }
}
