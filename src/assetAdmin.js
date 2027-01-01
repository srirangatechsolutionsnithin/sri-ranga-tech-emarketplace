// Read-only overview of product photos for the admin "Photos" screen. It only READS what the assets worker wrote (ledger.json, approvals.json) plus the
// active manifest; it never writes, never approves, never runs the worker. Approving stays on the worker command line on purpose: the internet-facing
// api must not be able to change what is published. Everything degrades to "not available" when the worker folders are not mounted.
import { parseListPageSize } from './listPagination.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fingerprint, requestStatus, queueSummary, MAX_PENDING } from './assetRequests.js';
import { SERVICE_PHOTO_SCHEMA, isServicePhoto, photoIdFromName } from '../scripts/product-images.js';

const read = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } };
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const PROBLEM = new Set(['FAILED', 'QUARANTINED', 'CHECKSUM_MISMATCH', 'SOURCE_MISSING']);
const GALLERY = /^(.+)\.g([2-6])$/;
const waitingReplacement = d => d.status === 'CHECKSUM_MISMATCH' && d.reason === 'replacement_waiting_for_accept';

// A processed photo a person can approve now: processed, not held back, and not already approved file for file (a live product can have a newer version waiting).
const waitingForApproval = (l, a, sku, c) => {
  const w = (l?.outputs || []).filter(o => o.role === 'webp');
  if (!l || l.status !== 'PENDING_APPROVAL' || !w.length || c.publish === false) return false;
  return !w.every(o => { const x = a?.[`${sku.toLowerCase()}.${o.size}.${o.sha256.slice(0, 8)}.webp`]; return x && x.sha256 === o.sha256 && x.by; });
};

export function assetOverview({ kind = 'product', stateDir = process.env.ASSET_STATE_DIR, publishedDir = process.env.ASSET_PUBLISHED_DIR, catalogueFile = path.join(ROOT, 'db', 'product-images.json'),
  productsFile = path.join(ROOT, 'db', 'catalogue.json'), bundledManifest = path.join(ROOT, 'assets', 'store', 'product-images', 'manifest.json'), requestsDir = process.env.ASSET_REQUESTS_DIR, view = null, page = 1, pageSize, q = '', filter = 'all' } = {}) {
  // Snapshot the queue first: if a worker completes during the following ledger read,
  // the pending token will change and the portal will refresh the current page.
  const queue = requestStatus({ kind, requestsDir, ...(view ? { pendingLimit: MAX_PENDING, recentLimit: view === 'requests' ? 200 : 0 } : {}) });
  const services = new Map((read(productsFile, { S: [] }).S || []).map(i => [i.id, i]));
  const service = kind === 'service', inSection = id => service ? services.has(String(id).split('.g')[0]) : !isServicePhoto(id);
  const cat = Object.fromEntries(Object.entries(read(catalogueFile, { items: {} }).items || {}).filter(([id]) => inSection(id)));
  // Include every known service, even before its first upload; placeholders are never publishable.
  if (service) for (const [id, item] of services) cat[id] ||= { alt: item.n, no_upload: true };
  const driveItems = (stateDir && read(path.join(stateDir, 'drive-items.json'), null)?.items) || {};
  const extras = { ...((stateDir && read(path.join(stateDir, 'extras.json'), null)?.items) || {}), ...Object.fromEntries(Object.entries(driveItems).filter(([id]) => GALLERY.test(id))) };
  for (const [id, it] of Object.entries(driveItems)) if (!GALLERY.test(id) && inSection(id) && (!cat[id] || cat[id].no_upload)) cat[id] = { ...it, alt: it.alt || id, from_drive: true };   // products whose first photo came from Drive
  const pubManifest = publishedDir ? read(path.join(publishedDir, 'manifest.json'), null) : null;
  const manifest = pubManifest || read(bundledManifest, { base: '/assets/store/product-images/', i: {} });
  const led = stateDir ? read(path.join(stateDir, 'ledger.json'), null) : null, ap = stateDir ? read(path.join(stateDir, 'approvals.json'), null) : null;
  const items = [], counts = { catalogue: 0, live: 0, pending: 0, approved_not_live: 0, problem: 0, held: 0, rejected: 0, no_photo: 0, flagged: 0 };
  const galleryLive = {}; let extraLive = 0;
  for (const id of Object.keys(manifest.i || {}).filter(inSection)) { const m = /^(.+)\.g[2-6]$/.exec(id); if (m) { galleryLive[m[1]] = (galleryLive[m[1]] || 0) + 1; extraLive++; } }
  // Keep product totals separate from gallery rows, which are independent reviewable photos.
  const galleryItems = [], reviewCounts = { approve: 0, accept: 0, processing: 0, approved_not_live: 0, flagged: 0 };
  // A rejection is tied to exact bytes, not the filename or the Drive file ID.
  // Old ledgers may still contain a waiting entry for the rejected digest.
  const driveRows = Object.entries(led?.drive || {}).map(([driveId, d]) => {
    const rejected = waitingReplacement(d) && /^[0-9a-f]{64}$/.test(d.got || '') && led?.rejectedReplacements?.[`${d.itemId}:${d.got}`];
    return { ...d, driveId, ...(rejected ? { status: 'REPLACEMENT_REJECTED', reason: 'replacement_rejected_by_reviewer' } : {}) };
  });
  const waitingById = new Map();
  for (const d of driveRows) if (waitingReplacement(d) && !waitingById.has(d.itemId)) waitingById.set(d.itemId, d);
  const galleryCounts = {};
  for (const id of Object.keys(extras)) { const m = GALLERY.exec(id); if (m && cat[m[1]] && !cat[m[1]].no_upload) galleryCounts[m[1]] = (galleryCounts[m[1]] || 0) + 1; }
  const row = (sku, c, parent = null, slot = null) => {
    const l = led?.items?.[sku], a = ap?.items?.[sku], live = manifest.i?.[sku];
    const first = a ? Object.values(a)[0] : null;
    const waiting = waitingById.get(sku);
    const held = c.publish === false || (parent && cat[parent]?.publish === false);
    const accept_fp = !held && /^[0-9a-f]{64}$/.test(waiting?.got || '') ? waiting.got.slice(0, 16) : null;
    // Never approve the previous photo while a different upload is awaiting acceptance.
    const approve_fp = !held && !waiting && waitingForApproval(l, a, sku, c) ? fingerprint(l) : null;
    const outputs = (l?.outputs || []).filter(o => o.role === 'webp');
    const approvedCurrent = outputs.length > 0 && outputs.every(o => { const x = a?.[`${sku.toLowerCase()}.${o.size}.${o.sha256.slice(0, 8)}.webp`]; return x?.sha256 === o.sha256 && x.by; });
    const manifestMatches = !!live && outputs.some(o => o.sha256.slice(0, 8) === live[3]);
    let state;
    if (held) state = 'held';
    else if (live) state = 'live';
    else if (l?.status === 'REJECTED') state = 'rejected';
    else if (l && PROBLEM.has(l.status)) state = 'problem';
    else if (a && Object.keys(a).length) state = 'approved_not_live';
    else if (!l && (c.from_drive || parent)) state = 'pending';
    else if (['PENDING_APPROVAL', 'APPROVED', 'PENDING_REPROCESS'].includes(l?.status)) state = 'pending';
    else state = 'no_photo';
    let review_state = null;
    if (!held) {
      if (waiting) review_state = 'accept';
      else if (approve_fp) review_state = 'approve';
      else if (l?.status === 'PENDING_REPROCESS' || (!l && !live && (c.from_drive || parent))) review_state = 'processing';
      else if (approvedCurrent && !manifestMatches) review_state = 'approved_not_live';
      else if (l && PROBLEM.has(l.status)) review_state = 'problem';
    }
    const flags = l?.flags || [];
    const best = Array.isArray(manifest.s?.[sku]) ? [...manifest.s[sku]].filter(v => Array.isArray(v) && Number.isFinite(v[0]) && /^[\w.-]+\.(avif|webp|png|jpg)$/.test(v[1])).sort((a,b) => b[0] - a[0])[0] : null;
    const full = live ? `${manifest.base}${best?.[1] || live[0]}?v=${live[3]}` : null;
    if (Object.hasOwn(reviewCounts, review_state)) reviewCounts[review_state]++;
    if ((approve_fp || accept_fp) && flags.length) reviewCounts.flagged++;
    const replacement_id = accept_fp && /^[A-Za-z0-9_-]{1,128}$/.test(waiting.driveId) ? waiting.driveId : null;
    return { sku, parent_sku: parent, gallery_slot: slot, name: c.alt || (parent ? `${cat[parent].alt || parent} – photo ${slot}` : sku), state, review_state, status: l?.status || null,
      reason: waiting ? 'replacement photo uploaded, waiting for accept' : l?.reason || c.hold_reason || (review_state === 'processing' ? 'uploaded to Drive, waiting for processing' : null), flags, approved_by: first?.by || null, approved_at: first?.at || null,
      approve_fp, accept_fp, replacement_id, replacement_name: waiting?.name || null, approved_kind: first?.kind || null, extra_live: parent ? 0 : galleryLive[sku] || 0, extra_candidates: parent ? 0 : galleryCounts[sku] || 0, thumb: live ? `${manifest.base}${live[0]}?v=${live[3]}` : null, full, w: live?.[1] || null, h: live?.[2] || null };
  };
  for (const [sku, c] of Object.entries(cat)) {
    const i = row(sku, c); counts.catalogue++; counts[i.state]++; if (i.flags.length && i.state !== 'live') counts.flagged++; items.push(i);
  }
  for (const [id, c] of Object.entries(extras)) { const m = GALLERY.exec(id); if (m && cat[m[1]] && !cat[m[1]].no_upload) galleryItems.push(row(id, c, m[1], Number(m[2]))); }
  const order = { problem: 0, pending: 1, approved_not_live: 2, rejected: 3, no_photo: 4, held: 5, live: 6 };
  items.sort((x, y) => (order[x.state] - order[y.state]) || (y.flags.length - x.flags.length) || x.sku.localeCompare(y.sku));
  galleryItems.sort((x, y) => x.sku.localeCompare(y.sku));
  const jobs = (led?.jobs || []).slice(-6).reverse().map(j => ({ type: j.type, mode: j.mode || null, finished: j.finished, failed: j.failed ?? 0, downloaded: j.downloaded ?? null, published: j.published ?? null }));
  const uploads = driveRows.filter(d => service === (isServicePhoto(d.itemId) || isServicePhoto(d.name))).filter(d => ['UNMAPPED', 'CHECKSUM_MISMATCH', 'QUARANTINED', 'FAILED', 'DUPLICATE_NAME', 'SOURCE_MISSING', 'REPLACEMENT_REJECTED'].includes(d.status))
    .map(d => {
      const id = photoIdFromName(d.name)?.id;
      const needs_resync = service && services.has(id) && d.status === 'UNMAPPED' && ['name_is_not_a_product_id', 'name_is_not_a_service_id'].includes(d.reason);
      return { id: /^[A-Za-z0-9_-]{1,128}$/.test(d.driveId) ? d.driveId : null, name: d.name, status: d.status, reason: d.reason || null, by: d.by || null, modified: d.modified || null, item: d.itemId || null, needs_resync };
    }).sort((x, y) => String(y.modified).localeCompare(String(x.modified)) || String(x.id).localeCompare(String(y.id)) || String(x.name).localeCompare(String(y.name)));
  let catalogue_match = null;
  if (led?.catalogueFingerprint) { try { const fp = crypto.createHash('sha256').update(fs.readFileSync(productsFile)).update(fs.readFileSync(catalogueFile)).digest('hex'); catalogue_match = fp === led.catalogueFingerprint; } catch { /* cannot compare */ } }
  const service_sync_current = led ? led.servicePhotoSchema === SERVICE_PHOTO_SCHEMA : null;
  const result = { kind, queue, uploads, catalogue_match, service_sync_current, service_sync_schema: led?.servicePhotoSchema || null, expected_service_sync_schema: SERVICE_PHOTO_SCHEMA, gallery_items: galleryItems, review_counts: reviewCounts, extra_photos_live: extraLive, worker_state: !!led, published_manifest: !!pubManifest, release: manifest.release || null, counts, items, jobs,
    hint: stateDir ? (led ? null : 'The worker has not run yet (no ledger found).') : 'Worker state is not mounted into the website container; showing the live release only.' };
  if (!view) return { ...result, uploads: uploads.slice(0, 100) };
  return paginateAssetOverview(result, { view, page, pageSize, q, filter });
}

// Keep the legacy overview for non-paged consumers. The Photos UI requests exactly
// one workflow and a bounded page; counts and searches cover the entire section.
export const ASSET_VIEWS = ['accept', 'approve', 'processing', 'problems', 'drive', 'requests', 'catalogue'];
export const ASSET_FILTERS = ['all', 'attention', 'gallery', 'live', 'no_photo', 'held', 'approved_not_live', 'flagged', 'pending', 'rejected'];
export const ASSET_PAGE_SIZE = 24;
const displayId = i => i.parent_sku ? `${i.parent_sku}__${i.gallery_slot}` : i.sku;
const problem = i => i.review_state === 'problem' || (!i.review_state && ['problem', 'rejected'].includes(i.state));
const workflow = (i, view) => view === 'accept' ? i.review_state === 'accept' || !!i.accept_fp
  : view === 'approve' ? !!i.approve_fp && !i.accept_fp && i.review_state !== 'accept'
  : view === 'processing' ? i.review_state === 'processing' : view === 'problems' ? problem(i) : view === 'catalogue';
const catalogueFilter = (i, filter) => filter === 'all' || (filter === 'gallery' ? !!i.parent_sku : filter === 'flagged' ? !!i.flags?.length
  : filter === 'attention' ? !!i.review_state || ['problem', 'pending', 'approved_not_live', 'rejected'].includes(i.state)
  : i.state === filter || i.review_state === filter);
const priority = i => i.accept_fp ? 0 : i.approve_fp ? 1 : i.review_state ? 2 : 3;
export function paginateAssetOverview(r, { view, page, pageSize, q, filter }) {
  const rows = [...r.items, ...r.gallery_items];
  const query = typeof q === 'string' ? q.trim().slice(0, 80).toLowerCase() : '';
  const includes = (...values) => !query || values.some(x => String(x ?? '').toLowerCase().includes(query));
  const tab_counts = Object.fromEntries(['accept', 'approve', 'processing', 'problems', 'catalogue'].map(v => [v, rows.filter(i => workflow(i, v)).length]));
  tab_counts.drive = r.uploads.length;
  const queue = queueSummary(r.queue);
  tab_counts.requests = queue.pending_count; // number queued, not the size of the recent history
  let matches;
  if (view === 'drive') matches = r.uploads.filter(u => includes(u.name, u.item, u.status, u.reason, String(u.reason || '').replace(/_/g, ' '), String(u.status || '').replace(/_/g, ' ')));
  else if (view === 'requests') matches = [...r.queue.pending.slice().reverse().map(x => ({ ...x, pending: true })), ...r.queue.recent.map(x => ({ ...x, pending: false }))]
    .filter(x => includes(x.type, x.sku, x.by, x.message, ...(x.skus || [])));
  else matches = rows.filter(i => workflow(i, view) && (view !== 'catalogue' || catalogueFilter(i, filter)) && includes(i.sku, displayId(i), i.name))
    .sort((a, b) => priority(a) - priority(b) || a.sku.localeCompare(b.sku));
  const size = parseListPageSize(pageSize, ASSET_PAGE_SIZE) || ASSET_PAGE_SIZE;
  const total = matches.length, pages = Math.max(1, Math.ceil(total / size));
  const requested = Number(page), number = Number.isSafeInteger(requested) ? Math.min(pages, Math.max(1, requested)) : 1;
  const slice = matches.slice((number - 1) * size, number * size);
  const photoRows = ['drive', 'requests'].includes(view) ? [] : slice;
  const pendingSkus = new Set(r.queue.pending.flatMap(x => x.sku ? [x.sku] : x.skus || []));
  return { ...r, view, filter: view === 'catalogue' ? filter : 'all', queue, tab_counts, page_info: { number, size, total, pages },
    items: photoRows.filter(i => !i.parent_sku), gallery_items: photoRows.filter(i => i.parent_sku),
    uploads: view === 'drive' ? slice : [], requests: view === 'requests' ? slice : [],
    queued_skus: photoRows.filter(i => pendingSkus.has(i.sku)).map(i => i.sku) };
}
