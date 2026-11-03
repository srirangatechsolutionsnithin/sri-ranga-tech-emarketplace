import pg from 'pg';
import { config } from './config.js';
pg.types.setTypeParser(20, Number); // bigint paise fit safely in a JS number
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
export async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
}
