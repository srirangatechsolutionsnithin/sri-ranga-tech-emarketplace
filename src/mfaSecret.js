// Encryption at rest for staff TOTP secrets (OWASP A04). Pure functions: the keys are passed in, nothing is read from the environment here.
//
// Stored form: "enc1:" + base64( SRX1 | key id | iv | tag | ciphertext )  (AES-256-GCM, see src/crypto.js).
// A value without the "enc1:" prefix is a legacy plaintext secret and is still accepted, so existing staff keep working and turning
// encryption on needs no downtime. `scripts/encrypt-mfa-secrets.js` converts the legacy rows (dry run by default, reversible).
// Fail closed: an encrypted value with no matching key throws; it is never treated as "no MFA" or as plaintext.
import { encrypt, decrypt, parseKey } from './crypto.js';
export const PREFIX = 'enc1:';
const AAD = 'sri-ranga-emarket/mfa-secret/v1';

// "1:BASE64KEY,2:BASE64KEY" -> Map(id -> 32-byte key). Throws on anything malformed so a typo stops start-up instead of silently disabling encryption.
export function parseKeyring(spec) {
  const ring = new Map(); if (!spec || !String(spec).trim()) return ring;
  for (const part of String(spec).split(',')) {
    const m = /^\s*(\d{1,3}):([A-Za-z0-9+/=_-]+)\s*$/.exec(part); if (!m) throw new Error('MFA_ENCRYPTION_KEYS must look like "1:<base64 key>[,2:<base64 key>]"');
    const id = Number(m[1]); if (id < 1 || id > 255 || ring.has(id)) throw new Error('MFA_ENCRYPTION_KEYS has an invalid or repeated key id');
    ring.set(id, parseKey(m[2].replace(/-/g, '+').replace(/_/g, '/'), `MFA_ENCRYPTION_KEYS id ${id}`));
  }
  return ring;
}
export const activeKeyId = ring => (ring && ring.size ? Math.max(...ring.keys()) : null); // newest id seals; every id can still open
export const isSealed = v => typeof v === 'string' && v.startsWith(PREFIX);

export function sealMfaSecret(secret, ring) {
  if (!secret) return secret; if (isSealed(secret)) return secret;
  const id = activeKeyId(ring); if (id === null) return secret; // encryption not configured: keep the legacy format
  return PREFIX + encrypt(secret, ring.get(id), id, AAD).toString('base64');
}
export function openMfaSecret(stored, ring) {
  if (!stored) return stored; if (!isSealed(stored)) return stored; // legacy plaintext
  if (!ring || !ring.size) throw new Error('mfa_key_missing');
  try { return decrypt(Buffer.from(stored.slice(PREFIX.length), 'base64'), ring, AAD).toString('utf8'); } catch { throw new Error('mfa_secret_unreadable'); }
}
// Used by the operator script: returns the new stored value or null when the row needs no change.
export function convertRow(stored, ring, direction = 'encrypt') {
  if (!stored) return null;
  if (direction === 'encrypt') return isSealed(stored) ? null : sealMfaSecret(stored, ring);
  return isSealed(stored) ? openMfaSecret(stored, ring) : null;
}
