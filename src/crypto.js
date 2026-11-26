import crypto from 'node:crypto';
// Authenticated encryption (AES-256-GCM) for secrets at rest and for evidence exports.
// Wire format: "SRX1" | key id (1 byte) | iv (12) | tag (16) | ciphertext. Keys are 32 random bytes supplied as base64 by the operator (never generated into the repo).
const MAGIC = Buffer.from('SRX1');
export function parseKey(b64, name = 'key') {
  const k = Buffer.from(String(b64 || ''), 'base64');
  if (k.length !== 32) throw new Error(`${name} must be 32 bytes, base64 encoded`);
  return k;
}
export function encrypt(plain, key, keyId = 1, aad = null) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(Buffer.isBuffer(plain) ? plain : Buffer.from(String(plain))), c.final()]);
  return Buffer.concat([MAGIC, Buffer.from([keyId & 255]), iv, c.getAuthTag(), ct]);
}
export function decrypt(blob, keys, aad = null) { // keys: Map<number,Buffer> or a single Buffer (key id ignored)
  if (blob.length < 33 || !blob.subarray(0, 4).equals(MAGIC)) throw new Error('bad_ciphertext');
  const id = blob[4], key = Buffer.isBuffer(keys) ? keys : keys.get(id);
  if (!key) throw new Error('unknown_key_id');
  const d = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(5, 17), { authTagLength: 16 }); // pin the tag length: a shortened tag must not verify
  if (aad) d.setAAD(Buffer.from(aad));
  d.setAuthTag(blob.subarray(17, 33));
  return Buffer.concat([d.update(blob.subarray(33)), d.final()]);
}
export const sha256hex = b => crypto.createHash('sha256').update(b).digest('hex');
