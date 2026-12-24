import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
export const sha256File = f => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
export const ensureDir = d => fs.mkdirSync(d, { recursive: true, mode: 0o750 });
export const exists = f => { try { fs.accessSync(f); return true; } catch { return false; } };
export const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT' && fallback !== undefined) return fallback; throw e; } };

// Write next to the target and rename: readers see the old file or the new one, never half of one (same folder = same filesystem).
export function atomicWrite(file, data) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o640);
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

// Move a verified file into place without exposing a partial destination. Docker bind mounts can
// reject rename across mount points (EXDEV), even when they share the underlying filesystem.
export function moveVerifiedFile(src, dest) {
  try { fs.renameSync(src, dest); return; }
  catch (e) { if (e.code !== 'EXDEV') throw e; }

  // The temporary copy lives on the destination mount, so its final rename is atomic.
  // A private, unique directory also avoids collisions with stale partial files or symlinks.
  const scratch = fs.mkdtempSync(path.join(path.dirname(dest), '.asset-move-'));
  const tmp = path.join(scratch, 'file');
  try {
    fs.copyFileSync(src, tmp, fs.constants.COPYFILE_EXCL);
    const fd = fs.openSync(tmp, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, dest);
    fs.unlinkSync(src);                  // only after the destination has been committed
  } finally {
    try { fs.rmSync(scratch, { recursive: true, force: true }); }
    catch (e) { log('warn', 'temporary move cleanup failed', { code: e.code, error: e.message }); }
  }
}

// A path built from an untrusted name must stay inside its folder and may not be a link.
export function safeJoin(dir, name) {
  if (typeof name !== 'string' || !name || name.includes('\0') || /[\\/]/.test(name) || name === '.' || name === '..') throw new Error(`unsafe file name: ${JSON.stringify(String(name).slice(0, 80))}`);
  const full = path.join(dir, name);
  if (path.dirname(full) !== path.resolve(dir)) throw new Error('path escapes its folder');
  try { if (fs.lstatSync(full).isSymbolicLink()) throw new Error(`refusing to follow a symlink: ${name}`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return full;
}

export function freeBytes(dir) { try { const s = fs.statfsSync(dir); return Number(s.bavail) * Number(s.bsize); } catch { return Infinity; } }

export function log(level, msg, extra = {}) {
  const redact = v => typeof v === 'string' ? v.replace(/(Bearer\s+)[A-Za-z0-9._-]+/g, '$1***').replace(/-----BEGIN[\s\S]*?END [A-Z ]+-----/g, '***') : v;
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, msg: redact(msg), ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, redact(v)])) }));
}
