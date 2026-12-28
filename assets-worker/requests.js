// Requests queued by the admin portal ("Photos" screen buttons). The website never writes approvals.json or published/: it drops a small JSON file into
// requests/ and this worker, which is the only writer of approvals and releases, re-checks every request against the ledger before acting on it.
//   approve           one product's processed photos      { sku, fp }          fp = fingerprint of the exact files the person saw
//   approve_reviewed  every listed unflagged product      { items: [{sku, fp}] }
//   reject            withdraw approvals of a product     { sku }
//   reject_replacement reject only a pending replacement  { sku, fp }          leaves existing approval and release intact
//   accept            accept a replacement photo          { sku, fp }          fp = first 16 hex of the waiting file's SHA-256
//   publish           build and switch to a new release   {}
// The approver's name comes from the website's signed-in session (never from the browser). A request that no longer matches (photo changed, held back,
// flagged, already handled) is refused and nothing is changed. Results are kept in requests/done/ for the screen to show.
import fs from 'node:fs';
import path from 'node:path';
import { acceptReplacements, rejectReplacement, waitingReplacement } from './accept.js';
import { loadCatalogue } from './catalogue.js';
import { atomicWrite, ensureDir, log, sha256 } from './fsutil.js';
import { approve, derivName, publish } from './pipeline.js';
import { acquireLock, isApproved, loadApprovals, loadLedger } from './state.js';

export const REQUEST_NAME = /^\d{8}T\d{6}Z-[0-9a-f]{8}\.json$/;
export const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, FP = /^[0-9a-f]{16}$/, BY = /^[\w .@-]{2,64}$/;
export const MAX_BYTES = 65536, MAX_ITEMS = 400, KEEP_DONE = 200;
const TYPES = new Set(['approve', 'approve_reviewed', 'reject', 'accept', 'reject_replacement', 'publish']);

// What the person approves is "these exact processed files": the fingerprint changes whenever any variant changes.
export const fingerprint = e => sha256((e?.outputs || []).filter(o => o.role === 'webp').sort((a, b) => a.size - b.size).map(o => `${o.size}:${o.sha256}`).join(',')).slice(0, 16);

export function parseRequest(text) {
  let r; try { r = JSON.parse(text); } catch { return { error: 'not valid JSON' }; }
  if (!r || typeof r !== 'object' || Array.isArray(r) || r.v !== 1 || !TYPES.has(r.type)) return { error: 'unknown request' };
  const allowed = new Set(['v', 'type', 'by', 'at', 'sku', 'fp', 'items', 'flagged_ok']);
  if (r.flagged_ok !== undefined && (r.flagged_ok !== true || r.type !== 'approve_reviewed')) return { error: 'invalid flagged_ok' };
  if (Object.keys(r).some(k => !allowed.has(k))) return { error: 'unexpected fields' };
  if (typeof r.by !== 'string' || !BY.test(r.by)) return { error: 'missing or invalid approver name' };
  if (['approve', 'reject', 'accept', 'reject_replacement'].includes(r.type) && !(typeof r.sku === 'string' && ID.test(r.sku))) return { error: 'invalid product id' };
  if (['approve', 'accept', 'reject_replacement'].includes(r.type) && !(typeof r.fp === 'string' && FP.test(r.fp))) return { error: 'missing fingerprint' };
  if (r.type === 'approve_reviewed') {
    if (!Array.isArray(r.items) || !r.items.length || r.items.length > MAX_ITEMS) return { error: `items must list 1 to ${MAX_ITEMS} products` };
    const seen = new Set();
    for (const i of r.items) { if (!i || typeof i !== 'object' || !ID.test(i.sku) || !FP.test(i.fp) || seen.has(i.sku) || Object.keys(i).length !== 2) return { error: 'invalid item list' }; seen.add(i.sku); }
  }
  return { request: r };
}

function approvable(ledger, cat, sku, fp) {
  const e = ledger.items[sku];
  if (!e || !['PENDING_APPROVAL', 'APPROVED'].includes(e.status) || !e.outputs?.some(o => o.role === 'webp')) return 'no processed photo is waiting for approval';
  if (!cat.items[sku]?.publish) return 'this photo is held back';
  if (fingerprint(e) !== fp) return 'the photo changed after it was shown; reload the page and review it again';
  return null;
}
const alreadyApproved = (cfg, e, sku) => { const ap = loadApprovals(cfg), w = e.outputs.filter(o => o.role === 'webp'); return w.length > 0 && w.every(o => isApproved(ap, sku, derivName(sku, o), o.sha256)); };

async function handle(cfg, r) {
  const ledger = loadLedger(cfg), cat = loadCatalogue(cfg);
  switch (r.type) {
    case 'approve': {
      const why = approvable(ledger, cat, r.sku, r.fp); if (why) return { ok: false, message: why };
      if (alreadyApproved(cfg, ledger.items[r.sku], r.sku)) return { ok: true, message: `${r.sku} was already approved` };
      return approve(cfg, { sku: r.sku, by: r.by }) ? { ok: true, message: `approved ${r.sku}` } : { ok: false, message: 'nothing was approved' };
    }
    case 'approve_reviewed': {
      let done = 0, skipped = 0;
      for (const i of r.items) {
        const e = ledger.items[i.sku];
        if (approvable(ledger, cat, i.sku, i.fp) || (e.flags?.length && !r.flagged_ok)) { skipped++; continue; }   // flagged photos need the person's explicit "I reviewed the flagged ones too" (flagged_ok) or a single approval
        if (alreadyApproved(cfg, e, i.sku) || approve(cfg, { sku: i.sku, by: r.by })) done++; else skipped++;
      }
      return { ok: done > 0, message: `approved ${done}${skipped ? `, skipped ${skipped} (changed, flagged or held back)` : ''}` };
    }
    case 'reject': {
      if (Object.values(ledger.drive).some(d => d.itemId === r.sku && waitingReplacement(d))) return { ok: false, message: 'a replacement is waiting; use Reject replacement to keep the current photo' };
      const e = ledger.items[r.sku]; if (!e) return { ok: false, message: 'unknown product' };
      approve(cfg, { sku: r.sku, reject: true }); return { ok: true, message: `rejected ${r.sku}; the website shows the category illustration` };
    }
    case 'reject_replacement': return rejectReplacement(cfg, { sku: r.sku, by: r.by, fp: r.fp });
    case 'accept': {
      const w = Object.values(ledger.drive).find(d => d.itemId === r.sku && d.status === 'CHECKSUM_MISMATCH' && d.reason === 'replacement_waiting_for_accept');
      if (!w) return { ok: false, message: 'no replacement photo is waiting for this product' };
      if (String(w.got || '').slice(0, 16) !== r.fp) return { ok: false, message: 'the uploaded file changed after it was shown; reload the page' };
      const out = acceptReplacements(cfg, { sku: r.sku, by: r.by, fp: r.fp });
      return out.accepted.includes(r.sku) ? { ok: true, message: `accepted the replacement for ${r.sku}; it is processed on the next pass and then needs approval` } : { ok: false, message: `not accepted: ${(out.skipped[0]?.reason || 'unknown').replace(/_/g, ' ')}` };
    }
    case 'publish': {
      const s = await publish(cfg);
      return { ok: true, message: `published release ${s.release} (${s.skus} photos live)` };
    }
  }
}

// The screen shows "photo worker checked in X ago" from this file, so a stopped timer or an outdated worker image is visible instead of a silent wait.
function heartbeat(cfg, extra = {}) { try { ensureDir(path.join(cfg.requestsDir, 'done')); atomicWrite(path.join(cfg.requestsDir, 'done', 'heartbeat.json'), JSON.stringify({ at: new Date().toISOString(), ...extra }) + '\n'); } catch { /* read-only or missing folder: the screen then says the worker has not checked in */ } }

// Keep checking every few seconds for `seconds` (the systemd timer starts this once a minute), so a button press is applied within seconds.
export async function watchRequests(cfg, seconds = 50, every = 5) {
  const end = Date.now() + seconds * 1000, total = { applied: 0, refused: 0, deferred: 0, ignored: 0, passes: 0 };
  do { const r = await applyRequests(cfg); for (const k of ['applied', 'refused']) total[k] += r[k]; total.deferred = r.deferred; total.ignored = r.ignored; total.passes++; if (Date.now() + every * 1000 >= end) break; await new Promise(res => setTimeout(res, every * 1000)); } while (Date.now() < end);
  return total;
}

export async function applyRequests(cfg, { max = 50 } = {}) {
  const dir = cfg.requestsDir, doneDir = path.join(dir, 'done'), out = { applied: 0, refused: 0, deferred: 0, ignored: 0 };
  if (!fs.existsSync(dir)) return out;
  heartbeat(cfg);
  const names = fs.readdirSync(dir).sort(); let release;
  try { release = acquireLock(cfg, 'process', 600e3); } catch (e) { if (e.code === 'LOCKED') return { ...out, deferred: names.filter(n => REQUEST_NAME.test(n)).length }; throw e; }
  try {
    ensureDir(doneDir); let n = 0;
    for (const name of names) {
      if (name === 'done') continue;
      const file = path.join(dir, name);
      if (!REQUEST_NAME.test(name)) { out.ignored++; continue; }
      if (n++ >= max) { out.deferred++; continue; }
      let res, req = null;
      try {
        const st = fs.lstatSync(file);
        if (!st.isFile() || st.size > MAX_BYTES) res = { ok: false, message: 'not an acceptable request file' };
        else { const p = parseRequest(fs.readFileSync(file, 'utf8')); if (p.error) res = { ok: false, message: p.error }; else { req = p.request; res = await handle(cfg, req); } }
      } catch (e) {
        if (e.code === 'LOCKED') { out.deferred++; continue; }                   // another job is running: leave the request for the next pass
        res = { ok: false, message: String(e.message || e).slice(0, 200) };
      }
      atomicWrite(path.join(doneDir, name), JSON.stringify({ request: req ? { type: req.type, by: req.by, sku: req.sku || null, count: req.items?.length || null, skus: req.items ? req.items.map(i => i.sku) : null, at: req.at || null } : null, ok: res.ok, message: res.message, handled_at: new Date().toISOString() }) + '\n');
      try { fs.unlinkSync(file); } catch { /* already gone */ }
      res.ok ? out.applied++ : out.refused++;
      log(res.ok ? 'info' : 'warn', 'photo request handled', { type: req?.type, sku: req?.sku, by: req?.by, ok: res.ok, message: res.message });
    }
    const done = fs.readdirSync(doneDir).filter(f => REQUEST_NAME.test(f)).sort();
    for (const f of done.slice(0, Math.max(0, done.length - KEEP_DONE))) { try { fs.unlinkSync(path.join(doneDir, f)); } catch { /* ignore */ } }
  } finally { release(); }
  return out;
}
