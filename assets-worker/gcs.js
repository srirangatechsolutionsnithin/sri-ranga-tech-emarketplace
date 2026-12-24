// Minimal Google Cloud Storage JSON-API client (no dependencies): conditional metadata read, multipart upload with Cache-Control, retry with backoff.
// It can only reach the one configured bucket. It never deletes anything and never changes bucket settings or IAM.
import { DriveClient, makeAuth } from './drive.js';

export const GCS_SCOPE = 'https://www.googleapis.com/auth/devstorage.read_write';
const enc = encodeURIComponent;

export const gcsAuth = (m, opts = {}) => makeAuth({ authMode: m.authMode, credentialsFile: m.credentialsFile }, { ...opts, scope: GCS_SCOPE, label: 'Cloud Storage' });

export class GcsClient extends DriveClient {
  constructor({ bucket, ...rest }) { super({ ...rest, label: 'Cloud Storage' }); this.bucket = bucket; }

  // Returns { md5Hash, size } or null when the object does not exist.
  async head(name) {
    try {
      const u = `https://storage.googleapis.com/storage/v1/b/${enc(this.bucket)}/o/${enc(name)}?fields=md5Hash,size`;
      const j = await (await this.request(u)).json(); return { md5Hash: j.md5Hash, size: Number(j.size) };
    } catch (e) { if (e.status === 404) return null; throw e; }
  }

  async put(name, body, { contentType, cacheControl }) {
    const boundary = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
    const meta = JSON.stringify({ name, contentType, cacheControl });
    const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`), Buffer.from(body), Buffer.from(`\r\n--${boundary}--`)]);
    await this.request(`https://storage.googleapis.com/upload/storage/v1/b/${enc(this.bucket)}/o?uploadType=multipart`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: payload });
  }
}
