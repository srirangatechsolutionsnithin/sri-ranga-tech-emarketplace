// Operator tool: redact stored gateway webhook payloads older than N days (keeps provider, event id, event name, time).
//   node scripts/redact-payment-payloads.js --days 180            dry run: counts only
//   node scripts/redact-payment-payloads.js --days 180 --apply    redacts
// Choose N with your accountant and Razorpay dispute windows in mind (minimum 30). Take a database backup first. Not run automatically.
import { pool } from '../src/db.js'; import { parseDays, REDACT_SQL, COUNT_SQL } from '../src/retention.js';
const days = parseDays(process.argv);
if (days === null) { console.error('Usage: --days <30..3650> [--apply]'); process.exit(1); }
const n = (await pool.query(COUNT_SQL, [days])).rows[0].n;
if (process.argv.includes('--apply')) { const r = await pool.query(REDACT_SQL, [days]); console.log(`APPLIED: ${r.rowCount} payload(s) older than ${days} days redacted.`); }
else console.log(`DRY RUN: ${n} payload(s) older than ${days} days would be redacted.`);
await pool.end();
