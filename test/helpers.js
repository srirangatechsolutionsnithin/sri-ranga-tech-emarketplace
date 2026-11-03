import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { migrate } from '../scripts/migrate.js';
import { seedCatalogue } from '../scripts/seed.js';
import { hashPassword, newMfaSecret, totp } from '../src/security.js';
export const PW = 'Correct-Horse-Battery-9';
export async function boot() {
  await migrate({ reset: true }); await seedCatalogue();
  const server = createApp().listen(0); await new Promise(r => server.once('listening', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: async () => { server.close(); await pool.end(); } };
}
export class Client {
  constructor(base) { this.base = base; this.cookie = ''; this.csrf = ''; }
  async req(method, path, body, headers = {}) {
    const h = { 'content-type': 'application/json', ...headers }; if (this.cookie) h.cookie = this.cookie; if (this.csrf && !('x-csrf-token' in h)) h['x-csrf-token'] = this.csrf;
    const r = await fetch(this.base + path, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json, headers: r.headers };
  }
  async loginCustomer(email, org = 'Test Co') {
    await this.req('POST', '/api/v1/auth/register', { email, password: PW, organisation: org });
    const t = (await pool.query(`SELECT body FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1`, [email])).rows[0].body.split(': ')[1];
    await this.req('POST', '/api/v1/auth/verify-email', { token: t });
    const r = await this.req('POST', '/api/v1/auth/login', { email, password: PW }); this.csrf = r.body.csrfToken; return r;
  }
  async loginStaff(email, role) {
    const secret = newMfaSecret();
    await pool.query(`INSERT INTO users(email,password_hash,role,email_verified,mfa_secret) VALUES($1,$2,$3,true,$4)`, [email, await hashPassword(PW), role, secret]);
    const r = await this.req('POST', '/api/v1/auth/login', { email, password: PW, totp: totp(secret) }); this.csrf = r.body.csrfToken; return r;
  }
}
