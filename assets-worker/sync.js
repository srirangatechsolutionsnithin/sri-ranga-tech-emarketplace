// Google Drive -> originals/. Incremental by Drive md5 + file id; nothing is deleted when a source file disappears; nothing unverified reaches originals/.
import fs from 'node:fs';
import path from 'node:path';
import { NAME } from '../scripts/product-images.js';
import { ensureDir, exists, freeBytes, log, safeJoin, sha256File } from './fsutil.js';
import { acquireLock, loadLedger, recordJob } from './state.js';
import { readJson } from './fsutil.js';

export async function syncDrive(cfg, drive, { dryRun = false, full = false } = {}) {
  const release = dryRun ? () => {} : acquireLock(cfg, 'sync'), started = Date.now();
  const cat = readJson(cfg.catalogueFile), byName = new Map(Object.values(cat.items).map(i => [i.file, i]));
  const ledger = loadLedger(cfg), seenIds = new Set(), seenNames = new Map();
  const c = { discovered: 0, downloaded: 0, skipped: 0, unmapped: 0, quarantined: 0, failed: 0, missing: 0, duplicates: 0, bytes: 0 };
  try {
    ensureDir(cfg.originalsDir); ensureDir(cfg.stagingDir);
    // Incremental: when the Drive changes feed reports nothing since the last clean full sync (and a full reconcile is not due), skip the listing.
    // The new token is taken BEFORE listing so a change made while we list is seen next time; any error here just means "do the full listing".
    let nextToken = null;
    if (typeof drive.startPageToken === 'function') {
      const due = full || !ledger.changeToken || !ledger.lastFullSync || Date.now() - ledger.lastFullSync > cfg.sync.fullReconcileHours * 3600e3;
      try {
        if (!due) {
          const ch = await drive.changesSince(ledger.changeToken);
          if (!ch.changed) {
            if (!dryRun) { ledger.changeToken = ch.newToken; recordJob(cfg, ledger, { type: 'sync', mode: 'incremental_no_changes', ms: Date.now() - started, ...c }); }
            return { ...c, unchanged: true };
          }
        }
        nextToken = await drive.startPageToken();
      } catch (e) { log('warn', 'Drive changes feed unavailable; doing a full listing', { category: e.category }); nextToken = null; }
    }
    const files = [];
    for await (const f of drive.listFiles(cfg.sync.folderId, { recursive: cfg.sync.recursive })) {
      c.discovered++; seenIds.add(f.id);
      const name = String(f.name || '');
      if (!/^image\//.test(f.mimeType || '')) { c.skipped++; continue; }
      if (!NAME.test(name)) { c.quarantined++; ledger.drive[f.id] = { name: name.slice(0, 120), status: 'QUARANTINED', reason: 'unsafe_or_unsupported_name' }; continue; }
      if (seenNames.has(name)) { c.duplicates++; log('warn', 'duplicate file name in Drive; only the first is considered', { name, id: f.id, first: seenNames.get(name) }); ledger.drive[f.id] = { name, status: 'DUPLICATE_NAME' }; continue; }
      seenNames.set(name, f.id); files.push(f);
    }
    for (const f of files) {
      const prev = ledger.drive[f.id], dest = safeJoin(cfg.originalsDir, f.name), it = byName.get(f.name);
      if (prev && prev.md5 === f.md5Checksum && prev.status === 'SYNCED' && exists(dest)) { c.skipped++; continue; }       // unchanged: no download
      if (!it) { c.unmapped++; ledger.drive[f.id] = { name: f.name, md5: f.md5Checksum, modified: f.modifiedTime, status: 'UNMAPPED' }; continue; }  // never auto-published
      if (dryRun) { c.downloaded++; continue; }
      if (freeBytes(cfg.originalsDir) < cfg.limits.minFreeBytes + Number(f.size || 0)) { c.failed++; log('error', 'not enough free disk space', { name: f.name }); break; }
      const tmp = path.join(cfg.stagingDir, `incoming.${f.id}`);
      try {
        const r = await drive.download(f, tmp, { maxBytes: cfg.limits.maxFileBytes });
        if (r.sha256 !== it.sha256) {                                              // catalogue checksum is authoritative: never silently accepted
          c.quarantined++; ensureDir(cfg.quarantineDir); fs.renameSync(tmp, path.join(cfg.quarantineDir, `${f.id}.${r.sha256.slice(0, 12)}.${f.name.split('.').pop()}`));
          ledger.drive[f.id] = { name: f.name, md5: f.md5Checksum, status: 'CHECKSUM_MISMATCH', got: r.sha256 }; log('warn', 'checksum differs from the catalogue; kept in quarantine for review', { name: f.name }); continue;
        }
        fs.renameSync(tmp, dest); c.downloaded++; c.bytes += r.bytes;
        ledger.drive[f.id] = { name: f.name, md5: f.md5Checksum, modified: f.modifiedTime, sha256: r.sha256, status: 'SYNCED' };
      } catch (e) {
        c.failed++; ledger.drive[f.id] = { ...(prev || {}), name: f.name, status: 'FAILED', reason: e.category || 'error' }; log('warn', 'download failed', { name: f.name, category: e.category });
        if (e.category === 'auth_or_access') break;
      }
    }
    for (const [id, e] of Object.entries(ledger.drive)) if (!seenIds.has(id) && e.status === 'SYNCED') { e.status = 'SOURCE_MISSING'; c.missing++; }   // marked, never deleted
    if (!dryRun) {
      if (c.failed === 0 && nextToken) { ledger.changeToken = nextToken; ledger.lastFullSync = Date.now(); }   // only a clean full pass moves the checkpoint
      recordJob(cfg, ledger, { type: 'sync', mode: 'full', ms: Date.now() - started, ...c });
    }
    return c;
  } finally { release(); }
}
