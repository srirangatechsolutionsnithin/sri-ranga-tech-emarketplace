// Read-only overview of product photos for the admin "Photos" screen. It only READS what the assets worker wrote (ledger.json, approvals.json) plus the
// active manifest; it never writes, never approves, never runs the worker. Approving stays on the worker command line on purpose: the internet-facing
// api must not be able to change what is published. Everything degrades to "not available" when the worker folders are not mounted.
import fs from 'node:fs';
import path from 'node:path';
import { fingerprint, requestStatus } from './assetRequests.js';

const read = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } };
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const PROBLEM = new Set(['FAILED', 'QUARANTINED', 'CHECKSUM_MISMATCH', 'SOURCE_MISSING']);

// A processed photo a person can approve now: processed, not held back, and not already approved file for file (a live product can have a newer version waiting).
const waitingForApproval = (l, a, sku, c) => {
  const w = (l?.outputs || []).filter(o => o.role === 'webp');
  if (!l || l.status !== 'PENDING_APPROVAL' || !w.length || c.publish === false) return false;
  return !w.every(o => { const x = a?.[`${sku.toLowerCase()}.${o.size}.${o.sha256.slice(0, 8)}.webp`]; return x && x.sha256 === o.sha256 && x.by; });
};

export function assetOverview({ stateDir = process.env.ASSET_STATE_DIR, publishedDir = process.env.ASSET_PUBLISHED_DIR, catalogueFile = path.join(ROOT, 'db', 'product-images.json'),
  bundledManifest = path.join(ROOT, 'assets', 'store', 'product-images', 'manifest.json') } = {}) {
  const cat = read(catalogueFile, { items: {} }).items || {}, extras = (stateDir && read(path.join(stateDir, 'extras.json'), null)?.items) || {};
  if (stateDir) for (const [id, it] of Object.entries(read(path.join(stateDir, 'drive-items.json'), { items: {} }).items || {})) if (!/\.g[2-6]$/.test(id) && !cat[id]) cat[id] = { alt: it.alt || id, publish: true, from_drive: true };   // products whose first photo came from Drive
  const pubManifest = publishedDir ? read(path.join(publishedDir, 'manifest.json'), null) : null;
  const manifest = pubManifest || read(bundledManifest, { base: '/assets/store/product-images/', i: {} });
  const led = stateDir ? read(path.join(stateDir, 'ledger.json'), null) : null, ap = stateDir ? read(path.join(stateDir, 'approvals.json'), null) : null;
  const items = [], counts = { catalogue: 0, live: 0, pending: 0, approved_not_live: 0, problem: 0, held: 0, rejected: 0, no_photo: 0, flagged: 0 };
  const galleryLive = {}; let extraLive = 0;
  for (const id of Object.keys(manifest.i || {})) { const m = /^(.+)\.g[2-6]$/.exec(id); if (m) { galleryLive[m[1]] = (galleryLive[m[1]] || 0) + 1; extraLive++; } }
  for (const [sku, c] of Object.entries(cat)) {
    counts.catalogue++;
    const l = led?.items?.[sku], a = ap?.items?.[sku], live = manifest.i?.[sku];
    const first = a ? Object.values(a)[0] : null;
    const waiting = Object.values(led?.drive || {}).find(d => d.itemId === sku && d.status === 'CHECKSUM_MISMATCH');
    let state;
    if (c.publish === false) state = 'held';
    else if (live) state = 'live';
    else if (l?.status === 'REJECTED') state = 'rejected';
    else if (l && PROBLEM.has(l.status)) state = 'problem';
    else if (a && Object.keys(a).length) state = 'approved_not_live';
    else if (!l && c.from_drive) state = 'pending';
    else if (l?.status === 'PENDING_APPROVAL' || l?.status === 'APPROVED') state = 'pending';
    else state = 'no_photo';
    counts[state]++; if (l?.flags?.length && state !== 'live') counts.flagged++;
    items.push({ sku, name: c.alt || sku, state, status: l?.status || null, reason: waiting ? 'replacement photo uploaded, waiting for accept' : l?.reason || c.hold_reason || (c.from_drive && !l ? 'uploaded to Drive, waiting for processing' : null), flags: l?.flags || [], approved_by: first?.by || null, approved_at: first?.at || null,
      approve_fp: waitingForApproval(l, a, sku, c) ? fingerprint(l) : null, accept_fp: waiting ? String(waiting.got || '').slice(0, 16) || null : null, approved_kind: first?.kind || null, extra_live: galleryLive[sku] || 0, extra_candidates: Object.keys(extras).filter(k => k.startsWith(sku + '.g')).length, thumb: live ? `${manifest.base}${live[0]}?v=${live[3]}` : null, w: live?.[1] || null, h: live?.[2] || null });
  }
  const order = { problem: 0, pending: 1, approved_not_live: 2, rejected: 3, no_photo: 4, held: 5, live: 6 };
  items.sort((x, y) => (order[x.state] - order[y.state]) || (y.flags.length - x.flags.length) || x.sku.localeCompare(y.sku));
  const jobs = (led?.jobs || []).slice(-6).reverse().map(j => ({ type: j.type, mode: j.mode || null, finished: j.finished, failed: j.failed ?? 0, downloaded: j.downloaded ?? null, published: j.published ?? null }));
  const uploads = Object.values(led?.drive || {}).filter(d => ['UNMAPPED', 'CHECKSUM_MISMATCH', 'QUARANTINED', 'FAILED', 'DUPLICATE_NAME', 'SOURCE_MISSING'].includes(d.status))
    .map(d => ({ name: d.name, status: d.status, reason: d.reason || null, by: d.by || null, modified: d.modified || null, item: d.itemId || null })).sort((x, y) => String(y.modified).localeCompare(String(x.modified))).slice(0, 100);
  const queue = requestStatus();
  return { queue, uploads, extra_photos_live: extraLive, worker_state: !!led, published_manifest: !!pubManifest, release: manifest.release || null, counts, items, jobs,
    hint: stateDir ? (led ? null : 'The worker has not run yet (no ledger found).') : 'Worker state is not mounted into the website container; showing the live release only.' };
}
