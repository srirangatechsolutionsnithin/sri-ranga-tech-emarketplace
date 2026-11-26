// Operator tool: deactivate or reactivate a user account (F-16). A deactivated account cannot sign in, its open sessions stop working at once,
// and a password reset does not bring it back. Nothing is deleted, so audit history stays linked to the person.
//   node scripts/set-user-active.js --email <address> --deactivate            dry run: shows what would change
//   node scripts/set-user-active.js --email <address> --deactivate --apply
//   node scripts/set-user-active.js --email <address> --activate --apply
// The last active super_admin cannot be deactivated. Take care with the address: it is read from the command line, never stored in the repository.
import { pool, tx } from '../src/db.js';
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const email = arg('--email'), off = process.argv.includes('--deactivate'), on = process.argv.includes('--activate'), apply = process.argv.includes('--apply');
if (!email || off === on) { console.error('Usage: --email <address> (--deactivate | --activate) [--apply]'); process.exit(1); }
const u = (await pool.query('SELECT id, role, is_active FROM users WHERE lower(email)=lower($1)', [email])).rows[0];
if (!u) { console.error('No such user.'); await pool.end(); process.exit(1); }
if (off && u.role === 'super_admin') {
  const others = (await pool.query(`SELECT count(*)::int n FROM users WHERE role='super_admin' AND is_active AND id<>$1`, [u.id])).rows[0].n;
  if (!others) { console.error('Refused: this is the last active super_admin.'); await pool.end(); process.exit(1); }
}
if (u.is_active === !off) { console.log(`Already ${off ? 'inactive' : 'active'}; nothing to do.`); await pool.end(); process.exit(0); }
if (!apply) { console.log(`DRY RUN: would ${off ? 'deactivate' : 'activate'} the ${u.role} account${off ? ' and revoke all its sessions' : ''}.`); await pool.end(); process.exit(0); }
await tx(async c => {
  await c.query('UPDATE users SET is_active=$2 WHERE id=$1', [u.id, !off]);
  if (off) await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1', [u.id]);
  await c.query('INSERT INTO audit_log(actor,action,entity,entity_id,detail) VALUES(NULL,$1,$2,$3,$4)', [off ? 'user.deactivated' : 'user.activated', 'user', u.id, { by: 'operator-script' }]);
});
console.log(`APPLIED: account ${off ? 'deactivated, sessions revoked' : 'activated'}.`);
await pool.end();
