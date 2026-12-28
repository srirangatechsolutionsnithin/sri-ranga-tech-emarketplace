// Product photo pipeline. Source of truth: db/product-images.json (SKU -> file, size, sha256, alt, provenance, publish switch).
//   node scripts/product-images.js check            verify the source file and every present image (size, type, sha256)
//   node scripts/product-images.js import <folder>  copy matching, checksum-verified files from a downloaded images/ folder
//   node scripts/product-images.js build            write assets/store/product-images/manifest.json (published + present + verified only)
// The storefront and the server-rendered product pages read ONLY the manifest, so a missing or unverified file can never show a broken image.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = path.join(ROOT, 'db', 'product-images.json');
export const APPROVALS = path.join(ROOT, 'db', 'product-image-approvals.json');
export const DIR = path.join(ROOT, 'assets', 'store', 'product-images');
// Shared worker/API contract. Increment when previously rejected service uploads need reconciliation.
export const SERVICE_PHOTO_SCHEMA = 2;
export const isServicePhoto = id => /^SV-/i.test(String(id || '').trim());
export const photoIdFromName = name => {
  const m = /^(.+?)(?:__([2-6]))?\.(avif|webp|png|jpe?g)$/i.exec(String(name || ''));
  return m ? { id: m[1].toUpperCase(), slot: m[2] ? Number(m[2]) : null } : null;
};
export const NAME = /^[a-z0-9][a-z0-9._-]*\.(avif|webp|png|jpg)$/;
export const MIME = { avif: 'image/avif', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };
export const sha = b => crypto.createHash('sha256').update(b).digest('hex');
export const magic = b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : b.subarray(4, 8).toString() === 'ftyp' ? 'avif' : null;

export const readSource = (file = SRC) => JSON.parse(fs.readFileSync(file, 'utf8'));

// Storefront-use approvals: a photo is shown ONLY when an approval names this exact SKU, this exact file and this exact SHA-256.
// No approval (or a changed file) means no photo: the storefront shows the category illustration.
export const readApprovals = (file = APPROVALS) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return { schema: 1, approvals: {} }; throw e; } };
export const isApproved = (appr, sku, file, sha256) => { const a = appr?.approvals?.[sku]; return !!a && a.file === file && a.sha256 === sha256 && !!a.by; };

// Returns { problems: [...], ok: Map(sku -> item) } for the files actually present in dir.
export function verify(src = readSource(), dir = DIR) {
  const problems = [], ok = new Map();
  for (const [sku, it] of Object.entries(src.items)) {
    if (!/^[A-Za-z0-9._-]+$/.test(sku)) problems.push(`${sku}: bad SKU`);
    if (!NAME.test(it.file)) { problems.push(`${sku}: bad file name ${it.file}`); continue; }
    if (!(it.w > 0 && it.h > 0)) problems.push(`${sku}: missing size`);
    if (!/^[0-9a-f]{64}$/.test(it.sha256 || '')) problems.push(`${sku}: bad sha256`);
    if (!it.alt) problems.push(`${sku}: missing alt text`);
    const f = path.join(dir, it.file);
    if (!fs.existsSync(f)) continue;
    const b = fs.readFileSync(f);
    if (sha(b) !== it.sha256) { problems.push(`${sku}: ${it.file} checksum differs from the catalogue`); continue; }
    if (magic(b) !== it.file.split('.').pop()) { problems.push(`${sku}: ${it.file} content type does not match its extension`); continue; }
    ok.set(sku, it);
  }
  return { problems, ok };
}

export function buildManifest(src = readSource(), dir = DIR, approvals = readApprovals()) {
  const { problems, ok } = verify(src, dir);
  for (const [sku, a] of Object.entries(approvals.approvals || {})) if (!isApproved(approvals, sku, src.items[sku]?.file, src.items[sku]?.sha256)) problems.push(`${sku}: the approval is for a different file than the catalogue lists; approve the current one`);
  const i = {};
  for (const [sku, it] of [...ok].sort(([a], [b]) => a.localeCompare(b))) if (it.publish && isApproved(approvals, sku, it.file, it.sha256)) i[sku] = [it.file, it.w, it.h, it.sha256.slice(0, 8)];
  return { problems, manifest: { v: 1, base: src.base, i } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2);
  const src = readSource();
  if (cmd === 'import') {
    if (!arg || !fs.existsSync(arg)) { console.error('usage: node scripts/product-images.js import <folder with the downloaded images>'); process.exit(2); }
    fs.mkdirSync(DIR, { recursive: true });
    let n = 0, bad = 0;
    for (const it of Object.values(src.items)) {
      const from = path.join(arg, it.file); if (!fs.existsSync(from)) continue;
      const b = fs.readFileSync(from);
      if (sha(b) !== it.sha256) { console.error('checksum mismatch, skipped:', it.file); bad++; continue; }
      fs.writeFileSync(path.join(DIR, it.file), b); n++;
    }
    console.log(`imported ${n} file(s), skipped ${bad}`);
  }
  if (cmd === 'import' || cmd === 'build') {
    const { problems, manifest } = buildManifest(src);
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, 'manifest.json'), JSON.stringify(manifest) + '\n');
    console.log(`manifest: ${Object.keys(manifest.i).length} SKU(s) with a verified, published photo`);
    if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  } else if (cmd === 'check') {
    const { problems, ok } = verify(src);
    const total = Object.keys(src.items).length;
    console.log(`${ok.size}/${total} catalogue photos present and verified; ${Object.values(src.items).filter(i => !i.publish).length} held back`);
    if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  } else if (cmd === 'approve' || cmd === 'revoke') {
    const args = process.argv.slice(2), opt = n => { const k = args.indexOf(`--${n}`); return k > 0 ? args[k + 1] : undefined; };
    const by = opt('by'), skuArg = opt('sku'), all = args.includes('--all-verified'), appr = readApprovals(); appr.approvals ||= {};
    if (cmd === 'approve' && (!by || !/^[\w .@-]{2,64}$/.test(by))) { console.error('approve needs --by "<your name>" (recorded as the approver)'); process.exit(2); }
    if (!skuArg && !all) { console.error('usage: approve --sku <SKU> --by <name> [--note <text>] | approve --all-verified --confirm --by <name> | revoke --sku <SKU>'); process.exit(2); }
    if (all && !args.includes('--confirm')) { console.error('--all-verified approves every verified, published photo for storefront use; add --confirm once you have reviewed them'); process.exit(2); }
    const { ok } = verify(src); let n = 0;
    for (const [sku, it] of Object.entries(src.items)) {
      if (skuArg ? sku !== skuArg : !all) continue;
      if (cmd === 'revoke') { if (appr.approvals[sku]) { delete appr.approvals[sku]; n++; } continue; }
      if (!it.publish || !ok.has(sku)) { console.error(`${sku}: not approvable (held back, missing or not verified)`); continue; }
      appr.approvals[sku] = { file: it.file, sha256: it.sha256, by, at: new Date().toISOString(), ...(opt('note') && { note: opt('note').slice(0, 200) }) }; n++;
    }
    fs.writeFileSync(APPROVALS, JSON.stringify({ schema: 1, approvals: Object.fromEntries(Object.entries(appr.approvals).sort(([a], [b]) => a.localeCompare(b))) }, null, 1) + '\n');
    const { manifest } = buildManifest(src, DIR, readApprovals()); fs.writeFileSync(path.join(DIR, 'manifest.json'), JSON.stringify(manifest) + '\n');
    console.log(`${cmd === 'approve' ? 'approved' : 'revoked'} ${n}; manifest now lists ${Object.keys(manifest.i).length} photo(s)`);
  } else if (!cmd) console.error('usage: product-images.js check | import <folder> | build | approve | revoke');
}
