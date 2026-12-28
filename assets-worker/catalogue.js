// Catalogue = the committed db/product-images.json (one main photo per SKU) + an optional overlay of EXTRA photos kept in the worker's state folder
// (extras.json), so adding gallery photos never edits a tracked file. An extra photo is an item with the id "<SKU>.g<2..6>". It is processed, reviewed and
// approved exactly like a main photo (explicit approval of that exact id + file + SHA-256); only the published manifest supplies gallery views to storefront cards and product pages.
import fs from 'node:fs';
import path from 'node:path';
import { NAME, magic, sha, isServicePhoto, photoIdFromName } from '../scripts/product-images.js';
import { atomicWrite, log, readJson } from './fsutil.js';

export const GALLERY = /^(.+)\.g([2-6])$/;
export const isExtra = id => GALLERY.test(id);
const stem = f => f.replace(/\.[^.]+$/, '');

// Layers on top of the committed catalogue, all kept in the worker's state folder (never in git):
//   drive-items.json  main/extra photos found in Drive for products that had none (recorded by sync from the downloaded, verified bytes)
//   overrides.json    REPLACEMENT photos a named person has accepted (new bytes for a product that already had a verified photo)
//   extras.json       gallery photos found next to the originals (scanExtras)
// Approvals are keyed by SHA-256, so a replaced photo needs a fresh approval automatically.
export function loadCatalogue(cfg) {
  const base = readJson(cfg.catalogueFile), items = { ...base.items }, used = new Set(Object.values(base.items).map(i => i.file));
  const bad = id => log('warn', 'ignoring an invalid photo entry', { id });
  const valid = it => NAME.test(it?.file || '') && /^[0-9a-f]{64}$/.test(it.sha256 || '') && it.w > 0 && it.h > 0;
  const products = photoIds(cfg);
  for (const [id, it] of Object.entries(readJson(cfg.driveItemsFile, null)?.items || {})) {                 // main photos for products that had none
    if (GALLERY.test(id)) continue;
    if (items[id] || !products.has(id) || !valid(it) || used.has(it.file)) { bad(id); continue; }
    used.add(it.file); items[id] = { ...it };
  }
  const extras = { ...(readJson(cfg.extrasFile, null)?.items || {}), ...Object.fromEntries(Object.entries(readJson(cfg.driveItemsFile, null)?.items || {}).filter(([id]) => GALLERY.test(id))) };
  for (const [id, it] of Object.entries(extras)) {
    const m = GALLERY.exec(id);
    if (!m || !items[m[1]] || items[m[1]].publish === false || items[id] || !valid(it) || used.has(it.file)) { bad(id); continue; }
    used.add(it.file); items[id] = { ...it, parent: m[1] };
  }
  for (const [id, o] of Object.entries(readJson(cfg.overridesFile, null)?.items || {})) {                    // accepted replacements
    const cur = items[id]; if (!cur || cur.publish === false || !valid(o) || (o.file !== cur.file && used.has(o.file))) { bad(id); continue; }
    used.add(o.file); items[id] = { ...cur, file: o.file, w: o.w, h: o.h, sha256: o.sha256, flags: [...new Set([...(cur.flags || []), 'drive_upload_confirm_source_rights'])], replaced: { by: o.by, at: o.at, previous_sha256: o.previous_sha256 } };
  }
  return { ...base, items };
}

// Product ids that photos may belong to: the committed product catalogue (db/catalogue.json). Unknown names are never mapped.
export const productIds = cfg => new Set((readJson(cfg.productsFile, { P: [] }).P || []).map(p => String(p.id).toUpperCase()));
export const serviceIds = cfg => new Set((readJson(cfg.productsFile, { S: [] }).S || []).map(p => String(p.id).toUpperCase()));
export const photoIds = cfg => new Set([...productIds(cfg), ...serviceIds(cfg)]);
export { isServicePhoto }; // committed service IDs use this disjoint namespace

// Decides what a Drive file name means. Accepted names: the catalogue's own file names (brand__model.png), or the product id
// (SRTS-AP-CIS-CW9162.jpg), or product id + __2..__6 for extra photos. Returns { kind, id, file } or { kind:'unmapped', reason }.
// kinds: existing (same name as a catalogue photo), new (product has no photo yet), replace (product already has a verified photo with other bytes/name), extra.
export function mapDriveName(cfg, cat, name) {
  const byFile = Object.entries(cat.items).find(([, i]) => i.file === name);
  if (byFile) return { kind: isExtra(byFile[0]) ? 'extra' : 'existing', id: byFile[0], file: name };
  const m = photoIdFromName(name); if (!m) return { kind: 'unmapped', reason: 'unrecognised_name' };
  const sku = m.id; if (!photoIds(cfg).has(sku)) return { kind: 'unmapped', reason: isServicePhoto(sku) ? 'name_is_not_a_service_id' : 'name_is_not_a_product_id' };
  const main = cat.items[sku];
  if (m.slot) {
    if (!main) return { kind: 'unmapped', reason: 'extra_needs_a_main_photo_first' };
    if (main.publish === false) return { kind: 'unmapped', reason: 'held_back_product' };
    const id = `${sku}.g${m.slot}`; return { kind: 'extra', id, file: name, exists: !!cat.items[id] };
  }
  if (!main) return { kind: 'new', id: sku, file: name };
  if (main.publish === false) return { kind: 'unmapped', reason: 'held_back_product' };
  return { kind: 'replace', id: sku, file: name };
}

// Image size from the file header (no image library needed here).
export function imageSize(b, ext) {
  try {
    if (ext === 'png') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (ext === 'jpg') { for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const t = b[i + 1]; if (t >= 0xc0 && t <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(t)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + b.readUInt16BE(i + 2); } }
    if (ext === 'webp') {
      const k = b.subarray(12, 16).toString();
      if (k === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
      if (k === 'VP8L') { const v = b.readUInt32LE(21); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
      if (k === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    }
    if (ext === 'avif') { const i = b.indexOf('ispe'); if (i > 0) return { w: b.readUInt32BE(i + 8), h: b.readUInt32BE(i + 12) }; }
  } catch { /* unreadable header */ }
  return null;
}

// Finds <main-file-stem>__<2..6>.<ext> files in dir. Returns what would be added; nothing is approved or published by this.
export function scanExtras(cfg, dir = cfg.originalsDir) {
  const base = loadCatalogue(cfg), have = readJson(cfg.extrasFile, { v: 1, items: {} }).items || {}, byStem = new Map();
  for (const [id, it] of Object.entries(base.items)) if (!isExtra(id)) byStem.set(stem(it.file), [id, it]);
  const add = {}, skipped = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const m = /^(.+)__([2-6])\.(avif|webp|png|jpg)$/.exec(name); if (!m) continue;
    const parent = byStem.get(m[1]); if (!parent) { skipped.push([name, 'no_matching_product']); continue; }
    if (!parent[1].publish) { skipped.push([name, 'parent_photo_held_back']); continue; }
    const f = path.join(dir, name), st = fs.lstatSync(f);
    if (!st.isFile() || st.size === 0 || st.size > cfg.limits.maxFileBytes) { skipped.push([name, 'size_not_allowed']); continue; }
    const b = fs.readFileSync(f); if (magic(b) !== m[3]) { skipped.push([name, 'content_type_mismatch']); continue; }
    const d = imageSize(b, m[3]); if (!d || !(d.w > 0 && d.h > 0)) { skipped.push([name, 'unreadable_size']); continue; }
    const id = `${parent[0]}.g${m[2]}`;
    add[id] = { file: name, w: d.w, h: d.h, sha256: sha(b), alt: `${parent[1].alt} – photo ${m[2]}`, source_kind: 'staff_supplied_extra', flags: ['extra_photo_confirm_source_rights'], publish: true };
  }
  const changed = Object.entries(add).filter(([id, it]) => have[id]?.sha256 !== it.sha256).map(([id]) => id);
  return { add, changed, skipped };
}

export function writeExtras(cfg, add) {
  const cur = readJson(cfg.extrasFile, { v: 1, items: {} }); cur.items = { ...cur.items, ...add };
  atomicWrite(cfg.extrasFile, JSON.stringify({ v: 1, items: Object.fromEntries(Object.entries(cur.items).sort(([a], [b]) => a.localeCompare(b))) }, null, 1) + '\n');
}
