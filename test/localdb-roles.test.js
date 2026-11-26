// The local-PostgreSQL role model (deploy/linux/sql) against a real PostgreSQL: bootstrap is idempotent, all migrations run as the
// non-superuser owner, and the app role gets normal DML but cannot alter schema, rewrite audit history or touch schema_migrations.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { psqlAvailable } from './support/psql-db.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'); const sql = f => path.join(root, 'deploy/linux/sql', f);
const skip = !psqlAvailable() && 'no PostgreSQL';
const psql = (args, o = {}) => spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', ...args], { encoding: 'utf8', env: { ...process.env, ...(o.env || {}) } });
const ok = (r, m) => assert.equal(r.status, 0, `${m}: ${r.stderr}`);
const DB = 'emarket', suf = process.pid;   // role/database names are fixed by the SQL, so this test needs a scratch server; it refuses to run if they exist
test('local database roles: bootstrap, migrations as owner, least-privilege app role', { skip }, () => {
  const exists = psql(['-d', 'postgres', '-c', "select count(*) from pg_roles where rolname in ('emarket_owner','srs_emarket_app') union all select count(*) from pg_database where datname='emarket'"]);
  if (exists.stdout.split('\n').some(n => n.trim() !== '0' && n.trim() !== '')) return; // do not touch a server that already has these names
  try {
    for (let i = 0; i < 2; i++) ok(psql(['-d', 'postgres', '-v', 'ownerpw=o-pw-test', '-v', 'apppw=a-pw-test', '-f', sql('localdb-bootstrap.sql')]), 'bootstrap run ' + i);
    const mig = fs.readdirSync(path.join(root, 'migrations')).filter(f => f.endsWith('.sql')).sort();
    for (const m of mig) ok(psql(['-d', DB, '-f', path.join(root, 'migrations', m)], { env: { PGOPTIONS: '-c role=emarket_owner' } }), m);
    for (let i = 0; i < 2; i++) ok(psql(['-d', DB, '-f', sql('app-role-grants.sql')]), 'grants run ' + i);
    const roles = psql(['-d', DB, '-c', "select rolname||':'||rolsuper||rolcreaterole||rolcreatedb||rolbypassrls from pg_roles where rolname in ('emarket_owner','srs_emarket_app') order by 1"]).stdout.trim();
    assert.equal(roles, 'emarket_owner:falsefalsefalsefalse\nsrs_emarket_app:falsefalsefalsefalse');
    const as = stmt => psql(['-d', DB, '-c', 'SET ROLE srs_emarket_app', '-c', stmt]);
    ok(as("BEGIN; INSERT INTO users(email,password_hash,role) VALUES('lr@x.in','h','customer'); ROLLBACK;"), 'app DML');
    for (const bad of ['UPDATE audit_events SET actor_id = NULL', 'DELETE FROM audit_events', 'DELETE FROM consent_records', 'CREATE TABLE zz(a int)', 'CREATE ROLE zz', 'DROP TABLE users'])
      assert.notEqual(as('BEGIN; ' + bad + '; ROLLBACK;').status, 0, 'must be denied: ' + bad);
    // a table added by a later migration (owner-created) becomes usable after the grants script is re-run, and append-only tables stay protected
    ok(psql(['-d', DB, '-c', 'SET ROLE emarket_owner', '-c', 'CREATE TABLE zz_new(id int)']), 'owner creates table');
    ok(psql(['-d', DB, '-f', sql('app-role-grants.sql')]), 'grants re-run'); ok(as('BEGIN; INSERT INTO zz_new VALUES (1); DELETE FROM zz_new; ROLLBACK;'), 'new table usable');
  } finally {
    psql(['-d', 'postgres', '-c', 'DROP DATABASE IF EXISTS emarket', '-c', 'DROP ROLE IF EXISTS srs_emarket_app', '-c', 'DROP ROLE IF EXISTS emarket_owner']);
  }
});
