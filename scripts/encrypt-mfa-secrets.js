// Operator tool: encrypt (or, with --decrypt, restore) staff TOTP secrets in the users table.
//   node scripts/encrypt-mfa-secrets.js            dry run: counts only, changes nothing
//   node scripts/encrypt-mfa-secrets.js --apply    encrypts legacy plaintext rows (needs MFA_ENCRYPTION_KEYS)
//   node scripts/encrypt-mfa-secrets.js --decrypt --apply   reverse it
// Take a database backup first. Each row is updated only if it is still unchanged, so it is safe to re-run or to run beside the live app.
// Secrets and keys are never printed.
import { pool } from '../src/db.js'; import { config } from '../src/config.js'; import { convertRow } from '../src/mfaSecret.js';
const apply = process.argv.includes('--apply'), dir = process.argv.includes('--decrypt') ? 'decrypt' : 'encrypt';
if (!config.mfaKeys.size) { console.error('MFA_ENCRYPTION_KEYS is not set; nothing can be encrypted or decrypted.'); process.exit(1); }
let todo = 0, done = 0, skipped = 0;
for (const r of (await pool.query('SELECT id, mfa_secret FROM users WHERE mfa_secret IS NOT NULL')).rows) {
  const next = convertRow(r.mfa_secret, config.mfaKeys, dir); if (next === null) { skipped++; continue; } todo++;
  if (apply && (await pool.query('UPDATE users SET mfa_secret=$1 WHERE id=$2 AND mfa_secret=$3', [next, r.id, r.mfa_secret])).rowCount === 1) done++;
}
console.log(`${apply ? 'APPLIED' : 'DRY RUN'} (${dir}): ${todo} row(s) need a change, ${done} updated, ${skipped} already in the target format.`);
await pool.end();
