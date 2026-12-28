// Process -> approve -> publish -> rollback. The original files are only ever read. A failure at any step leaves the previous release serving.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { NAME, magic, sha } from '../scripts/product-images.js';
import { processFingerprint } from './config.js';
import { atomicWrite, ensureDir, exists, freeBytes, log, readJson, safeJoin, sha256File } from './fsutil.js';
import { isExtra, isServicePhoto, loadCatalogue } from './catalogue.js';
import { autoMirror } from './mirror.js';
import { acquireLock, isApproved, loadApprovals, loadLedger, recordJob, saveApprovals, saveLedger } from './state.js';

const run = promisify(execFile);
const PROCESSOR_REVISION = 2;
const here = import.meta.dirname;
const catalogue = loadCatalogue;
export const derivName = (sku, o) => `${sku.toLowerCase()}.${o.size}.${o.sha256.slice(0, 8)}.webp`;
const q = (cfg, name) => { fs.mkdirSync(cfg.quarantineDir, { recursive: true, mode: 0o750 }); return path.join(cfg.quarantineDir, name); };

// Verify an original against the catalogue (the existing guarantee) before anything is derived from it.
export function checkOriginal(cfg, it, srcDir) {
  if (!NAME.test(it.file)) return { status: 'FAILED', reason: 'unsafe_file_name' };
  let f; try { f = safeJoin(srcDir, it.file); } catch (e) { return { status: 'FAILED', reason: e.message }; }
  if (!exists(f)) return { status: 'SOURCE_MISSING' };
  const st = fs.statSync(f);
  if (!st.isFile() || st.size > cfg.limits.maxFileBytes || st.size === 0) return { status: 'QUARANTINED', reason: 'size_not_allowed' };
  const b = fs.readFileSync(f);
  if (sha(b) !== it.sha256) return { status: 'CHECKSUM_MISMATCH', file: f };
  if (magic(b) !== it.file.split('.').pop()) return { status: 'QUARANTINED', reason: 'content_type_mismatch', file: f };
  return { status: 'OK', file: f, bytes: b.length };
}

async function convert(cfg, file, outDir, stem) {
  const a = [path.join(here, 'process_image.py'), '--in', file, '--out', outDir, '--stem', stem, '--sizes', cfg.process.sizes.join(','), '--pad', String(cfg.process.padPercent), '--quality', String(cfg.process.quality), '--provider', cfg.process.provider, '--model', cfg.process.model, '--max-pixels', String(cfg.limits.maxPixels)];
  if (cfg.process.scene) a.push('--scene');
  try {
    const { stdout } = await run(cfg.python, a, { timeout: cfg.limits.timeoutMs, maxBuffer: 1 << 20, env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp', OMP_NUM_THREADS: '2' } });
    return JSON.parse(stdout.trim().split('\n').pop());
  } catch (e) {
    try { return JSON.parse(String(e.stdout || '').trim().split('\n').pop()); } catch { return { ok: false, error: e.killed && e.signal === 'SIGTERM' ? 'processor_timeout' : e.signal === 'SIGKILL' ? 'processor_killed' : e.code === 'ENOENT' ? 'processor_unavailable' : 'processor_crashed', message: String(e.stderr || e.message).slice(-300), signal: e.signal || null }; }
  }
}

async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

export async function processAll(cfg, { source = cfg.originalsDir, sku, dryRun = false, retryFailed = false } = {}) {
  const release = dryRun ? () => {} : acquireLock(cfg, 'process');
  const started = Date.now(), cat = catalogue(cfg), ledger = loadLedger(cfg);
  // Service illustrations are full scenes, not cutout hardware. Keep their background and composition.
  const options = id => isServicePhoto(id) ? { ...cfg.process, provider: 'none', padPercent: 0, scene: true } : cfg.process;
  const c = { considered: 0, skipped_held: 0, unchanged: 0, processed: 0, failed: 0, quarantined: 0, missing: 0, review: 0 };
  try {
    if (!dryRun && freeBytes(cfg.stagingDir.replace(/[^/]*$/, '')) < cfg.limits.minFreeBytes) throw Object.assign(new Error('not enough free disk space'), { category: 'disk_space' });
    const todo = [];
    for (const [id, it] of Object.entries(cat.items)) {
      if (sku && id !== sku) continue;
      c.considered++;
      if (!it.publish) { c.skipped_held++; continue; }                         // a held-back photo is never processed or published
      const fp = processFingerprint(options(id)), prev = ledger.items[id];
      if (prev && prev.src_sha === it.sha256 && prev.fp === fp && ['PROCESSED', 'PENDING_APPROVAL', 'APPROVED'].includes(prev.status)) { c.unchanged++; continue; }
      if (prev && prev.status === 'FAILED' && !retryFailed && prev.src_sha === it.sha256 && prev.fp === fp && !sku && !(prev.reason === 'processor_crashed' && prev.processor_revision !== PROCESSOR_REVISION)) { c.failed++; continue; }   // retry old generic crashes once after this worker upgrade
      todo.push([id, it]);
    }
    await pool(todo, cfg.process.concurrency, async ([id, it]) => {
      const chk = checkOriginal(cfg, it, source);
      const process = options(id), fp = processFingerprint(process);
      const base = { src_sha: it.sha256, fp, provider: process.provider, at: new Date().toISOString() };
      if (chk.status === 'SOURCE_MISSING') { c.missing++; if (!dryRun && ledger.items[id]) ledger.items[id].source_missing = true; return; }   // published assets stay as they are
      if (chk.status !== 'OK') {
        c.quarantined++; log('warn', 'original rejected', { sku: id, status: chk.status, reason: chk.reason });
        if (!dryRun) { if (chk.file) { try { fs.copyFileSync(chk.file, q(cfg, `${id}.${Date.now()}.${path.extname(it.file).slice(1)}`)); } catch { /* best effort */ } } ledger.items[id] = { ...(ledger.items[id] || {}), ...base, status: chk.status, reason: chk.reason || null }; }
        return;
      }
      if (dryRun) { c.processed++; return; }
      const out = path.join(cfg.stagingDir, id); fs.rmSync(out, { recursive: true, force: true }); ensureDir(out);
      const r = await convert({ ...cfg, process }, chk.file, out, id.toLowerCase());
      if (!r.ok) { c.failed++; log('warn', 'processing failed', { sku: id, error: r.error, signal: r.signal || null, detail: r.message || null }); ledger.items[id] = { ...(ledger.items[id] || {}), ...base, processor_revision: PROCESSOR_REVISION, status: 'FAILED', reason: r.error, approved: false }; return; }
      const outputs = [];
      for (const [role, f, size] of [['master', r.master.file, r.master.w], ...r.variants.map(v => ['webp', v.file, v.size])]) {
        const p = path.join(out, f), b = fs.readFileSync(p), hash = sha(b);
        outputs.push({ role, size, file: f, sha256: hash, bytes: b.length, w: size, h: size });
      }
      const flags = [...(it.flags || []).filter(f => /_confirm_source_rights$/.test(f)), ...r.flags];   // "confirm you may use this photo" flags (extras, Drive uploads) also keep it out of bulk and automatic approval
      const review = flags.length > 0;
      if (review) c.review++;
      c.processed++;
      const auto = cfg.process.autoPublish && !review && !isServicePhoto(id);                           // flagged images always wait for a person
      ledger.items[id] = { ...base, status: auto ? 'APPROVED' : 'PENDING_APPROVAL', approved: auto, flags, model: r.model, transparent: r.transparent, content: r.content, fg_ratio: r.foreground_ratio, outputs, original: { file: it.file, sha256: it.sha256 } };
      if (auto) { const ap = loadApprovals(cfg); ap.items[id] = Object.fromEntries(outputs.filter(o => o.role === 'webp').map(o => [derivName(id, o), { sha256: o.sha256, kind: 'processed', by: 'policy:ASSET_AUTO_PUBLISH', at: new Date().toISOString() }])); saveApprovals(cfg, ap); }
    });
    if (!dryRun) recordJob(cfg, ledger, { type: 'process', ms: Date.now() - started, ...c });
    return c;
  } finally { release(); }
}

// Explicit storefront-use approval. A person names the SKU and who is approving; the exact file names and SHA-256 are recorded.
//   processed: approve the staged WebP variants of a SKU (flagged ones only when named with --sku; bulk skips flagged)
//   original:  approve the verified original photo of a SKU (the file the catalogue lists, with its checksum)
export function approve(cfg, { sku, allReviewed = false, reject = false, original = false, allOriginals = false, by = '', note = '', source = cfg.originalsDir } = {}) {
  if (!reject && !/^[\w .@-]{2,64}$/.test(by)) throw new Error('approving needs --by "<your name>" (recorded as the approver)');
  const ledger = loadLedger(cfg), ap = loadApprovals(cfg), cat = catalogue(cfg), at = new Date().toISOString(); let n = 0;
  const stamp = (id, file, sha256, kind) => { (ap.items[id] ||= {})[file] = { sha256, kind, by, at, ...(note && { note: note.slice(0, 200) }) }; };
  if (reject) {
    for (const id of Object.keys(cat.items)) { if (!sku || id !== sku) continue; if (ap.items[id]) { delete ap.items[id]; n++; } if (ledger.items[id]) { ledger.items[id].approved = false; ledger.items[id].status = 'REJECTED'; } }
  } else if (original || allOriginals) {
    for (const [id, it] of Object.entries(cat.items)) {
      if (allOriginals ? isServicePhoto(id) : id !== sku) continue;
      if (!it.publish) { log('warn', 'held-back photo cannot be approved', { sku: id }); continue; }
      const chk = checkOriginal(cfg, it, source);
      if (chk.status !== 'OK') { log('warn', 'original not approvable', { sku: id, status: chk.status }); continue; }
      stamp(id, it.file, it.sha256, 'original'); n++;
    }
  } else {
    for (const [id, e] of Object.entries(ledger.items)) {
      if (!['PENDING_APPROVAL', 'APPROVED'].includes(e.status) || !e.outputs?.length) continue;
      if (sku ? id !== sku : !allReviewed) continue;
      if (!cat.items[id]?.publish) continue;                                     // held back stays held back
      if (allReviewed && !sku && (e.flags?.length || isServicePhoto(id))) continue;                      // bulk approval skips anything that was flagged
      for (const o of e.outputs.filter(x => x.role === 'webp')) stamp(id, derivName(id, o), o.sha256, 'processed');
      e.approved = true; e.status = 'APPROVED'; n++;
    }
  }
  saveApprovals(cfg, ap); saveLedger(cfg, ledger); return n;
}

const bundledManifest = cfg => readJson(path.join(cfg.bundledDir, 'manifest.json'), { i: {} });

// Build the complete release in memory, copy only verified bytes into files/, then switch manifest.json with one atomic rename.
export async function publish(cfg, { dryRun = false, source = cfg.originalsDir } = {}) {
  const cat = catalogue(cfg), ledger = loadLedger(cfg), id = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '') + 'Z';
  const files = path.join(cfg.publishedDir, 'files'), manifest = { v: 2, release: id, base: cat.base || '/assets/store/product-images/', i: {}, s: {} };
  const copies = [];                                                                // [from, name, sha256]
  const ap = loadApprovals(cfg), skippedUnapproved = [];
  for (const [skuId, it] of Object.entries(cat.items)) {
    if (!it.publish) continue;
    const e = ledger.items[skuId];
    const webp = (e?.outputs || []).filter(o => o.role === 'webp').sort((a, b) => a.size - b.size);
    // 1) processed images: every variant must be approved for this SKU by exact file name and checksum
    if (webp.length && webp.every(o => isApproved(ap, skuId, derivName(skuId, o), o.sha256))) {
      const pick = webp.find(o => o.size >= 640) || webp[webp.length - 1];
      const entries = webp.map(o => ({ o, name: derivName(skuId, o), from: path.join(cfg.stagingDir, skuId, o.file) }));
      for (const x of entries) copies.push([x.from, x.name, x.o.sha256]);
      const p = entries.find(x => x.o === pick);
      manifest.i[skuId] = [p.name, pick.w, pick.h, pick.sha256.slice(0, 8)];
      manifest.s[skuId] = entries.map(x => [x.o.size, x.name]);
      continue;
    }
    // 2) the verified original, only when this exact file has been approved
    if (isApproved(ap, skuId, it.file, it.sha256)) {
      const chk = checkOriginal(cfg, it, source);
      if (chk.status === 'OK') { copies.push([chk.file, it.file, it.sha256]); manifest.i[skuId] = [it.file, it.w, it.h, it.sha256.slice(0, 8)]; continue; }
    }
    skippedUnapproved.push(skuId);                                              // no approved photo: the storefront shows the category illustration
  }
  // 3) photos that only ship inside the image keep working only if that exact bundled file is approved too
  for (const [skuId, r] of Object.entries(bundledManifest(cfg).i)) {
    const it = cat.items[skuId], a = ap.items?.[skuId]?.[r[0]];
    if (!manifest.i[skuId] && it?.publish && a && a.sha256.startsWith(r[3]) && it.file === r[0] && a.sha256 === it.sha256) manifest.i[skuId] = r;
  }
  const summary = { release: id, skus: Object.keys(manifest.i).length, derivatives: Object.keys(manifest.s).length, files: copies.length, without_approved_photo: skippedUnapproved.filter(x => !isExtra(x)).length, extra_photos: Object.keys(manifest.i).filter(isExtra).length };
  if (dryRun) return { ...summary, dryRun: true };
  const release = acquireLock(cfg, 'publish');
  try {
    ensureDir(files);
    for (const [from, name, hash] of copies) {
      if (!NAME.test(name)) throw new Error(`refusing to publish ${name}`);
      const dest = safeJoin(files, name);
      if (exists(dest) && await sha256File(dest) === hash) continue;               // content-addressed or identical: never rewritten
      if (!exists(from) || await sha256File(from) !== hash) throw Object.assign(new Error(`${name}: file missing or changed since processing; release not published`), { category: 'checksum' });
      const tmp = `${dest}.${process.pid}.tmp`; fs.copyFileSync(from, tmp); fs.renameSync(tmp, dest);
    }
    const bad = await validateRelease(cfg, manifest);
    if (bad.length) throw Object.assign(new Error(`release not published: ${bad.slice(0, 3).join('; ')}`), { category: 'manifest' });
    const text = JSON.stringify(manifest) + '\n';
    atomicWrite(path.join(cfg.publishedDir, 'releases', `${id}.json`), text);
    atomicWrite(path.join(cfg.publishedDir, 'manifest.json'), text);              // the only moment customers can see the new release
    ledger.current_release = id; recordJob(cfg, ledger, { type: 'publish', ...summary });
  } finally { release(); }
  const mirror = await autoMirror(cfg);                                             // optional Cloud Storage copy; never fails the publish
  return mirror ? { ...summary, mirror } : summary;
}

// Every manifest reference must resolve to real bytes whose checksum prefix matches (files not in files/ must be in the bundled folder).
export async function validateRelease(cfg, m) {
  const bad = [], seen = new Set();
  for (const [skuId, r] of Object.entries(m.i)) {
    if (seen.has(r[0])) continue; seen.add(r[0]);
    const f = [path.join(cfg.publishedDir, 'files', r[0]), path.join(cfg.bundledDir, r[0])].find(exists);
    if (!f) { bad.push(`${skuId}: ${r[0]} not found`); continue; }
    if ((await sha256File(f)).slice(0, 8) !== r[3]) bad.push(`${skuId}: ${r[0]} checksum differs from the manifest`);
  }
  return bad;
}

export async function rollback(cfg, releaseId) {
  if (!/^[0-9]{8}T[0-9]{6}Z$/.test(releaseId || '')) throw new Error('release id looks like 20261222T101500Z (see: assets status)');
  const f = path.join(cfg.publishedDir, 'releases', `${releaseId}.json`);
  if (!exists(f)) throw new Error(`no such release: ${releaseId}`);
  const m = readJson(f), bad = await validateRelease(cfg, m);
  if (bad.length) throw new Error(`release ${releaseId} cannot be restored: ${bad.slice(0, 3).join('; ')}`);
  const release = acquireLock(cfg, 'publish');
  try { atomicWrite(path.join(cfg.publishedDir, 'manifest.json'), fs.readFileSync(f)); const l = loadLedger(cfg); l.current_release = releaseId; recordJob(cfg, l, { type: 'rollback', release: releaseId }); }
  finally { release(); }
  const mirror = await autoMirror(cfg);
  return { release: releaseId, skus: Object.keys(m.i).length, ...(mirror ? { mirror } : {}) };
}

// Lists (and, only with apply=true, removes) published files that no retained release references and that are older than the retention period.
export function gc(cfg, { apply = false } = {}) {
  const dir = path.join(cfg.publishedDir, 'releases'), rel = exists(dir) ? fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort() : [];
  const keep = new Set(), cur = readJson(path.join(cfg.publishedDir, 'manifest.json'), { i: {}, s: {} });
  for (const n of rel.slice(-cfg.retention.releases)) { const m = readJson(path.join(dir, n)); for (const r of Object.values(m.i)) keep.add(r[0]); for (const l of Object.values(m.s || {})) for (const [, f] of l) keep.add(f); }
  for (const r of Object.values(cur.i)) keep.add(r[0]); for (const l of Object.values(cur.s || {})) for (const [, f] of l) keep.add(f);
  const files = path.join(cfg.publishedDir, 'files'), out = [];
  for (const n of exists(files) ? fs.readdirSync(files) : []) {
    if (keep.has(n)) continue;
    const age = (Date.now() - fs.statSync(path.join(files, n)).mtimeMs) / 864e5;
    if (age >= cfg.retention.days) { out.push(n); if (apply) fs.unlinkSync(path.join(files, n)); }
  }
  return { unreferenced: out, applied: apply };
}

// One self-contained HTML file for human review: original vs processed on checkerboard / white / dark, the QA flags, approval state and the exact command to approve.
export function report(cfg, { file = path.join(cfg.stagingDir, 'review.html') } = {}) {
  const ledger = loadLedger(cfg), ap = loadApprovals(cfg), esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const b64 = f => { try { return 'data:image/webp;base64,' + fs.readFileSync(f).toString('base64'); } catch { return ''; } };
  const rows = Object.entries(ledger.items).filter(([, e]) => e.outputs?.length).sort(([a, x], [b, y]) => (y.flags?.length || 0) - (x.flags?.length || 0) || a.localeCompare(b));
  const card = ([id, e]) => {
    const w = e.outputs.filter(o => o.role === 'webp'), small = w.find(o => o.size >= 320) || w[0];
    const approved = w.length && w.every(o => isApproved(ap, id, derivName(id, o), o.sha256));
    const before = b64(path.join(cfg.stagingDir, id, `${id.toLowerCase()}.before.webp`)), after = small ? b64(path.join(cfg.stagingDir, id, small.file)) : '';
    return `<article class="${e.flags?.length ? 'flag' : ''}"><h3>${esc(id)}</h3><p>${approved ? '<b class="ok">approved for the storefront</b>' : 'not approved'}${e.flags?.length ? ` &middot; <b class="warn">${esc(e.flags.join(', '))}</b>` : ''} &middot; ${esc(e.provider)}${e.model ? ' ' + esc(e.model) : ''}</p>
<div class="g"><figure><img src="${before}" alt="original"><figcaption>original</figcaption></figure>${['chk', 'wht', 'drk'].map(c => `<figure class="${c}"><img src="${after}" alt="processed"><figcaption>processed</figcaption></figure>`).join('')}</div>
<code>approve --by "Your Name" --sku ${esc(id)}</code></article>`;
  };
  const html = `<!doctype html><meta charset="utf-8"><title>Photo review</title><style>body{font:14px system-ui;margin:1rem;background:#f4f1ea;color:#222}article{background:#fff;border:1px solid #ddd;border-radius:10px;padding:.8rem;margin:0 0 1rem}.flag{border-color:#c77}h3{margin:0 0 .3rem}.g{display:flex;gap:.5rem;flex-wrap:wrap}figure{margin:0;text-align:center}img{width:160px;height:160px;object-fit:contain;display:block}.chk img{background:repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 0 0/16px 16px}.wht img{background:#fff}.drk img{background:#1b1b1b}figure:first-child img{background:#fff}.ok{color:#176b2c}.warn{color:#a33}code{display:block;margin-top:.4rem;font-size:12px;color:#555}</style><h1>Photo review (${rows.length} processed, ${rows.filter(([, e]) => e.flags?.length).length} flagged first)</h1><p>Approve only what looks right. Run the shown command with the assets worker. Nothing is shown on the website until it is approved and published.</p>${rows.map(card).join('')}`;
  atomicWrite(file, html); return { file, items: rows.length };
}
