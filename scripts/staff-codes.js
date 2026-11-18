// Issues a fresh set of 8 MFA backup codes (invalidates the old ones). usage: node scripts/staff-codes.js you@sri-ranga.com
import { pool } from '../src/db.js';
import { newBackupCodes, hashBackup } from '../src/security.js';
const email = process.argv[2]; const u = email && (await pool.query('SELECT id FROM users WHERE lower(email)=lower($1) AND role<>\'customer\'', [email])).rows[0];
if (!u) { console.error('usage: staff-codes <staff email>'); process.exit(1); }
const codes = newBackupCodes(); await pool.query('DELETE FROM mfa_backup_codes WHERE user_id=$1', [u.id]); for (const k of codes) await pool.query('INSERT INTO mfa_backup_codes(user_id,code_hash) VALUES($1,$2)', [u.id, hashBackup(k)]);
console.log('New backup codes (each works once, keep them offline):\n  ' + codes.join('\n  ')); await pool.end();
