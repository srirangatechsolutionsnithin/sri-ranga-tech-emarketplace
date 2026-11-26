import pg from 'pg';
import { config } from './config.js';
import { sessionStatements } from './dbSession.js';
pg.types.setTypeParser(20, Number); // bigint paise fit safely in a JS number
// connectionTimeoutMillis: a suspended managed-Postgres compute needs a moment to wake; fail clearly instead of hanging forever.
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10, connectionTimeoutMillis: 15000, keepAlive: true });
// A managed database can drop idle connections (scale-to-zero, maintenance restarts). Without this listener the pool's 'error' event is
// uncaught and ends the process. The pool discards the dead client and opens a new one on the next query. No connection details are logged.
for (const sql of sessionStatements(process.env)) pool.on('connect', c => c.query(sql).catch(() => {})); // best effort: a refused setting must not stop the connection
pool.on('error', err => console.error(JSON.stringify({ level: 'warn', msg: 'postgres idle client error', code: err.code || null })));
export async function tx(fn) {
  const c = await pool.connect(); let broken;
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  // If ROLLBACK itself fails the connection is unusable: keep the original error and destroy the client instead of returning it to the pool.
  catch (err) { try { await c.query('ROLLBACK'); } catch (e) { broken = e; } throw err; } finally { c.release(broken); }
}
