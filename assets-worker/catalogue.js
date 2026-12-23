// Catalogue = the committed db/product-images.json (one main photo per SKU) + an optional overlay of EXTRA photos kept in the worker's state folder
// (extras.json), so adding gallery photos never edits a tracked file. An extra photo is an item with the id "<SKU>.g<2..6>". It is processed, reviewed and
// approved exactly like a main photo (explicit approval of that exact id + file + SHA-256); the storefront cards never use it, product pages show it.
import fs from 'node:fs';
import path from 'node:path';
import { NAME, magic, sha } from '../scripts/product-images.js';
import { atomicWrite, log, readJson } from './fsutil.js';

export const GALLERY = /^(.+)\.g([2-6])$/;
export const isExtra = id => GALLERY.test(id);
const stem = f => f.replace(/\.[^.]+$/, '');

export function loadCatalogue(cfg) {
  const base = readJson(cfg.catalogueFile), ex = readJson(cfg.extrasFile, null);
  if (!ex?.items) return base;
  const items = { ...base.items }, used = new Set(Object.values(base.items).map(i => i.file));
  for (const [id, it] of Object.entries(ex.items)) {
    const m = GALLERY.exec(id);
    if (!m || !base.items[m[1]] || items[id] || !NAME.test(it?.file || '') || used.has(it.file) || !/^[0-9a-f]{64}$/.test(it.sha256 || '') || !(it.w > 0 && it.h > 0)) { log('warn', 'ignoring an invalid extra photo entry', { id }); continue; }
    used.add(it.file); items[id] = { ...it, parent: m[1] };
  }
  return { ...base, items };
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
  const base = readJson(cfg.catalogueFile), have = readJson(cfg.extrasFile, { v: 1, items: {} }).items || {}, byStem = new Map();
  for (const [id, it] of Object.entries(base.items)) byStem.set(stem(it.file), [id, it]);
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
