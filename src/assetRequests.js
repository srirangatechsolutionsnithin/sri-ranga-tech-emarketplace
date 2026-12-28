// Queue for the admin "Photos" buttons (approve / reject / accept / reject replacement / publish). The website never changes approvals or published files itself: it writes one
// small JSON file into the requests folder, and the assets worker (the only writer of approvals and releases) re-checks it against the exact photo the person
// saw and then applies it (assets-worker/requests.js; docs/assets/ADMIN_APPROVALS.md). Without ASSET_REQUESTS_DIR nothing can be queued.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isServicePhoto } from '../scripts/product-images.js';

export const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, FP = /^[0-9a-f]{16}$/, NAME = /^\d{8}T\d{6}Z-[0-9a-f]{8}\.json$/;
export const MAX_PENDING = 200, MAX_ITEMS = 400;

// Must match assets-worker/requests.js fingerprint(): the SHA-256 (16 hex) of the processed variants' sizes and checksums.
export const fingerprint = e => crypto.createHash('sha256').update((e?.outputs || []).filter(o => o.role === 'webp').sort((a, b) => a.size - b.size).map(o => `${o.size}:${o.sha256}`).join(',')).digest('hex').slice(0, 16);

// The approver's name is taken from the signed-in staff account (never from the browser) in the form the worker records: letters, digits, space . _ @ -
export const approverName = u => { const s = String(u?.email || u?.name || '').replace(/[^\w .@-]/g, '').trim().slice(0, 64); return s.length >= 2 ? s : null; };

const read = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } };
const list = dir => { try { return fs.readdirSync(dir).filter(n => NAME.test(n)).sort(); } catch { return null; } };

export function queueRequest(body, by, { requestsDir = process.env.ASSET_REQUESTS_DIR, now = new Date() } = {}) {
  if (!requestsDir) return { error: 'not_configured', status: 503 };
  if (!by) return { error: 'no_approver_name', status: 400 };
  const names = list(requestsDir); if (!names) return { error: 'not_configured', status: 503 };
  if (names.length >= MAX_PENDING) return { error: 'queue_full', status: 429 };
  const r = { v: 1, type: body.type, by, at: now.toISOString() };
  if (['approve', 'reject', 'accept', 'reject_replacement'].includes(body.type)) { if (!ID.test(body.sku || '')) return { error: 'invalid_sku', status: 400 }; r.sku = body.sku; }
  if (['approve', 'accept', 'reject_replacement'].includes(body.type)) { if (!FP.test(body.fp || '')) return { error: 'invalid_fingerprint', status: 400 }; r.fp = body.fp; }
  if (body.type === 'approve_reviewed') {
    const items = body.items;
    if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS || new Set(items.map(i => i?.sku)).size !== items.length || items.some(i => !ID.test(i?.sku || '') || !FP.test(i?.fp || ''))) return { error: 'invalid_items', status: 400 };
    r.items = items.map(i => ({ sku: i.sku, fp: i.fp }));
    if (body.flagged_ok === true) r.flagged_ok = true;   // only the "I reviewed the flagged photos too" confirmation sets this
  }
  if (!['approve', 'approve_reviewed', 'reject', 'accept', 'reject_replacement', 'publish'].includes(r.type)) return { error: 'invalid_type', status: 400 };
  // one waiting request per product and kind, one waiting publish, one waiting identical bulk list: a double click is not an error, it simply is already queued
  const key = x => x.type === 'publish' ? 'publish' : x.sku ? `${x.type}:${x.sku}` : `${x.type}:${(x.items || []).map(i => i.sku).sort().join(',')}:${x.flagged_ok ? 1 : 0}`;
  for (const n of names) { const o = read(path.join(requestsDir, n), null); if (o && o.type === r.type && key(o) === key(r)) return { ok: true, duplicate: true, id: n.replace(/\.json$/, '') }; }
  const name = `${now.toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}Z-${crypto.randomBytes(4).toString('hex')}.json`;
  try { fs.writeFileSync(path.join(requestsDir, name), JSON.stringify(r) + '\n', { flag: 'wx', mode: 0o640 }); }
  catch (e) { return { error: e.code === 'EACCES' || e.code === 'EROFS' ? 'not_writable' : 'write_failed', status: 503 }; }
  return { ok: true, id: name.replace(/\.json$/, '') };
}

// What the screen shows next to the buttons: requests still waiting for the worker, and the last results.
export function requestStatus({ requestsDir = process.env.ASSET_REQUESTS_DIR, kind, pendingLimit = 100, recentLimit = 15 } = {}) {
  if (!requestsDir) return { enabled: false, pending: [], recent: [], worker_at: null };
  const names = list(requestsDir); if (!names) return { enabled: false, pending: [], recent: [], worker_at: null };
  const section = o => {
    if (!kind || o.type === 'publish') return o;
    const matches = id => kind === 'service' ? isServicePhoto(id) : !isServicePhoto(id);
    if (o.sku) return matches(o.sku) ? o : null;
    const original = Array.isArray(o.items) ? o.items : Array.isArray(o.skus) ? o.skus.map(sku => ({ sku })) : null;
    if (!original) return null; // older bulk history without IDs cannot be safely attributed
    const items = original.filter(i => i?.sku && matches(i.sku));
    return items.length ? { ...o, items, mixed: items.length !== original.length } : null;
  };
  // Filter by section before applying display limits. A publish is shared; a
  // historical mixed bulk request shows only the relevant item count in each tab.
  const pending = names.map(n => {
    const o = section(read(path.join(requestsDir, n), {})); if (!o) return null;
    return { id: n.replace(/\.json$/, ''), type: o.type || null, sku: o.sku || null, skus: o.items ? o.items.map(i => i.sku).slice(0, 400) : null, count: o.items?.length || null, by: o.by || null, at: o.at || null };
  }).filter(Boolean).slice(-Math.max(1, Math.min(MAX_PENDING, pendingLimit)));
  const done = recentLimit > 0 ? list(path.join(requestsDir, 'done')) || [] : [];
  const recent = [];
  for (const n of done.slice(-200).reverse()) {
    const o = read(path.join(requestsDir, 'done', n), {}), r = section(o.request || {}); if (!r) continue;
    recent.push({ id: n.replace(/\.json$/, ''), type: r.type || null, sku: r.sku || null, skus: r.items ? r.items.map(i => i.sku) : null, count: r.items?.length || r.count || null, by: r.by || null, ok: !!o.ok, message: (r.mixed ? 'Shared bulk request result: ' : '') + String(o.message || '').slice(0, 200), at: o.handled_at || null });
    if (recent.length >= Math.min(200, recentLimit)) break;
  }
  const hb = read(path.join(requestsDir, 'done', 'heartbeat.json'), null);
  return { enabled: true, pending, recent, worker_at: typeof hb?.at === 'string' ? hb.at : null, now: new Date().toISOString() };
}

// Compact, section-scoped queue check; no catalogue, history or image payload.
export function queueSummary(queue) {
  return { enabled: queue.enabled, pending_count: queue.pending.length, token: crypto.createHash('sha256').update(queue.pending.map(x => x.id).sort().join(',')).digest('hex'), worker_at: queue.worker_at || null, now: queue.now || null };
}

// Review images: the processed variant (or the original side) of a photo that is waiting for approval. Only files the ledger names, inside the staging folder.
export function previewFile(id, which, { stagingDir = process.env.ASSET_STAGING_DIR, stateDir = process.env.ASSET_STATE_DIR } = {}) {
  if (!stagingDir || !stateDir || !ID.test(id || '') || !['before', 'after'].includes(which)) return null;
  const e = read(path.join(stateDir, 'ledger.json'), null)?.items?.[id];
  if (!e || !['PENDING_APPROVAL', 'APPROVED'].includes(e.status)) return null;
  let name;
  if (which === 'before') name = `${id.toLowerCase()}.before.webp`;
  else { const w = (e.outputs || []).filter(o => o.role === 'webp').sort((a, b) => a.size - b.size), o = w[w.length - 1]; name = o?.file; }
  if (!name || !/^[A-Za-z0-9._-]{1,120}\.webp$/.test(name)) return null;
  const dir = path.join(path.resolve(stagingDir), id), file = path.join(dir, name);
  if (path.dirname(file) !== dir) return null;
  try { const st = fs.lstatSync(file); return st.isFile() && st.size < 8 * 1048576 ? file : null; } catch { return null; }
}
