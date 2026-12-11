import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
const app = createApp();
const server = app.listen(config.port, () => console.log(JSON.stringify({ level: 'info', msg: 'listening', port: config.port })));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => server.close(async () => { await pool.end(); process.exit(0); }));
// An empty catalogue makes every search return nothing. Say so in the log instead of leaving it to be discovered by customers.
pool.query('SELECT count(*)::int n FROM products WHERE active').then(r => { if (!r.rows[0].n) console.warn(JSON.stringify({ level: 'warn', msg: 'catalogue is empty: run `npm run seed:missing` (adds missing SKUs without touching existing prices)' })); }).catch(() => { /* migrations may not have run yet */ });
// Scheduled report emails: check every 10 minutes whether any schedule is due (row-locked, so more than one instance is safe). REPORT_SCHEDULER=off turns it off.
if (process.env.REPORT_SCHEDULER !== 'off') setInterval(() => app.locals.runReportSchedules().catch(e => console.error(JSON.stringify({ level: 'error', msg: 'report schedules failed', error: String(e.message || e) }))), 10 * 60 * 1000).unref();
