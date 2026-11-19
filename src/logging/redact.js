// Keeps secrets and government identifiers out of logs, audit events and exports.
// Default posture: unknown keys are kept, known sensitive keys are removed, identifiers are masked, and sensitive-looking strings are scrubbed.
const DROP = new Set(['password', 'passwd', 'pwd', 'newpassword', 'currentpassword', 'secret', 'clientsecret', 'client_secret', 'token', 'accesstoken', 'refreshtoken', 'idtoken', 'access_token', 'refresh_token', 'id_token',
  'code', 'authcode', 'authorizationcode', 'codeverifier', 'code_verifier', 'authorization', 'cookie', 'setcookie', 'otp', 'totp', 'backup_code', 'backupcode', 'mfa_last_step', 'mfasecret', 'mfa_secret', 'pin', 'apikey', 'api_key', 'privatekey', 'private_key',
  'aadhaar', 'aadhar', 'aadhaarnumber', 'uid', 'csrf', 'csrftoken', 'sid', 'sessionid', 'signature', 'xsignature', 'cvv', 'cardnumber', 'nonce', 'state', 'hmac']);
const norm = k => String(k).toLowerCase().replace(/[^a-z0-9_]/g, '');
export const maskKeepEnd = (v, n) => { const s = String(v); return s.length <= n ? '*'.repeat(s.length) : '*'.repeat(s.length - n) + s.slice(-n); };
export const maskGstin = g => /^\d{2}[A-Z0-9]{13}$/i.test(String(g)) ? String(g).slice(0, 2) + '*'.repeat(10) + String(g).slice(-3) : maskKeepEnd(g, 3);
export const maskPan = p => maskKeepEnd(p, 4);
const MASKERS = { gstin: maskGstin, pan: maskPan, panno: maskPan, panNumber: maskPan, pannumber: maskPan };
const PATTERNS = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '[JWT]'],
  [/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g, m => maskGstin(m)],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, m => maskPan(m)],
  [/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[AADHAAR-LIKE]'],
  [/\b(?:sid|session|token|secret|password|code)=([^&\s;]{4,})/gi, m => m.split('=')[0] + '=[REDACTED]'],
];
export function scrubString(s, max = 2000) {
  let o = String(s);
  for (const [re, to] of PATTERNS) o = o.replace(re, to);
  return o.length > max ? o.slice(0, max) + '…[truncated]' : o;
}
export function redact(value, { depth = 6, seen = new WeakSet() } = {}) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return scrubString(value);
  if (typeof value === 'bigint') return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return `[binary ${value.length} bytes]`;
  if (value instanceof Error) return { name: value.name, message: scrubString(value.message), code: value.code };
  if (typeof value !== 'object') return undefined;
  if (seen.has(value)) return '[circular]';
  if (depth <= 0) return '[max-depth]';
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 50).map(v => redact(v, { depth: depth - 1, seen }));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const n = norm(k);
    if (DROP.has(n)) out[k] = '[REDACTED]';
    else if (MASKERS[n] && v != null && typeof v !== 'object') out[k] = MASKERS[n](v);
    else out[k] = redact(v, { depth: depth - 1, seen });
  }
  return out;
}
