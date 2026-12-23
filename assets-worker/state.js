// Durable state: the ledger (what was seen, verified, processed, approved) and a lock so two jobs never overlap.
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite, ensureDir, readJson } from './fsutil.js';

export const ledgerPath = cfg => path.join(cfg.stateDir, 'ledger.json');
export const loadLedger = cfg => readJson(ledgerPath(cfg), { v: 1, drive: {}, items: {}, jobs: [] });
export const saveLedger = (cfg, l) => { l.jobs = (l.jobs || []).slice(-50); atomicWrite(ledgerPath(cfg), JSON.stringify(l, null, 1) + '\n'); };

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Exclusive lock file (wx). A lock whose process is gone, or that is older than ttl, is taken over; a live one makes the job stop.
export function acquireLock(cfg, name = 'worker', ttlMs = 2 * 3600e3) {
  ensureDir(cfg.stateDir);
  const f = path.join(cfg.stateDir, `${name}.lock`);
  for (let i = 0; i < 2; i++) {
    try { const fd = fs.openSync(f, 'wx', 0o640); fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() })); fs.closeSync(fd); return () => { try { fs.unlinkSync(f); } catch { /* gone */ } }; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let cur = {}; try { cur = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* unreadable = stale */ }
      if (cur.pid && alive(cur.pid) && Date.now() - cur.at < ttlMs) throw Object.assign(new Error(`another ${name} job is running (pid ${cur.pid})`), { code: 'LOCKED' });
      try { fs.unlinkSync(f); } catch { /* raced */ }
    }
  }
  throw Object.assign(new Error('could not take the job lock'), { code: 'LOCKED' });
}

export function recordJob(cfg, ledger, job) { ledger.jobs.push({ ...job, finished: new Date().toISOString() }); saveLedger(cfg, ledger); }

// Storefront-use approvals: { items: { SKU: { "<exact file name>": { sha256, kind: original|processed, by, at } } } }.
// A file is publishable only when this exact SKU + file name + SHA-256 is listed. Approvals are never inferred from processing success.
export const loadApprovals = cfg => readJson(cfg.approvalsFile, { v: 1, items: {} });
export const saveApprovals = (cfg, a) => atomicWrite(cfg.approvalsFile, JSON.stringify(a, null, 1) + '\n');
export const isApproved = (a, sku, file, sha256) => { const e = a.items?.[sku]?.[file]; return !!e && e.sha256 === sha256 && !!e.by; };
