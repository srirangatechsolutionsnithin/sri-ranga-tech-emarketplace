import path from 'node:path'; import fs from 'node:fs';
import { runExport, verifyExportDir, validateScope } from './export.js';
// Lifecycle of an authorised evidence request. Every step is one atomic UPDATE guarded by the expected previous status (race-safe, no skipped steps),
// stamps its own timestamp, and writes an audit event. The 4-hour clock runs from received_at.
const FLOW = { authorize: ['received', 'authorized'], startCollection: ['authorized', 'collecting'], completeCollection: ['collecting', 'collected'], review: ['collected', 'reviewed'], generate: ['reviewed', 'exported'], deliver: ['exported', 'delivered'] };
const err = (code, msg = code) => Object.assign(new Error(msg), { code });
export function createExportRequests({ db, audit, logger = null, outDir, key = null, keyId = 1, slaHours = 4, alertMinutes = 60, requireSecondApprover = false, requireEncryption = true, now = () => new Date(), supportEmail = null }) {
  const ev = (type, row, extra = {}, severity = 'notice') => audit.safeRecord({ category: 'admin', eventType: 'log_export.' + type, severity, targetType: 'log_export_request', targetId: row.id, action: type, outcome: 'success', detail: { reference: row.reference, status: row.status, ...extra } });
  async function step(name, id, actorId, set, extra = {}) {
    const [from, to] = FLOW[name]; const cols = Object.keys(set); const vals = Object.values(set);
    const r = await db.query(`UPDATE log_export_requests SET status=$1, updated_at=now(), ${cols.map((c, i) => `${c}=$${i + 4}`).join(', ')} WHERE id=$2 AND status=$3 RETURNING *`, [to, id, from, ...vals]);
    if (!r.rowCount) { const cur = (await db.query('SELECT status FROM log_export_requests WHERE id=$1', [id])).rows[0]; throw err(cur ? 'invalid_transition' : 'not_found', cur ? `cannot ${name} from ${cur.status}` : 'not found'); }
    await ev(name, r.rows[0], extra); return r.rows[0];
  }
  return {
    FLOW,
    async create({ reference, authority, legalBasis, requestedBy, scope }) {
      if (![reference, authority, legalBasis].every(x => typeof x === 'string' && x.trim().length >= 3)) throw err('invalid_request', 'reference, authority and legalBasis are required');
      const sc = validateScope(scope), t = now(), deadline = new Date(t.getTime() + slaHours * 3600_000);
      const r = await db.query(`INSERT INTO log_export_requests(reference,requesting_authority,legal_basis,requested_by,scope,received_at,deadline_at) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7) RETURNING *`,
        [reference.trim().slice(0, 200), authority.trim().slice(0, 200), legalBasis.trim().slice(0, 500), requestedBy, JSON.stringify(sc), t, deadline]);
      await ev('received', r.rows[0], { deadline_at: deadline.toISOString() }); return r.rows[0];
    },
    async authorize(id, approverId) {
      const cur = (await db.query('SELECT requested_by FROM log_export_requests WHERE id=$1', [id])).rows[0]; if (!cur) throw err('not_found');
      if (requireSecondApprover && cur.requested_by === approverId) throw err('second_approver_required', 'the requester cannot authorise their own request');
      return step('authorize', id, approverId, { authorized_at: now(), authorized_by: approverId });
    },
    async collect(id, actorId) { // authorized -> collecting -> collected, producing the package
      const row = await step('startCollection', id, actorId, { collection_started_at: now() });
      try {
        const res = await runExport({ db, scope: row.scope, outDir, exportId: row.id, reference: row.reference, authority: row.requesting_authority, key, keyId, requireEncryption, now });
        return step('completeCollection', id, actorId, { collection_completed_at: now(), source_gaps: JSON.stringify(res.gaps), manifest_sha256: res.manifestSha256, export_path: res.dir }, { rows: res.manifest.row_counts, gaps: res.gaps.length, chain: res.manifest.chain.status });
      } catch (e) {
        await db.query(`UPDATE log_export_requests SET status='failed', updated_at=now(), delivery_note=$2 WHERE id=$1`, [id, 'collection failed: ' + String(e.code || e.message).slice(0, 100)]);
        await audit.safeRecord({ category: 'admin', eventType: 'log_export.failed', severity: 'error', targetType: 'log_export_request', targetId: id, outcome: 'error', errorCode: String(e.code || 'collect_failed') }); throw e;
      }
    },
    review: (id, reviewerId) => step('review', id, reviewerId, { review_completed_at: now(), reviewed_by: reviewerId }),
    async generate(id, actorId) { // final integrity gate: files on disk must still match the manifest hashes
      const row = (await db.query('SELECT * FROM log_export_requests WHERE id=$1', [id])).rows[0]; if (!row) throw err('not_found');
      if (row.status !== 'reviewed') throw err('invalid_transition', `cannot generate from ${row.status}`);
      const mpath = path.join(row.export_path, key ? 'MANIFEST.json.enc' : 'MANIFEST.json'); if (!fs.existsSync(mpath)) throw err('manifest_missing');
      const files = (await import('./exportManifest.js')).readManifest(row.export_path, key);
      const v = verifyExportDir(row.export_path, files); if (!v.ok) { await audit.safeRecord({ category: 'security', eventType: 'log_export.integrity_failure', severity: 'critical', targetType: 'log_export_request', targetId: id, outcome: 'failure', detail: { bad: v.bad } }); throw err('integrity_check_failed', JSON.stringify(v.bad)); }
      return step('generate', id, actorId, { export_generated_at: now() }, { files: files.files.length });
    },
    deliver: (id, actorId, { deliveredTo, note = null }) => { if (!deliveredTo || String(deliveredTo).trim().length < 3) throw err('invalid_request', 'deliveredTo is required'); return step('deliver', id, actorId, { delivered_at: now(), delivered_to: String(deliveredTo).slice(0, 200), delivery_note: note && String(note).slice(0, 500) }); },
    async reject(id, actorId, reason) {
      const r = await db.query(`UPDATE log_export_requests SET status='rejected', updated_at=now(), delivery_note=$2 WHERE id=$1 AND status IN ('received','authorized') RETURNING *`, [id, String(reason || '').slice(0, 500)]);
      if (!r.rowCount) throw err('invalid_transition'); await ev('rejected', r.rows[0], { reason: String(reason || '').slice(0, 200) }, 'warning'); return r.rows[0];
    },
    // Called by a scheduler (scripts/log-sla-check.js). Alerts once when within alertMinutes of the deadline and once on breach.
    async checkDeadlines() {
      const t = now(), out = { approaching: [], breached: [] };
      const open = (await db.query(`SELECT * FROM log_export_requests WHERE status NOT IN ('delivered','rejected','failed')`)).rows;
      for (const r of open) {
        const left = (new Date(r.deadline_at) - t) / 60000;
        const mail = (subject, body) => supportEmail ? db.query('INSERT INTO outbox(to_email,subject,body) VALUES($1,$2,$3)', [supportEmail, subject, body]) : null;
        if (left <= 0 && !r.breach_alerted_at) {
          await db.query('UPDATE log_export_requests SET breach_alerted_at=$2 WHERE id=$1', [r.id, t]); out.breached.push(r.id);
          await audit.safeRecord({ category: 'security', eventType: 'log_export.deadline_breached', severity: 'critical', targetType: 'log_export_request', targetId: r.id, outcome: 'failure', detail: { reference: r.reference, status: r.status } });
          logger?.error('log_export_deadline_breached', { id: r.id, status: r.status }); await mail(`[URGENT] Log request ${r.reference} has missed its ${slaHours}h deadline`, `Request ${r.id} (${r.reference}) is in status ${r.status} and past its deadline ${new Date(r.deadline_at).toISOString()}.`);
        } else if (left > 0 && left <= alertMinutes && !r.deadline_alerted_at) {
          await db.query('UPDATE log_export_requests SET deadline_alerted_at=$2 WHERE id=$1', [r.id, t]); out.approaching.push(r.id);
          await audit.safeRecord({ category: 'security', eventType: 'log_export.deadline_approaching', severity: 'warning', targetType: 'log_export_request', targetId: r.id, outcome: 'pending', detail: { reference: r.reference, status: r.status, minutes_left: Math.round(left) } });
          logger?.warn('log_export_deadline_approaching', { id: r.id, minutes_left: Math.round(left) }); await mail(`Log request ${r.reference}: ${Math.round(left)} minutes to the ${slaHours}h deadline`, `Request ${r.id} is in status ${r.status}.`);
        }
      }
      return out;
    },
    // How the 4-hour target is measured: received_at -> delivered_at.
    async slaReport() {
      const rows = (await db.query(`SELECT id, reference, status, received_at, delivered_at, deadline_at, EXTRACT(EPOCH FROM (delivered_at - received_at))/3600 AS hours_to_deliver FROM log_export_requests ORDER BY received_at DESC LIMIT 200`)).rows;
      return rows.map(r => ({ ...r, hours_to_deliver: r.hours_to_deliver == null ? null : Number(Number(r.hours_to_deliver).toFixed(3)), within_sla: r.delivered_at ? new Date(r.delivered_at) <= new Date(r.deadline_at) : null, overdue: !r.delivered_at && !['rejected', 'failed'].includes(r.status) && new Date(r.deadline_at) < now() }));
    },
  };
}
