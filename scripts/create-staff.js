// usage: node scripts/create-staff.js <email> <role> [--show-qr]
import crypto from 'node:crypto'; import { pool } from '../src/db.js'; import { config } from '../src/config.js'; import { sealMfaSecret } from '../src/mfaSecret.js'; import { hashPassword, newMfaSecret, newBackupCodes, hashBackup, PERMS } from '../src/security.js';
import { authenticatorQrTerminal } from '../src/mfaQr.js';
const [email, role, ...options] = process.argv.slice(2);
if (!email || !PERMS[role] || role === 'customer') { console.error('usage: create-staff <email> <role> [--show-qr]; roles:', Object.keys(PERMS).filter(r => r !== 'customer').join(', ')); process.exit(1); }
const pw = crypto.randomBytes(18).toString('base64url'), secret = newMfaSecret();
const uid = (await pool.query(`INSERT INTO users(email,password_hash,role,email_verified,mfa_secret) VALUES($1,$2,$3,true,$4) RETURNING id`, [email, await hashPassword(pw), role, sealMfaSecret(secret, config.mfaKeys)])).rows[0].id;
const codes = newBackupCodes(); for (const k of codes) await pool.query('INSERT INTO mfa_backup_codes(user_id,code_hash) VALUES($1,$2)', [uid, hashBackup(k)]);
const setup = { issuer: 'SriRangaEMarket', account: email, setup_key: secret };
console.log(`Created ${role}.\nOne-time password: ${pw}\nAdd to your authenticator app: otpauth://totp/SriRangaEMarket:${encodeURIComponent(email)}?secret=${secret}&issuer=SriRangaEMarket\nBackup codes (each works once, keep them offline):\n  ${codes.join('\n  ')}\nChange the password after first sign-in; store neither in chat or Git.`);
// Only the existing trusted CLI can display staff enrollment QR codes, and
// only when explicitly requested in an interactive terminal (not pipelines/logs).
if (options.includes('--show-qr') && process.stdout.isTTY) {
  try {
    const rendered = authenticatorQrTerminal(setup);
    const width = Array.from(rendered.split('\n')[0].replace(/\x1b\[[0-9;]*m/g, '')).length;
    if (process.stdout.columns && process.stdout.columns >= width) {
      console.log('Scan with your authenticator app (private setup QR):');
      console.log(rendered);
    } else {
      console.log('Terminal is too narrow for a scannable QR; use the manual setup key.');
    }
    console.log('Manual setup key (time-based, 6 digits, 30 seconds): ' + secret);
    console.log('Keep this QR and setup key private.');
  } catch { console.log('QR rendering unavailable; use the manual setup information above.'); }
}
await pool.end();
