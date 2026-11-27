import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
const server = createApp().listen(config.port, () => console.log(JSON.stringify({ level: 'info', msg: 'listening', port: config.port })));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => server.close(async () => { await pool.end(); process.exit(0); }));
// An empty catalogue makes every search return nothing. Say so in the log instead of leaving it to be discovered by customers.
pool.query('SELECT count(*)::int n FROM products WHERE active').then(r => { if (!r.rows[0].n) console.warn(JSON.stringify({ level: 'warn', msg: 'catalogue is empty: run `npm run seed:missing` (adds missing SKUs without touching existing prices)' })); }).catch(() => { /* migrations may not have run yet */ });
