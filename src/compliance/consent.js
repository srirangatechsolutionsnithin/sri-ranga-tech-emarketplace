import { PURPOSES, noticeFor } from './notices.js';
const err = (code, http = 400) => Object.assign(new Error(code), { code, http });
// Insert-only consent evidence. One purpose per record; nothing is bundled. Current state of a purpose = its latest record.
export function createConsentService({ db, audit }) {
  const latest = async (userId, purpose) => (await db.query('SELECT * FROM consent_records WHERE user_id=$1 AND purpose=$2 ORDER BY created_at DESC, id DESC LIMIT 1', [userId, purpose])).rows[0] ?? null;
  async function record({ userId, purpose, status, requestId = null, correlationId = null }) {
    if (!PURPOSES.includes(purpose)) throw err('invalid_purpose'); if (!['granted', 'declined', 'withdrawn'].includes(status)) throw err('invalid_status');
    const n = noticeFor(purpose), cur = await latest(userId, purpose);
    if (status === 'withdrawn' && cur?.status !== 'granted') throw err('nothing_to_withdraw', 409);
    const r = (await db.query(`INSERT INTO consent_records(user_id,purpose,status,notice_version,notice_sha256,request_id,correlation_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [userId, purpose, status, n.version, n.sha256, requestId, correlationId])).rows[0];
    await audit.safeRecord({ category: purpose.startsWith('digilocker') ? 'digilocker' : purpose === 'esign' ? 'esign' : 'application', eventType: 'consent.' + status, actorId: userId, targetType: 'consent', targetId: r.id, action: purpose, outcome: status === 'declined' ? 'denied' : 'success', detail: { purpose, notice_version: n.version } });
    return r;
  }
  return { record, latest, granted: async (userId, purpose) => (await latest(userId, purpose))?.status === 'granted',
    list: async userId => (await db.query(`SELECT DISTINCT ON (purpose) purpose, status, notice_version, created_at FROM consent_records WHERE user_id=$1 ORDER BY purpose, created_at DESC, id DESC`, [userId])).rows,
    notices: () => PURPOSES.map(noticeFor) };
}
