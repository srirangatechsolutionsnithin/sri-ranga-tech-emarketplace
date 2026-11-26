// Staff TOTP secrets can be encrypted at rest (finding G-05). Pure tests: no database needed.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import crypto from 'node:crypto';
import { parseKeyring, sealMfaSecret, openMfaSecret, convertRow, isSealed, activeKeyId, PREFIX } from '../src/mfaSecret.js';
import { newMfaSecret, totp } from '../src/security.js';
const k = () => crypto.randomBytes(32).toString('base64');
const ring1 = parseKeyring(`1:${k()}`);

test('round trip: sealed value hides the secret, is different every time, and opens to the original', () => {
  const s = newMfaSecret(), a = sealMfaSecret(s, ring1), b = sealMfaSecret(s, ring1);
  assert.ok(isSealed(a) && a.startsWith(PREFIX)); assert.ok(!a.includes(s)); assert.notEqual(a, b);
  assert.equal(openMfaSecret(a, ring1), s); assert.equal(openMfaSecret(b, ring1), s);
});
test('the unsealed secret still produces the same TOTP code (login path is unchanged)', () => {
  const s = newMfaSecret(); assert.equal(totp(openMfaSecret(sealMfaSecret(s, ring1), ring1), 1_700_000_000_000), totp(s, 1_700_000_000_000));
});
test('legacy plaintext rows keep working, and nothing is sealed when no key is configured', () => {
  const s = newMfaSecret(); assert.equal(openMfaSecret(s, ring1), s); assert.equal(openMfaSecret(s, new Map()), s); assert.equal(sealMfaSecret(s, new Map()), s); assert.equal(sealMfaSecret(s, null), s);
  assert.equal(openMfaSecret(null, ring1), null);
});
test('fails closed: an encrypted value is never read as plaintext, with no key, a wrong key or tampering', () => {
  const s = newMfaSecret(), sealed = sealMfaSecret(s, ring1);
  assert.throws(() => openMfaSecret(sealed, new Map()), /mfa_key_missing/); assert.throws(() => openMfaSecret(sealed, null), /mfa_key_missing/);
  assert.throws(() => openMfaSecret(sealed, parseKeyring(`1:${k()}`)), /mfa_secret_unreadable/);
  const raw = Buffer.from(sealed.slice(PREFIX.length), 'base64'); raw[raw.length - 1] ^= 1; assert.throws(() => openMfaSecret(PREFIX + raw.toString('base64'), ring1), /mfa_secret_unreadable/);
  const cut = Buffer.from(sealed.slice(PREFIX.length), 'base64').subarray(0, 30); assert.throws(() => openMfaSecret(PREFIX + cut.toString('base64'), ring1), /mfa_secret_unreadable/);
  assert.throws(() => openMfaSecret(PREFIX + 'AAAA', ring1), /mfa_secret_unreadable/);
});
test('key rotation: the newest key id seals, older ids still open', () => {
  const k1 = k(), k2 = k(), r1 = parseKeyring(`1:${k1}`), r12 = parseKeyring(`1:${k1},2:${k2}`), s = newMfaSecret();
  const old = sealMfaSecret(s, r1), fresh = sealMfaSecret(s, r12);
  assert.equal(activeKeyId(r12), 2); assert.equal(Buffer.from(old.slice(PREFIX.length), 'base64')[4], 1); assert.equal(Buffer.from(fresh.slice(PREFIX.length), 'base64')[4], 2);
  assert.equal(openMfaSecret(old, r12), s); assert.equal(openMfaSecret(fresh, r12), s); assert.throws(() => openMfaSecret(fresh, r1), /mfa_secret_unreadable/);
});
test('the key ring is validated strictly so a typo cannot silently turn encryption off', () => {
  assert.equal(parseKeyring('').size, 0); assert.equal(parseKeyring(undefined).size, 0);
  for (const bad of ['nokeyid', '1:short', `1:${k()},1:${k()}`, `0:${k()}`, `999:${k()}`, `1:${k()};2:${k()}`, `x:${k()}`]) assert.throws(() => parseKeyring(bad), undefined, bad);
});
test('convertRow (operator script): encrypt only plaintext rows, decrypt only sealed rows, idempotent', () => {
  const s = newMfaSecret(), sealed = convertRow(s, ring1, 'encrypt');
  assert.ok(isSealed(sealed)); assert.equal(convertRow(sealed, ring1, 'encrypt'), null); assert.equal(convertRow(s, ring1, 'decrypt'), null);
  assert.equal(convertRow(sealed, ring1, 'decrypt'), s); assert.equal(convertRow(null, ring1), null);
});
test('wiring: login opens the secret through the helper, create-staff seals new secrets, config exposes the key ring', () => {
  const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'), cs = fs.readFileSync(new URL('../scripts/create-staff.js', import.meta.url), 'utf8'), cfg = fs.readFileSync(new URL('../src/config.js', import.meta.url), 'utf8');
  assert.match(app, /totpStep\(openMfaSecret\(u\.mfa_secret, config\.mfaKeys\), b\.totp\)/); assert.doesNotMatch(app, /totpStep\(u\.mfa_secret/);
  assert.match(cs, /sealMfaSecret\(secret, config\.mfaKeys\)/); assert.match(cfg, /mfaKeys: parseKeyring\(e\.MFA_ENCRYPTION_KEYS\)/);
});
