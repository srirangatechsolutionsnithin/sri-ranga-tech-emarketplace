import { getContext } from './context.js';
import { redact } from './redact.js';
export const CATEGORIES = ['application', 'authentication', 'authorization', 'security', 'api_integration', 'gst_verification', 'digilocker', 'document_access', 'esign', 'admin', 'infrastructure', 'deployment', 'business'];
export const SEVERITIES = ['debug', 'info', 'notice', 'warning', 'error', 'critical'];
export const OUTCOMES = ['success', 'failure', 'denied', 'pending', 'error'];
const SQL = `INSERT INTO audit_events(category,event_type,severity,actor_id,actor_role,session_ref,source_ip,user_agent,request_id,correlation_id,target_type,target_id,action,outcome,provider,provider_ref,error_code,environment,component,detail)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb) RETURNING id,event_id`;
const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
// db is anything with query(text, params) (a pg Pool or a transaction client). Pass the client to make the event part of the caller's transaction.
export function createAudit({ db, environment = process.env.NODE_ENV || 'development', component = 'api', logger = null, recordIp = true } = {}) {
  async function record(ev, client = db) {
    if (!CATEGORIES.includes(ev.category)) throw new Error('audit: bad category ' + ev.category);
    const severity = ev.severity ?? 'info', outcome = ev.outcome ?? 'success';
    if (!SEVERITIES.includes(severity)) throw new Error('audit: bad severity'); if (!OUTCOMES.includes(outcome)) throw new Error('audit: bad outcome');
    if (!ev.eventType) throw new Error('audit: eventType required');
    const c = getContext();
    const r = await client.query(SQL, [ev.category, cut(ev.eventType, 120), severity, ev.actorId ?? c.actorId ?? null, cut(ev.actorRole ?? c.actorRole, 40), cut(ev.sessionRef ?? c.sessionRef, 40),
      recordIp ? cut(ev.ip ?? c.ip, 64) : null, recordIp ? cut(ev.userAgent ?? c.userAgent, 200) : null, cut(ev.requestId ?? c.requestId, 64), cut(ev.correlationId ?? c.correlationId, 64),
      cut(ev.targetType, 60), cut(ev.targetId, 120), cut(ev.action, 120), outcome, cut(ev.provider, 60), cut(ev.providerRef, 120), cut(ev.errorCode, 80), environment, component,
      ev.detail == null ? null : JSON.stringify(redact(ev.detail))]);
    return r.rows[0];
  }
  // For paths where a failed audit write must not break the user flow; the failure itself is logged loudly (and is an alertable event).
  async function safeRecord(ev, client = db) {
    try { return await record(ev, client); }
    catch (e) { logger?.error('audit_write_failed', { event_type: ev.eventType, error: e.message }); return null; }
  }
  const verifyChain = async (from = 0, to) => (await db.query('SELECT checked, first_bad_id FROM audit_verify_chain($1,$2)', [from, to ?? '9223372036854775807'])).rows[0];
  return { record, safeRecord, verifyChain };
}
