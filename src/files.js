import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
// Uploaded files are stored outside every web root under random names with no extension and never executed.
// The real type comes from the file's own bytes, never from the name or the Content-Type the client sends.
const SIG = { pdf: b => b.subarray(0, 5).toString('latin1') === '%PDF-', png: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), jpeg: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff };
export const MIME = { pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg' };
export const sniff = buf => Object.keys(SIG).find(k => SIG[k](buf)) ?? null;
export function safeName(raw, ext) {
  let base = path.basename(String(raw || 'file').normalize('NFKC')).replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^\w\- ()]+/g, '_').replace(/_+/g, '_').trim().slice(0, 80);
  return (base || 'file') + '.' + (ext === 'jpeg' ? 'jpg' : ext);
}
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function putFile(buf) { const key = crypto.randomUUID(); await fs.mkdir(config.uploadDir, { recursive: true, mode: 0o700 }); await fs.writeFile(path.join(config.uploadDir, key), buf, { flag: 'wx', mode: 0o600 }); return key; }
export async function deleteFile(key) { if (!KEY.test(key)) throw new Error('bad_key'); await fs.rm(path.join(config.uploadDir, key), { force: true }); }
export async function getFile(key) { if (!KEY.test(key)) throw new Error('bad_key'); return fs.readFile(path.join(config.uploadDir, key)); }
// Optional ClamAV (clamd INSTREAM). If CLAMD_HOST is set and the scanner cannot be reached, the upload is refused (fail closed).
export function scan(buf) {
  if (!config.clam.host) return Promise.resolve('not_scanned');
  return new Promise((ok, no) => {
    const s = net.connect(config.clam.port, config.clam.host); let out = ''; s.setTimeout(10_000);
    const err = code => { s.destroy(); no(Object.assign(new Error(code), { code })); };
    s.on('error', () => err('scanner_unavailable')); s.on('timeout', () => err('scanner_unavailable'));
    s.on('data', d => (out += d.toString())); s.on('end', () => (/OK\0?\s*$/.test(out) ? ok('clean') : /FOUND/.test(out) ? err('infected') : err('scanner_unavailable')));
    s.write('zINSTREAM\0'); for (let i = 0; i < buf.length; i += 65536) { const c = buf.subarray(i, i + 65536), h = Buffer.alloc(4); h.writeUInt32BE(c.length); s.write(h); s.write(c); } s.write(Buffer.alloc(4));
  });
}
