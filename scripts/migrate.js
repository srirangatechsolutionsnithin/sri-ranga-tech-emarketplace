import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { pool } from '../src/db.js';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
export async function migrate({ reset = false } = {}) {
  if (reset && process.env.NODE_ENV === 'production') throw new Error('migrate reset is disabled when NODE_ENV=production');
  if (reset) await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, at timestamptz DEFAULT now())');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if ((await pool.query('SELECT 1 FROM schema_migrations WHERE name=$1', [f])).rowCount) continue;
    const c = await pool.connect(); // each migration runs atomically
    try { await c.query('BEGIN'); await c.query(fs.readFileSync(path.join(dir, f), 'utf8')); await c.query('INSERT INTO schema_migrations(name) VALUES($1)', [f]); await c.query('COMMIT'); console.log('applied', f); }
    catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await migrate(); await pool.end(); }
