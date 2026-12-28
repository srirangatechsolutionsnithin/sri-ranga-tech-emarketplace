// A person accepts a REPLACEMENT photo that sync kept in quarantine (new bytes for a product that already had a verified photo). This is the only way the
// expected checksum of a verified photo changes: it is named (--by), recorded in state/overrides.json with the previous checksum, and the old original is
// kept in quarantine/replaced/. Accepting does NOT approve anything: the new file is processed, reviewed and approved like any other (approvals are keyed by SHA-256).
import fs from 'node:fs';
import path from 'node:path';
import { magic, sha } from '../scripts/product-images.js';
import { imageSize, loadCatalogue } from './catalogue.js';
import { atomicWrite, ensureDir, exists, log, readJson, safeJoin } from './fsutil.js';
import { acquireLock, loadLedger, recordJob, saveLedger } from './state.js';

export const waitingReplacement = e => e.status === 'CHECKSUM_MISMATCH' && e.reason === 'replacement_waiting_for_accept';
export const replacementRejectionKey = (sku, digest) => `${sku}:${digest}`;

// Refuse the exact pending candidate without touching the catalogue, original, approval or release.
export function rejectReplacement(cfg, { sku, by = '', fp } = {}) {
  if (typeof by !== 'string' || !/^[\w .@-]{2,64}$/.test(by) || typeof sku !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(sku) || typeof fp !== 'string' || !/^[0-9a-f]{16}$/.test(fp)) throw new Error('rejecting a replacement needs a valid SKU, fingerprint and reviewer');
  const release = acquireLock(cfg, 'sync', 600e3);
  try {
    const ledger = loadLedger(cfg);
    const waiting = Object.entries(ledger.drive).find(([, e]) => e.itemId === sku && waitingReplacement(e));
    if (!waiting) return { ok: false, message: 'no replacement photo is waiting for this product or service' };
    const [driveId, e] = waiting;
    if (!/^[0-9a-f]{64}$/.test(e.got || '') || e.got.slice(0, 16) !== fp) return { ok: false, message: 'the uploaded file changed after it was shown; reload the page' };
    const current = loadCatalogue(cfg).items[sku];
    if (!current || current.publish === false) return { ok: false, message: 'this photo is unknown or held back' };
    const at = new Date().toISOString(), key = replacementRejectionKey(sku, e.got);
    ledger.rejectedReplacements ||= {};
    ledger.rejectedReplacements[key] = { sku, sha256: e.got, by, at, driveId, name: e.name, quarantined: e.quarantined || null };
    // Equal verified content for this same slot is one rejected candidate, even if uploaded twice.
    for (const d of Object.values(ledger.drive)) if (waitingReplacement(d) && d.itemId === sku && d.got === e.got) {
      Object.assign(d, { status: 'REPLACEMENT_REJECTED', reason: 'replacement_rejected_by_reviewer', rejected_by: by, rejected_at: at });
    }
    recordJob(cfg, ledger, { type: 'reject_replacement', by, sku, rejected: 1 });
    log('info', 'replacement photo rejected; current photo unchanged', { sku, by });
    return { ok: true, message: `rejected the replacement for ${sku}; current photo and approval unchanged` };
  } finally { release(); }
}

export function acceptReplacements(cfg, { sku, all = false, by = '', fp = null } = {}) {
  if (!/^[\w .@-]{2,64}$/.test(by)) throw new Error('accepting needs --by "<your name>" (recorded with the change)');
  if (!sku && !all) throw new Error('say which product: --sku <SKU or SKU.g2> (or --all --confirm)');
  const release = acquireLock(cfg, 'sync', 600e3);
  try {
    const ledger = loadLedger(cfg), cat = loadCatalogue(cfg), ov = readJson(cfg.overridesFile, { v: 1, items: {} }), at = new Date().toISOString(), out = { accepted: [], skipped: [] };
    for (const [driveId, e] of Object.entries(ledger.drive)) {
      if (e.status !== 'CHECKSUM_MISMATCH' || e.reason !== 'replacement_waiting_for_accept' || (!all && e.itemId !== sku) || (fp && String(e.got || '').slice(0, 16) !== fp)) continue;
      const skip = reason => out.skipped.push({ id: e.itemId, file: e.name, reason }), cur = cat.items[e.itemId];
      if (ledger.rejectedReplacements?.[replacementRejectionKey(e.itemId, e.got)]) { skip('replacement_previously_rejected'); continue; }
      if (!cur || cur.publish === false) { skip('product_not_in_catalogue_or_held_back'); continue; }
      let q; try { q = safeJoin(cfg.quarantineDir, e.quarantined || ''); } catch { skip('bad_quarantine_path'); continue; }
      if (!exists(q)) { skip('quarantined_file_missing'); continue; }
      const b = fs.readFileSync(q), ext = e.name.split('.').pop(), d = imageSize(b, ext);
      if (sha(b) !== e.got || magic(b) !== ext || !d) { skip('file_changed_or_unreadable'); continue; }
      const dest = safeJoin(cfg.originalsDir, e.name);
      if (exists(dest) && sha(fs.readFileSync(dest)) !== e.got) {
        if (e.name !== cur.file) { skip('another_file_already_uses_this_name'); continue; }
        ensureDir(path.join(cfg.quarantineDir, 'replaced')); fs.copyFileSync(dest, path.join(cfg.quarantineDir, 'replaced', `${e.name}.${cur.sha256.slice(0, 12)}`));   // the verified original is kept, never lost
      }
      try { ensureDir(cfg.originalsDir); const tmp = `${dest}.${process.pid}.tmp`; fs.writeFileSync(tmp, b); fs.renameSync(tmp, dest); }
      catch (err) { throw new Error(`cannot write to the originals folder (${err.code || err.message}); mount it writable for Drive uploads (see docs/assets/DRIVE_WORKFLOW.md)`); }
      ov.items[e.itemId] = { file: e.name, sha256: e.got, w: d.w, h: d.h, by, at, previous_sha256: cur.sha256, drive: { id: driveId, modified: e.modified || null, by: e.by || null } };
      ledger.drive[driveId] = { ...e, status: 'ACCEPTED', accepted_by: by, accepted_at: at };
      if (ledger.items[e.itemId]) { ledger.items[e.itemId].approved = false; ledger.items[e.itemId].status = 'PENDING_REPROCESS'; }
      out.accepted.push(e.itemId);
      if (!all) break; // a person accepts one exact replacement, never every upload for the same photo
    }
    if (out.accepted.length) { atomicWrite(cfg.overridesFile, JSON.stringify({ v: 1, items: Object.fromEntries(Object.entries(ov.items).sort(([a], [b]) => a.localeCompare(b))) }, null, 1) + '\n'); recordJob(cfg, ledger, { type: 'accept', by, accepted: out.accepted.length }); }
    else saveLedger(cfg, ledger);
    log('info', 'replacement photos accepted', { by, n: out.accepted.length });
    return out;
  } finally { release(); }
}
