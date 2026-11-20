import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
const skip = !psqlAvailable() && 'no PostgreSQL';
const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');

test('customer directory routes are staff-only and expose no credential columns', () => {
  const block = src.slice(src.indexOf('Customer directory'), src.indexOf('Vendors and distributors'));
  assert.match(block, /app\.get\(`\$\{V\}\/admin\/customers`, need\('customer:read'\)/);
  assert.match(block, /app\.get\(`\$\{V\}\/admin\/customers\/:id`, need\('customer:read'\)/);
  assert.match(block, /next\('route'\)/, 'non-uuid ids must fall through so /admin/customers/lookup still works');
  for (const secret of ['password_hash', 'mfa_secret', 'mfa_last_step', 'locked_until', 'failed_logins']) assert.ok(!block.includes(secret), secret);
});

test('directory SQL: staff roles excluded, search escapes wildcards, counts and GST status resolve', { skip }, () => {
  const db = createTestDb();
  try {
    const u = (id, email, org, role = 'customer') => db.sql(`INSERT INTO users(id,email,password_hash,organisation,role,gstin) VALUES('${id}','${email}','x','${org}','${role}','29AVWPN4693B1ZW')`);
    const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b', S = '00000000-0000-0000-0000-00000000000c';
    u(A, 'alice@acme.test', 'Acme 100%'); u(B, 'bob@globex.test', 'Globex'); u(S, 'staff@sr.test', 'Sri Ranga', 'super_admin');
    db.sql(`INSERT INTO rfqs(number,user_id,delivery_location,place_of_supply) VALUES('R-1','${A}','Chennai','33'),('R-2','${A}','Pune','27')`);
    db.sql(`INSERT INTO business_verifications(user_id,gstin,verification_status) VALUES('${A}','29AVWPN4693B1ZW','VERIFIED')`);
    const list = like => db.sql(`SELECT u.email||'|'||(SELECT count(*)::int FROM rfqs r WHERE r.user_id=u.id)||'|'||coalesce((SELECT bv.verification_status FROM business_verifications bv WHERE bv.user_id=u.id ORDER BY bv.updated_at DESC LIMIT 1),'-')||'|'||(SELECT count(*)::int FROM orders o WHERE o.user_id=u.id)
      FROM users u WHERE u.role='customer' AND (${like === null ? 'NULL::text' : `'${like}'::text`} IS NULL OR u.email ILIKE ${like === null ? "'x'" : `'${like}'`} OR u.organisation ILIKE ${like === null ? "'x'" : `'${like}'`}) ORDER BY u.created_at DESC`);
    assert.equal(list(null), 'bob@globex.test|0|-|0\nalice@acme.test|2|VERIFIED|0');       // newest first; staff user not listed
    assert.equal(list('%acme%'), 'alice@acme.test|2|VERIFIED|0');
    assert.equal(list('%\\%%'), 'alice@acme.test|2|VERIFIED|0');                       // an escaped % matches only a literal %
    assert.equal(list('%staff%'), '');                                                  // staff accounts are never found
  } finally { db.drop(); }
});
