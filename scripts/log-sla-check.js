// Run every 5 minutes (cron or systemd timer): raises 4-hour deadline alerts for open log-export requests and expires stale DigiLocker/eSign transactions.
import { pool } from '../src/db.js';
import { config } from '../src/config.js';
import { createIntegrations } from '../src/integrations/index.js';
import { putFile, getFile, scan } from '../src/files.js';
const ia = createIntegrations({ db: pool, cfg: config.integrations, env: config.env, files: { put: putFile, get: getFile, scan }, supportEmail: config.supportEmail, component: 'sla-check' });
try {
  const alerts = await ia.exportRequests.checkDeadlines();
  const dl = await ia.digilocker.expireStale(), es = await ia.esign.expireStale();
  console.log(JSON.stringify({ at: new Date().toISOString(), alerts, expired: { digilocker: dl, esign: es } }));
} catch (e) { console.error('sla check failed:', e.message); process.exitCode = 1; } finally { await pool.end(); }
