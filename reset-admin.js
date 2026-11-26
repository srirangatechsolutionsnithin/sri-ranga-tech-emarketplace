// reset-admin.js — run from the project root: node reset-admin.js you@sri-ranga.com
import readline from 'node:readline';
import { pool } from './src/db.js';
import { hashPassword, passwordProblem } from './src/security.js';

const email = process.argv[2];
if (!email) { console.error('Usage: node reset-admin.js <staff-email>'); process.exit(1); }

// Ask for the password without echoing it, so it does not appear on screen or in shell history.
function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => { if (s.includes(question)) process.stdout.write(s); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const pw = await askHidden('New password: ');
const again = await askHidden('Repeat password: ');
if (pw !== again) { console.error('Passwords do not match.'); await pool.end(); process.exit(1); }

const problem = passwordProblem(pw, email);
if (problem) { console.error('Password rejected:', problem); await pool.end(); process.exit(1); }

const r = await pool.query(
  `UPDATE users SET password_hash=$1, failed_logins=0, locked_until=NULL
   WHERE lower(email)=lower($2) AND role <> 'customer' RETURNING email, role`,
  [await hashPassword(pw), email]
);
console.log(r.rowCount ? `Password updated for ${r.rows[0].email} (${r.rows[0].role}).` : 'No staff account found with that email. Nothing changed.');
await pool.end();