import crypto from 'node:crypto';
import argon2 from 'argon2';
export const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = () => crypto.randomBytes(32).toString('base64url');
export function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
const OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const hashPassword = p => argon2.hash(p, OPTS);
export const verifyPassword = (h, p) => argon2.verify(h, p).catch(() => false);
const WEAK = new Set(['password1234', 'qwertyuiop12', '123456789012', 'welcome12345', 'adminadmin12']);
// Common passwords and product words (NIST SP 800-63B: check candidates against a blocklist). A password is refused when, ignoring case and
// trailing digits/symbols, it is one of these ("Password2024!" -> "password"). Longer, unrelated phrases are unaffected.
const COMMON_BASES = new Set(['password', 'welcome', 'qwerty', 'qwertyuiop', 'letmein', 'iloveyou', 'changeme', 'administrator', 'admin', 'adminadmin', 'abcdefghijkl', 'trustno', 'monkey', 'dragon', 'football', 'baseball', 'sunshine', 'princess', 'superman', 'srirangatech', 'srirangatechsolutions', 'sriranga', 'emarket', 'marketplace']);
export const isCommonPassword = pw => COMMON_BASES.has(String(pw).toLowerCase().replace(/[^a-z]+$/, ''));
export function passwordProblem(pw, email = '') {
  if (pw.length < 12 || pw.length > 128) return 'Use 12 to 128 characters.';
  if (WEAK.has(pw.toLowerCase()) || isCommonPassword(pw) || /^(.)\1+$/.test(pw)) return 'That password is too easy to guess.';
  const local = email.split('@')[0].toLowerCase();
  if (local.length > 3 && pw.toLowerCase().includes(local)) return 'Do not include your email name.';
  return null;
}
// RFC 6238 TOTP (SHA-1, 6 digits, 30 s) for staff MFA.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = buf => { let bits = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); let o = ''; for (let i = 0; i < bits.length; i += 5) o += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return o; };
const b32dec = s => { let bits = ''; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); };
export const newMfaSecret = () => b32enc(crypto.randomBytes(20));
export function totp(secret, t = Date.now()) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(c).digest(); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
// Returns the 30-second step the code belongs to (or null), so the caller can refuse a step that was already used.
export function totpStep(secret, code) { for (const d of [-1, 0, 1]) { const step = Math.floor((Date.now() + d * 30000) / 30000); if (safeEq(totp(secret, step * 30000), String(code))) return step; } return null; }
const B32A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const normaliseBackup = c => String(c).toUpperCase().replace(/[^A-Z2-7]/g, '');
export function newBackupCodes(n = 8) { return Array.from({ length: n }, () => { const r = crypto.randomBytes(10); const s = [...r].map(b => B32A[b % 32]).join(''); return `${s.slice(0, 5)}-${s.slice(5)}`; }); }
export const hashBackup = c => sha256('backup:' + normaliseBackup(c));
export const totpOk = (secret, code) => [-1, 0, 1].some(d => safeEq(totp(secret, Date.now() + d * 30000), String(code)));
export const PERMS = {
  super_admin: ['*'],
  product_manager: ['product:read', 'product:write', 'vendor:read', 'vendor:write', 'solution:read', 'framework:read'],
  sales_manager: ['solution:read', 'solution:write', 'framework:read', 'rfq:read', 'quotation:read', 'customer:read', 'product:read', 'vendor:read', 'ticket:read', 'service:read', 'verification:read', 'verification:write'],
  quotation_manager: ['solution:read', 'solution:write', 'solution:review', 'framework:read', 'rfq:read', 'quotation:read', 'quotation:write', 'customer:read', 'product:read'],
  order_manager: ['order:read', 'order:write', 'service:read', 'report:read', 'procurement:read', 'procurement:write', 'quotation:read', 'invoice:read', 'credit_note:read'],
  support_engineer: ['solution:read', 'rfq:read', 'customer:read', 'product:read', 'ticket:read', 'ticket:write', 'service:read', 'service:write'],
  finance_manager: ['order:read', 'service:read', 'report:read', 'margin:read', 'procurement:read', 'quotation:read', 'payment:read', 'payment:verify', 'invoice:read', 'invoice:write', 'credit_note:read', 'credit_note:write', 'refund:write'],
  auditor: ['solution:read', 'framework:read', 'audit:read', 'compliance:read', 'verification:read', 'agreement:read', 'invoice:read', 'credit_note:read', 'ticket:read', 'rfq:read', 'quotation:read', 'order:read', 'service:read', 'report:read', 'procurement:read', 'product:read', 'customer:read', 'vendor:read'],
  customer: [],
};
export const can = (role, perm) => (PERMS[role] || []).some(p => p === '*' || p === perm);
