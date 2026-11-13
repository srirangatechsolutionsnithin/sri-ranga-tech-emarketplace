// TEST-ONLY database adapter that talks to a real PostgreSQL through the psql client, so SQL, triggers and constraints are exercised for real
// even where the `pg` driver is not installed. Connection comes from the standard PG* environment variables.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const MIG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');
const lit = v => v === null || v === undefined ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : typeof v === 'boolean' ? (v ? 'true' : 'false')
  : v instanceof Date ? `'${v.toISOString()}'` : Buffer.isBuffer(v) ? `'\\x${v.toString('hex')}'` : `'${String(v).replace(/'/g, "''")}'`;
const inline = (sql, params) => sql.replace(/\$(\d+)/g, (_m, n) => lit(params[n - 1]));
function psql(args, input) {
  const r = spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...args], { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) { const e = new Error((r.stderr || '').trim() || 'psql failed'); e.stderr = r.stderr; throw e; }
  return r.stdout;
}
export const psqlAvailable = () => { try { execFileSync('psql', ['-X', '-At', '-d', 'postgres', '-c', 'select 1'], { stdio: 'pipe' }); return true; } catch { return false; } };
export function makeDb(dbname) {
  const run = (text, params = []) => {
    const sql = inline(text, params).trim().replace(/;+\s*$/, '');
    const returns = /^(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql);
    if (returns) {
      const wrapped = /^(select|with)\b/i.test(sql) ? `SELECT coalesce(json_agg(row_to_json(q)),'[]'::json) FROM (${sql}) q`
        : `WITH q AS (${sql}) SELECT coalesce(json_agg(row_to_json(q)),'[]'::json) FROM q`;
      const rows = JSON.parse(psql(['-d', dbname, '-At', '-c', wrapped]).trim() || '[]'); // bytea comes back from row_to_json as \\x-hex; give it the same Buffer shape the pg driver returns
      for (const r of rows) for (const k in r) if (typeof r[k] === 'string' && /^\\x[0-9a-f]+$/i.test(r[k])) r[k] = Buffer.from(r[k].slice(2), 'hex');
      return { rows, rowCount: rows.length };
    }
    const out = psql(['-d', dbname, '-c', sql]); const m = /(?:INSERT \d+|UPDATE|DELETE) (\d+)/.exec(out);
    return { rows: [], rowCount: m ? Number(m[1]) : 0 };
  };
  return { query: async (t, p) => run(t, p), dbname };
}
export function createTestDb({ migrations = true, upTo = null } = {}) {
  const name = 'sr_t_' + crypto.randomBytes(5).toString('hex');
  psql(['-d', 'postgres', '-c', `CREATE DATABASE ${name}`]);
  if (migrations) for (const f of fs.readdirSync(MIG).filter(f => f.endsWith('.sql')).sort()) { if (upTo && f > upTo) break; psql(['-d', name, '-f', path.join(MIG, f)]); }
  const db = makeDb(name);
  db.drop = () => { try { psql(['-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`]); } catch { /* best effort */ } };
  db.sql = (text) => psql(['-d', name, '-At', '-c', text]).trim();
  return db;
}
