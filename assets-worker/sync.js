// Google Drive -> originals/. Incremental by Drive md5 + file id; nothing is deleted when a source file disappears; nothing unverified reaches originals/.
import fs from 'node:fs';
import path from 'node:path';
import { NAME, magic, sha, SERVICE_PHOTO_SCHEMA, photoIdFromName } from '../scripts/product-images.js';
import { atomicWrite, ensureDir, exists, freeBytes, log, moveVerifiedFile, readJson, safeJoin } from './fsutil.js';
import { acquireLock, loadLedger, recordJob } from './state.js';
import { replacementRejectionKey } from './accept.js';
import { imageSize, isExtra, isServicePhoto, loadCatalogue, mapDriveName } from './catalogue.js';

// Drive names are matched case-insensitively and .jpeg means .jpg, so "SRTS-AP-CIS-CW9162.JPEG" works; the local copy always has the normalised name.
export const localName = n => String(n || '').toLowerCase().replace(/\.jpeg$/, '.jpg');
const DONE = new Set(['SYNCED', 'RECORDED', 'CHECKSUM_MISMATCH', 'ACCEPTED', 'SAME_AS_CURRENT']);

export async function syncDrive(cfg, drive, { dryRun = false, full = false } = {}) {
  const release = dryRun ? () => {} : acquireLock(cfg, 'sync'), started = Date.now();
  const cat = loadCatalogue(cfg), driveItems = readJson(cfg.driveItemsFile, { v: 1, items: {} }), items = readJson(cfg.productsFile, { P: [], S: [] }), products = [...(items.P || []), ...(items.S || [])];
  const ledger = loadLedger(cfg), seenIds = new Set();
  const c = { discovered: 0, downloaded: 0, skipped: 0, unmapped: 0, quarantined: 0, failed: 0, missing: 0, duplicates: 0, bytes: 0 };
  // Drive can be unchanged even though a newer worker has a different product catalogue.
  // Reconcile once whenever the committed catalogue changes instead of waiting for the daily full scan.
  const catalogueFingerprint = sha(Buffer.concat([fs.readFileSync(cfg.productsFile), fs.readFileSync(cfg.catalogueFile)]));
  const catalogueChanged = catalogueFingerprint !== ledger.catalogueFingerprint || ledger.servicePhotoSchema !== SERVICE_PHOTO_SCHEMA || ledger.duplicateSchema !== 1;
  // A previous worker could have rejected an unchanged, valid service ID. The Drive
  // changes feed alone cannot recover it, even if the catalogue bytes are identical.
  const serviceIds = new Set((items.S || []).map(s => String(s.id).toUpperCase()));
  const retryLegacy = Object.values(ledger.drive).some(e => e.status === 'UNMAPPED' &&
    ['name_is_not_a_product_id', 'name_is_not_a_service_id'].includes(e.reason) &&
    serviceIds.has(photoIdFromName(e.name)?.id));
  const retryFailed = Object.values(ledger.drive).some(e => e.status === 'FAILED');
  try {
    ensureDir(cfg.originalsDir); ensureDir(cfg.stagingDir);
    // Incremental: when the Drive changes feed reports nothing since the last clean full sync (and a full reconcile is not due), skip the listing.
    // The new token is taken BEFORE listing so a change made while we list is seen next time; any error here just means "do the full listing".
    let nextToken = null;
    if (typeof drive.startPageToken === 'function') {
      const due = full || catalogueChanged || retryLegacy || retryFailed || !ledger.changeToken || !ledger.lastFullSync || Date.now() - ledger.lastFullSync > cfg.sync.fullReconcileHours * 3600e3;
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
    const files = [], groups = new Map();
    for await (const f of drive.listFiles(cfg.sync.folderId, { recursive: cfg.sync.recursive })) {
      if (seenIds.has(f.id)) continue;
      c.discovered++; seenIds.add(f.id);
      const name = localName(f.name);
      if (!/^image\//.test(f.mimeType || '')) { c.skipped++; continue; }
      if (!NAME.test(name)) { c.quarantined++; ledger.drive[f.id] = { name: String(f.name).slice(0, 120), status: 'QUARANTINED', reason: 'unsafe_or_unsupported_name' }; continue; }
      const group = groups.get(name) || []; group.push({ ...f, local: name }); groups.set(name, group);
    }
    // Identical copies are informational, never new photos. Conflicting bytes must not be selected arbitrarily.
    // Prefer the already recognised source, otherwise choose a stable ID. The canonical download is still verified.
    for (const [name, group] of groups) {
      if (group.length === 1) { files.push(group[0]); continue; }
      const sameSha = group.every(f => /^[a-f0-9]{64}$/.test(f.sha256Checksum || '') && f.sha256Checksum === group[0].sha256Checksum && f.size === group[0].size);
      const sameMd5 = group.every(f => !f.sha256Checksum && /^[a-f0-9]{32}$/.test(f.md5Checksum || '') && f.md5Checksum === group[0].md5Checksum && f.size === group[0].size && Number(f.size) > 0);
      const same = sameSha || sameMd5;
      const rank = f => DONE.has(ledger.drive[f.id]?.status) && ledger.drive[f.id]?.md5 === f.md5Checksum ? 0 : 1;
      group.sort((a, b) => rank(a) - rank(b) || String(a.id).localeCompare(String(b.id)));
      if (same) files.push(group[0]);
      for (const f of same ? group.slice(1) : group) {
        c.duplicates++;
        ledger.drive[f.id] = { ...(ledger.drive[f.id] || {}), name, md5: f.md5Checksum, modified: f.modifiedTime, by: f.lastModifyingUser?.emailAddress || null, status: same ? 'DUPLICATE_IDENTICAL' : 'DUPLICATE_NAME',
          reason: same ? 'identical_copy_ignored' : 'duplicate_name_different_or_unverified_bytes', ...(same ? { canonicalId: group[0].id } : {}) };
      }
      log(same ? 'info' : 'warn', same ? 'identical duplicate copies ignored' : 'conflicting duplicate names held for review', { name, copies: group.length });
    }
    // A main photo must exist before its numbered gallery uploads are mapped.
    files.sort((a, b) => Number(/__[2-6]\.[^.]+$/.test(a.local)) - Number(/__[2-6]\.[^.]+$/.test(b.local)));
    let recorded = false;
    for (const f of files) {
      const prev = ledger.drive[f.id], dest = safeJoin(cfg.originalsDir, f.local), who = f.lastModifyingUser?.emailAddress || null;
      const mp = mapDriveName(cfg, cat, f.local);
      // A rejected candidate remains rejected on later full or incremental scans.
      // Trust only an exact previously checked digest, not a filename or Drive ID alone.
      const sameRejectedBytes = prev && (/^[0-9a-f]{64}$/.test(f.sha256Checksum || '') ? f.sha256Checksum === prev.got :
        /^[0-9a-f]{32}$/.test(f.md5Checksum || '') && f.md5Checksum === prev.md5);
      if (mp.kind !== 'unmapped' && (prev?.status === 'REPLACEMENT_REJECTED' || (prev?.status === 'CHECKSUM_MISMATCH' && prev.reason === 'replacement_waiting_for_accept')) && prev.itemId === mp.id && prev.name === f.local && sameRejectedBytes &&
          ledger.rejectedReplacements?.[replacementRejectionKey(mp.id, prev.got)]) {
        const rejected = ledger.rejectedReplacements[replacementRejectionKey(mp.id, prev.got)];
        if (!dryRun) ledger.drive[f.id] = { ...prev, status: 'REPLACEMENT_REJECTED', reason: 'replacement_rejected_by_reviewer', rejected_by: rejected.by, rejected_at: rejected.at };
        c.skipped++; continue;
      }
      const unchanged = mp.kind !== 'unmapped' && prev && prev.itemId === mp.id && prev.name === f.local && prev.md5 === f.md5Checksum && DONE.has(prev.status) && (prev.status === 'CHECKSUM_MISMATCH' || prev.status === 'SAME_AS_CURRENT' || exists(dest));
      if (unchanged) { c.skipped++; continue; }                                                          // same bytes as last time: no download
      if (mp.kind === 'unmapped') { c.unmapped++; ledger.drive[f.id] = { name: f.local, md5: f.md5Checksum, modified: f.modifiedTime, by: who, status: 'UNMAPPED', reason: mp.reason }; continue; }   // never published
      if (dryRun) {
        // Simulate discovery of a primary so its variants can be planned in this
        // same listing. This is only a prediction; no bytes or state are written.
        if (mp.kind === 'new') cat.items[mp.id] = { file: f.local, publish: true };
        c.downloaded++; continue;
      }
      if (freeBytes(cfg.originalsDir) < cfg.limits.minFreeBytes + Number(f.size || 0)) { c.failed++; log('error', 'not enough free disk space', { name: f.local }); break; }
      const tmp = path.join(cfg.stagingDir, `incoming.${f.id}`), cur = cat.items[mp.id];
      let phase = 'download';
      try {
        const r = await drive.download(f, tmp, { maxBytes: cfg.limits.maxFileBytes });
        phase = 'verify_or_place';
        const quarantine = (status, reason, extra = {}) => {
          ensureDir(cfg.quarantineDir); const q = `${f.id}.${r.sha256.slice(0, 12)}.${f.local.split('.').pop()}`; moveVerifiedFile(tmp, path.join(cfg.quarantineDir, q)); c.quarantined++;
          ledger.drive[f.id] = { name: f.local, md5: f.md5Checksum, modified: f.modifiedTime, by: who, status, reason, got: r.sha256, quarantined: q, ...extra };
        };
        if (cur && r.sha256 === cur.sha256) {                                                             // matches the verified catalogue entry
          if (f.local === cur.file) { moveVerifiedFile(tmp, dest); c.downloaded++; c.bytes += r.bytes; ledger.drive[f.id] = { name: f.local, md5: f.md5Checksum, modified: f.modifiedTime, by: who, sha256: r.sha256, status: 'SYNCED', itemId: mp.id }; }
          else { fs.rmSync(tmp, { force: true }); c.skipped++; ledger.drive[f.id] = { name: f.local, md5: f.md5Checksum, by: who, status: 'SAME_AS_CURRENT', itemId: mp.id, reason: 'same_bytes_as_current_photo' }; }
          continue;
        }
        const rejected = ledger.rejectedReplacements?.[replacementRejectionKey(mp.id, r.sha256)];
        if (rejected) {
          // The original quarantine/audit record is retained. Only remove this temporary duplicate download.
          fs.rmSync(tmp, { force: true }); c.skipped++;
          ledger.drive[f.id] = { name: f.local, md5: f.md5Checksum, modified: f.modifiedTime, by: who, itemId: mp.id, got: r.sha256,
            status: 'REPLACEMENT_REJECTED', reason: 'replacement_rejected_by_reviewer', rejected_by: rejected.by, rejected_at: rejected.at,
            ...(prev?.got === r.sha256 && prev.quarantined ? { quarantined: prev.quarantined } : {}) };
          continue;
        }
        if (cur) {                                                                                        // a photo exists with other bytes (or another name): never silently accepted
          quarantine('CHECKSUM_MISMATCH', 'replacement_waiting_for_accept', { itemId: mp.id }); log('warn', 'replacement photo kept in quarantine until a person accepts it', { name: f.local, item: mp.id }); continue;
        }
        const ext = f.local.split('.').pop(), d = imageSize(fs.readFileSync(tmp), ext);                   // a product without a photo yet: record it, still unapproved
        if (magic(fs.readFileSync(tmp)) !== ext || !d) { quarantine('QUARANTINED', 'content_type_mismatch_or_unreadable'); continue; }
        const prod = products.find(p => String(p.id).toUpperCase() === mp.id.split('.')[0]), nm = (prod?.n || mp.id.split('.')[0]) + (isExtra(mp.id) ? ` – photo ${mp.id.split('.g')[1]}` : '');
        moveVerifiedFile(tmp, dest); c.downloaded++; c.bytes += r.bytes;
        const entry = { file: f.local, w: d.w, h: d.h, sha256: r.sha256, alt: nm, source_kind: 'drive_upload', flags: ['drive_upload_confirm_source_rights', ...(isServicePhoto(mp.id) ? ['illustrative_service_image_confirm_source_rights'] : [])], publish: true, drive: { id: f.id, modified: f.modifiedTime, by: who } };
        driveItems.items[mp.id] = entry; cat.items[mp.id] = { ...entry, ...(isExtra(mp.id) ? { parent: mp.id.split('.g')[0] } : {}) }; recorded = true;
        ledger.drive[f.id] = { name: f.local, md5: f.md5Checksum, modified: f.modifiedTime, by: who, sha256: r.sha256, status: 'RECORDED', itemId: mp.id };
      } catch (e) {
        c.failed++; ledger.drive[f.id] = { ...(prev || {}), name: f.local, status: 'FAILED', reason: e.category || e.code || 'error' }; log('warn', 'download failed', { name: f.local, phase, category: e.category, code: e.code, status: e.status, error: e.message });
        if (e.category === 'auth_or_access') break;
      }
    }
    if (recorded && !dryRun) atomicWrite(cfg.driveItemsFile, JSON.stringify({ v: 1, items: Object.fromEntries(Object.entries(driveItems.items).sort(([a], [b]) => a.localeCompare(b))) }, null, 1) + '\n');
    for (const [id, e] of Object.entries(ledger.drive)) if (!seenIds.has(id) && ['SYNCED', 'RECORDED', 'ACCEPTED'].includes(e.status)) { e.status = 'SOURCE_MISSING'; c.missing++; }   // marked, never deleted
    // A removed/relocated unmapped or quarantined upload is historical, not a live review candidate.
    // Keep the ledger and quarantine bytes for audit, but do not offer an obsolete replacement.
    for (const [id, e] of Object.entries(ledger.drive)) if (!seenIds.has(id) && ['UNMAPPED', 'CHECKSUM_MISMATCH', 'QUARANTINED', 'FAILED', 'DUPLICATE_NAME', 'DUPLICATE_IDENTICAL', 'REPLACEMENT_REJECTED'].includes(e.status)) { e.previous_status = e.status; e.status = 'SOURCE_REMOVED'; }
    if (!dryRun) {
      if (c.failed === 0) { ledger.catalogueFingerprint = catalogueFingerprint; ledger.servicePhotoSchema = SERVICE_PHOTO_SCHEMA; ledger.duplicateSchema = 1; if (nextToken) { ledger.changeToken = nextToken; ledger.lastFullSync = Date.now(); } }   // only a clean full pass moves the checkpoint
      recordJob(cfg, ledger, { type: 'sync', mode: 'full', ms: Date.now() - started, ...c });
    }
    return c;
  } finally { release(); }
}
