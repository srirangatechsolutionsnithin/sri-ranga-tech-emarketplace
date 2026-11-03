// usage: node scripts/create-staff.js you@sri-ranga.com super_admin
import crypto from 'node:crypto'; import { pool } from '../src/db.js'; import { hashPassword, newMfaSecret, PERMS } from '../src/security.js';
const [email, role] = process.argv.slice(2);
if (!email || !PERMS[role] || role === 'customer') { console.error('usage: create-staff <email> <role>; roles:', Object.keys(PERMS).filter(r => r !== 'customer').join(', ')); process.exit(1); }
const pw = crypto.randomBytes(18).toString('base64url'), secret = newMfaSecret();
await pool.query(`INSERT INTO users(email,password_hash,role,email_verified,mfa_secret) VALUES($1,$2,$3,true,$4)`, [email, await hashPassword(pw), role, secret]);
console.log(`Created ${role}.\nOne-time password: ${pw}\nAdd to your authenticator app: otpauth://totp/SriRangaEMarket:${encodeURIComponent(email)}?secret=${secret}&issuer=SriRangaEMarket\nChange the password after first sign-in; store neither in chat or Git.`);
await pool.end();
