// Optional CDN for product photos. ASSET_CDN_BASE (for example https://assets.sri-ranga.com/product-images/) is only honoured when it is a plain https URL
// ending in "/" and the assets worker has marked the CURRENT release as fully copied there (published/mirror.json). Unset = everything stays same-origin.
import fs from 'node:fs';
import path from 'node:path';

const OK = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{2,5})?(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*\/$/;
export const cdnBase = (v = process.env.ASSET_CDN_BASE) => (typeof v === 'string' && OK.test(v.trim()) ? v.trim() : null);
export const cdnOrigin = v => { const b = cdnBase(v); return b ? new URL(b).origin : null; };

// Returns the manifest text to send: the same manifest with base pointing at the CDN, or null to send it unchanged.
export function cdnManifest(manifestBuf, pubDir, base = cdnBase()) {
  if (!base || !pubDir) return null;
  try {
    const m = JSON.parse(manifestBuf), mir = JSON.parse(fs.readFileSync(path.join(pubDir, 'mirror.json'), 'utf8'));
    if (!m.release || mir.release !== m.release || !m.i) return null;
    return JSON.stringify({ ...m, base });
  } catch { return null; }
}
