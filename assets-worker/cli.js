#!/usr/bin/env node
// Operations CLI for the assets worker. Never starts the website, never runs migrations, never touches the originals.
//   doctor [--online]                      check configuration, folders, tools, disk, the live manifest (and Drive when --online); changes nothing
//   sync [--dry-run] [--full]              Google Drive -> originals (needs ASSET_SYNC_ENABLED=true and Drive settings); skips the listing when Drive reports no changes, --full forces it
//   process [--source DIR] [--sku SKU] [--dry-run] [--retry-failed]   verify originals, trim/normalise/convert (optionally remove background)
//   status                                 counts, flagged images, current release
//   approve --by NAME --sku SKU            approve the processed images of a SKU for storefront use (exact files + checksums are recorded)
//   approve --by NAME --all-reviewed       same for every unflagged processed image;  add --original to approve the verified ORIGINAL of --sku, or --all-originals --confirm
//   mirror [--dry-run] [--full]            copy the current published release into the Cloud Storage bucket (needs ASSET_GCS_BUCKET); publish and rollback do this automatically
//   extras [--source DIR] [--write]        find extra photos named <main-file>__2 ... __6 (e.g. cisco__cw9162__2.jpg); list them, --write records them as gallery candidates (still unapproved)
//   report                                 write staging/review.html: original vs processed (checkerboard/white/dark), flags, approve commands
//   reject --sku SKU                       withdraw every approval of a SKU (the storefront then shows the category illustration)
//   publish [--dry-run] [--source DIR]     build and atomically switch to a new release
//   rollback --release ID                  restore an earlier release (no rebuild, no restart)
//   gc [--apply]                           list (or remove) published files no retained release uses
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadConfig } from './config.js';
import { exists, freeBytes, log, readJson } from './fsutil.js';
import { loadLedger } from './state.js';
import { approve, gc, processAll, publish, report, rollback, validateRelease } from './pipeline.js';
import { syncDrive } from './sync.js';
import { scanExtras, writeExtras } from './catalogue.js';
import { mirrorClient, mirrorRelease } from './mirror.js';
import { DriveClient, makeAuth } from './drive.js';

const run = promisify(execFile);
const argv = process.argv.slice(2), cmd = argv[0];
const flag = n => argv.includes(`--${n}`), opt = n => { const i = argv.indexOf(`--${n}`); return i > 0 ? argv[i + 1] : undefined; };
const { cfg, errors } = loadConfig();

async function doctor() {
  const rows = []; const add = (ok, what, hint = '') => rows.push([ok ? 'OK  ' : 'FAIL', what, ok ? '' : hint]);
  add(!errors.length, 'configuration', errors.join('; '));
  for (const [k, d, w] of [['originals', cfg.originalsDir, false], ['staging', cfg.stagingDir, true], ['state', cfg.stateDir, true], ['published', cfg.publishedDir, true], ['quarantine', cfg.quarantineDir, true]]) {
    let ok = exists(d); if (ok && w) { try { fs.accessSync(d, fs.constants.W_OK); } catch { ok = false; } }
    add(ok, `${k} folder ${d}${w ? ' (writable)' : ''}`, 'create it with deploy/assets-setup.sh and mount it into the worker');
  }
  try { const { stdout } = await run(cfg.python, ['-c', 'import PIL,numpy;print(PIL.__version__)']); add(true, `python + Pillow ${stdout.trim()}`); } catch { add(false, 'python3 with Pillow and numpy', 'use the worker image (assets-worker/Dockerfile)'); }
  if (cfg.process.provider === 'rembg') { try { await run(cfg.python, ['-c', 'import rembg']); add(true, 'rembg installed'); } catch { add(false, 'rembg installed', 'build the worker with --build-arg ENABLE_AI=1'); } }
  const free = freeBytes(cfg.root); add(free > cfg.limits.minFreeBytes, `free disk ${Number.isFinite(free) ? Math.round(free / 1048576) + ' MB' : 'unknown'}`, 'below ASSET_MIN_FREE_MB');
  const mf = path.join(cfg.publishedDir, 'manifest.json');
  if (exists(mf)) { const m = readJson(mf), bad = await validateRelease(cfg, m); add(!bad.length, `published manifest (${Object.keys(m.i).length} products)`, bad.slice(0, 3).join('; ')); } else add(true, 'published manifest: none yet (the bundled photos are served)');
  if (cfg.sync.enabled && flag('online')) {
    try { const d = new DriveClient({ token: makeAuth(cfg.sync) }); let n = 0; for await (const _ of d.listFiles(cfg.sync.folderId, { recursive: false })) { if (++n >= 3) break; } add(true, `Drive folder readable (${n}+ items)`); } catch (e) { add(false, 'Drive folder readable', `${e.message}; share the folder with the service account as Viewer`); }
  } else add(true, cfg.sync.enabled ? 'Drive check skipped (add --online)' : 'Drive sync disabled (ASSET_SYNC_ENABLED=false)');
  if (cfg.mirror.bucket) {
    if (flag('online')) { try { const h = await mirrorClient(cfg).head(`${cfg.mirror.prefix}manifest.json`); add(true, `Cloud Storage bucket ${cfg.mirror.bucket} reachable (${h ? 'manifest present' : 'no manifest copied yet'})`); } catch (e) { add(false, `Cloud Storage bucket ${cfg.mirror.bucket}`, `${e.message}: check the VM service account / key and the bucket name`); } }
    else add(true, `Cloud Storage configured (${cfg.mirror.bucket}); check skipped (add --online)`);
  } else add(true, 'Cloud Storage copy disabled (ASSET_GCS_BUCKET not set)');
  for (const r of rows) console.log(r.join('  ').trim());
  return rows.every(r => r[0] === 'OK  ') ? 0 : 1;
}

try {
  if (errors.length && !['doctor', undefined, 'help'].includes(cmd)) { console.error('configuration problems:\n- ' + errors.join('\n- ')); process.exit(2); }
  switch (cmd) {
    case 'doctor': process.exit(await doctor());
    case 'sync':
      if (!cfg.sync.enabled) { console.error('Drive sync is disabled. Set ASSET_SYNC_ENABLED=true and the ASSET_DRIVE_* settings, or use: process --source <folder>'); process.exit(2); }
      console.log(JSON.stringify(await syncDrive(cfg, new DriveClient({ token: makeAuth(cfg.sync) }), { dryRun: flag('dry-run'), full: flag('full') }))); break;
    case 'process': console.log(JSON.stringify(await processAll(cfg, { source: opt('source') ? path.resolve(opt('source')) : cfg.originalsDir, sku: opt('sku'), dryRun: flag('dry-run'), retryFailed: flag('retry-failed') }))); break;
    case 'status': {
      const l = loadLedger(cfg), by = {}; for (const e of Object.values(l.items)) by[e.status] = (by[e.status] || 0) + 1;
      const flagged = Object.entries(l.items).filter(([, e]) => e.flags?.length).map(([k, e]) => `${k}: ${e.flags.join(', ')}`);
      console.log(JSON.stringify({ current_release: l.current_release || null, items: by, drive: Object.values(l.drive).reduce((a, e) => (a[e.status] = (a[e.status] || 0) + 1, a), {}), last_jobs: l.jobs.slice(-5), flagged }, null, 1)); break;
    }
    case 'approve':
      if (flag('all-originals') && !flag('confirm')) { console.error('--all-originals approves every verified original for storefront use; review them first, then add --confirm'); process.exit(2); }
      console.log(`approved ${approve(cfg, { sku: opt('sku'), by: opt('by') || '', note: opt('note') || '', allReviewed: flag('all-reviewed'), original: flag('original'), allOriginals: flag('all-originals'), source: opt('source') ? path.resolve(opt('source')) : cfg.originalsDir })}`); break;
    case 'reject': console.log(`rejected ${approve(cfg, { sku: opt('sku'), reject: true })}`); break;
    case 'publish': console.log(JSON.stringify(await publish(cfg, { dryRun: flag('dry-run'), source: opt('source') ? path.resolve(opt('source')) : cfg.originalsDir }))); break;
    case 'rollback': console.log(JSON.stringify(await rollback(cfg, opt('release')))); break;
    case 'mirror': console.log(JSON.stringify(await mirrorRelease(cfg, { dryRun: flag('dry-run'), full: flag('full') }))); break;
    case 'extras': {
      const r = scanExtras(cfg, opt('source') ? path.resolve(opt('source')) : cfg.originalsDir);
      if (flag('write') && r.changed.length) writeExtras(cfg, Object.fromEntries(r.changed.map(id => [id, r.add[id]])));
      console.log(JSON.stringify({ found: Object.keys(r.add).length, new_or_changed: r.changed, skipped: r.skipped, written: flag('write') ? r.changed.length : 0 }, null, 1)); break;
    }
    case 'report': console.log(JSON.stringify(report(cfg))); break;
    case 'gc': console.log(JSON.stringify(gc(cfg, { apply: flag('apply') }))); break;
    default: console.log(fs.readFileSync(import.meta.filename, 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n'));
  }
} catch (e) { log('error', e.message, { category: e.category || e.code }); process.exit(e.code === 'LOCKED' ? 3 : 1); }
