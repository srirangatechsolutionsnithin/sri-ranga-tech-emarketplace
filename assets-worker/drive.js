// Minimal Google Drive v3 client with no dependencies: read-only scope, paginated listing, streamed checksum-verified downloads,
// retry with exponential backoff and jitter. The caller never sees a token; Drive folders are never shared publicly.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { ensureDir } from './fsutil.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3';
const b64 = b => Buffer.from(b).toString('base64url');

export function makeAuth(cfg, { fetchImpl = fetch, now = () => Date.now(), scope = SCOPE, label = 'Drive' } = {}) {
  let tok = null;
  return async function token(force = false) {
    if (!force && tok && tok.exp - now() > 60_000) return tok.value;
    let r;
    if (cfg.authMode === 'metadata') {
      r = await fetchImpl('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
    } else {
      const key = JSON.parse(fs.readFileSync(cfg.credentialsFile, 'utf8'));
      if (!key.client_email || !key.private_key) throw new Error('credentials file is not a service account key');
      const iat = Math.floor(now() / 1000), head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const claim = b64(JSON.stringify({ iss: key.client_email, scope, aud: key.token_uri || 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }));
      const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${claim}`), key.private_key).toString('base64url');
      r = await fetchImpl(key.token_uri || 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }) });
    }
    if (!r.ok) throw Object.assign(new Error(`${label} authentication failed (HTTP ${r.status})`), { category: 'auth' });
    const j = await r.json();
    tok = { value: j.access_token, exp: now() + (j.expires_in || 3000) * 1000 };
    return tok.value;
  };
}

export class DriveClient {
  constructor({ token, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), maxAttempts = 5, label = 'Drive' }) { Object.assign(this, { token, fetchImpl, sleep, maxAttempts, label }); }

  async request(url, init = {}) {
    let refreshed = false;
    for (let a = 1; ; a++) {
      const res = await this.fetchImpl(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await this.token(refreshed)}` } });
      if (res.ok) return res;
      if (res.status === 401 && !refreshed) { refreshed = true; continue; }
      const body = await res.text().catch(() => '');
      const rate = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimit|userRateLimit|backendError/i.test(body));
      if (!rate || a >= this.maxAttempts) throw Object.assign(new Error(`${this.label} API HTTP ${res.status}`), { status: res.status, category: res.status === 401 || res.status === 403 ? 'auth_or_access' : rate ? 'rate_limit' : 'request' });
      await this.sleep(Math.min(30_000, 500 * 2 ** (a - 1)) * (0.5 + Math.random() / 2));
    }
  }

  // Yields every non-folder file below folderId (and below sub-folders when recursive). Works for ordinary folders and Shared Drives.
  async *listFiles(folderId, { recursive = true } = {}) {
    const queue = [folderId], seen = new Set();
    while (queue.length) {
      const dir = queue.shift(); if (seen.has(dir)) continue; seen.add(dir);
      let pageToken = '';
      do {
        const u = new URL(`${API}/files`);
        u.search = new URLSearchParams({ q: `'${dir}' in parents and trashed=false`, fields: 'nextPageToken,files(id,name,mimeType,md5Checksum,sha256Checksum,size,modifiedTime,parents,lastModifyingUser(emailAddress))', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...(pageToken && { pageToken }) });
        const j = await (await this.request(u)).json();
        for (const f of j.files || []) { if (f.mimeType === 'application/vnd.google-apps.folder') { if (recursive) queue.push(f.id); } else yield { ...f, parent: dir }; }
        pageToken = j.nextPageToken || '';
      } while (pageToken);
    }
  }

  // Changes API: a cheap "has anything changed since last time?" check so an idle sync does not list the whole folder tree.
  async startPageToken() {
    const u = new URL(`${API}/changes/startPageToken`); u.search = new URLSearchParams({ supportsAllDrives: 'true' });
    return (await (await this.request(u)).json()).startPageToken;
  }
  // Returns { changed, newToken }. Any change visible to the account counts (even outside the photo folder): the caller then does the full, correct listing.
  async changesSince(token) {
    let pageToken = token, changed = false;
    for (let guard = 0; guard < 1000; guard++) {
      const u = new URL(`${API}/changes`);
      u.search = new URLSearchParams({ pageToken, fields: 'nextPageToken,newStartPageToken,changes(fileId)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', includeRemoved: 'true' });
      const j = await (await this.request(u)).json();
      if ((j.changes || []).length) changed = true;
      if (j.newStartPageToken) return { changed, newToken: j.newStartPageToken };
      if (!j.nextPageToken) break;
      pageToken = j.nextPageToken;
    }
    throw Object.assign(new Error('Drive changes feed did not finish'), { category: 'request' });
  }

  // Streams to <dest>.part, returns { sha256, md5, bytes }, renames into place only after the size limit and the Drive md5 agree.
  async download(file, dest, { maxBytes }) {
    const res = await this.request(`${API}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`);
    ensureDir(dest.slice(0, dest.lastIndexOf('/')));
    const part = `${dest}.part`, out = fs.createWriteStream(part, { mode: 0o640 }), s = crypto.createHash('sha256'), m = crypto.createHash('md5');
    let bytes = 0;
    try {
      for await (const chunk of res.body) {
        bytes += chunk.length; if (bytes > maxBytes) throw Object.assign(new Error('file larger than the allowed maximum'), { category: 'too_large' });
        s.update(chunk); m.update(chunk); if (!out.write(chunk)) await once(out, 'drain');
      }
      out.end(); await once(out, 'finish');
      const r = { sha256: s.digest('hex'), md5: m.digest('hex'), bytes };
      if ((file.md5Checksum && file.md5Checksum !== r.md5) || (file.sha256Checksum && file.sha256Checksum !== r.sha256)) throw Object.assign(new Error('download does not match the Drive checksum (partial or corrupted transfer)'), { category: 'partial_download' });
      fs.renameSync(part, dest);
      return r;
    } catch (e) { out.destroy(); try { fs.unlinkSync(part); } catch { /* none */ } throw e; }
  }
}
