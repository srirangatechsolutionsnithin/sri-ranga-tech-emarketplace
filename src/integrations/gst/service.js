import { GSTIN_RE } from '../../gst.js';
import { STATUS, ProviderError } from '../status.js';
// GST business verification. "VERIFIED" here means ONLY: the approved provider returned this GSTIN as an active registration whose legal/trade name matches the name
// the user gave at registration. It does NOT prove that the user is authorised to act for the business; `user_confirmed_at` records the user's own declaration and
// grants nothing. Privileges are never derived from this module.
const err = (code, http = 400) => Object.assign(new Error(code), { code, http });
const SUFFIX = /\b(PRIVATE|PVT|LIMITED|LTD|LLP|OPC|COMPANY|CO|INC|THE|AND)\b/g;
export const normName = s => String(s || '').toUpperCase().replace(/&/g, ' AND ').replace(/[^A-Z0-9 ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
export function nameMatches(provided, { legalName, tradeName }) {
  const a = normName(provided); if (a.length < 3) return false;
  return [legalName, tradeName].filter(Boolean).map(normName).some(b => b && (a === b || (Math.min(a.length, b.length) >= 6 && (a.includes(b) || b.includes(a)))));
}
export const maskGstinForDisplay = g => g.slice(0, 2) + '*'.repeat(10) + g.slice(-3);
const view = r => ({ id: r.id, gstin: r.gstin, legalName: r.legal_name, tradeName: r.trade_name, registrationStatus: r.registration_status, constitution: r.constitution, registrationDate: r.registration_date, principalPlace: r.principal_place,
  stateCode: r.state_code, jurisdiction: r.jurisdiction, verificationStatus: r.verification_status, nameMatch: r.name_match, failureCode: r.failure_code, verifiedAt: r.verified_at, userConfirmed: !!r.user_confirmed_at,
  needsConfirmation: r.verification_status === 'VERIFIED' && !r.user_confirmed_at, manualReview: r.verification_status === 'REQUIRES_MANUAL_REVIEW' });
export function createGstService({ db, audit, provider, logger = null, activeValues = ['ACTIVE'], dailyLimit = 10, dedupeSeconds = 60, now = () => new Date() }) {
  const ev = (type, o, row, extra = {}) => audit.safeRecord({ category: 'gst_verification', eventType: 'gst.' + type, severity: o.severity ?? 'info', outcome: o.outcome ?? 'success', actorId: row.userId, targetType: 'business_verification', targetId: row.id, provider: provider.name, providerRef: row.providerRef, errorCode: o.errorCode, detail: { gstin: row.gstin, ...extra } });
  return {
    async verify({ userId, gstin: raw }) {
      const gstin = String(raw || '').trim().toUpperCase(); if (!GSTIN_RE.test(gstin)) throw err('invalid_gstin');
      if (provider.enabled === false) throw err('integration_not_enabled', 503); // awaiting approved API access/credentials: no records, no outbound call
      const u = (await db.query('SELECT id, organisation FROM users WHERE id=$1', [userId])).rows[0]; if (!u) throw err('unauthenticated', 401);
      // idempotency / abuse: same request within the window returns the existing record; daily cap per user
      const recent = (await db.query(`SELECT * FROM business_verifications WHERE user_id=$1 AND gstin=$2 AND updated_at > $3 AND verification_status IN ('PENDING','VERIFIED','REQUIRES_MANUAL_REVIEW')`, [userId, gstin, new Date(now().getTime() - dedupeSeconds * 1000)])).rows[0];
      if (recent) return { duplicate: true, verification: view(recent) };
      const used = (await db.query(`SELECT count(*)::int c FROM integration_transactions WHERE user_id=$1 AND kind='gst_lookup' AND created_at > $2`, [userId, new Date(now().getTime() - 86400_000)])).rows[0].c;
      if (used >= dailyLimit) { await audit.safeRecord({ category: 'gst_verification', eventType: 'gst.rate_limited', severity: 'warning', outcome: 'denied', actorId: userId, detail: { gstin } }); throw err('rate_limited', 429); }
      const bv = (await db.query(`INSERT INTO business_verifications(user_id,gstin,verification_status,provider,api_version,correlation_id) VALUES($1,$2,'PENDING',$3,$4,$5)
        ON CONFLICT (user_id,gstin) DO UPDATE SET verification_status='PENDING', failure_code=NULL, provider=EXCLUDED.provider, api_version=EXCLUDED.api_version, updated_at=now() RETURNING *`, [userId, gstin, provider.name, provider.apiVersion, null])).rows[0];
      const tx = (await db.query(`INSERT INTO integration_transactions(provider,kind,user_id,status) VALUES($1,'gst_lookup',$2,'PENDING') RETURNING id`, [provider.name, userId])).rows[0].id;
      const rowRef = { id: bv.id, userId, gstin }; await ev('initiated', { outcome: 'pending' }, rowRef);
      const finish = async (status, { code = null, data = null, providerRef = null, http = null, ms = null, attempts = 1, nameMatch = 'not_checked' } = {}) => {
        const verified = status === STATUS.VERIFIED;
        const r = (await db.query(`UPDATE business_verifications SET verification_status=$2, failure_code=$3, name_match=$4, provider_ref=$5, legal_name=$6, trade_name=$7, registration_status=$8, constitution=$9, registration_date=$10, principal_place=$11, state_code=$12, jurisdiction=$13,
          verified_at=CASE WHEN $14::boolean THEN now() ELSE verified_at END, last_verified_at=CASE WHEN $15::boolean THEN now() ELSE last_verified_at END, user_confirmed_at=CASE WHEN $14::boolean AND $5 IS NOT DISTINCT FROM provider_ref THEN user_confirmed_at ELSE NULL END, updated_at=now() WHERE id=$1 RETURNING *`,
          [bv.id, status, code, nameMatch, providerRef, data?.legalName ?? null, data?.tradeName ?? null, data?.registrationStatus ?? null, data?.constitution ?? null, /^\d{4}-\d{2}-\d{2}$/.test(data?.registrationDate || '') ? data.registrationDate : null, data?.principalPlace ?? null, data?.stateCode ?? null, data?.jurisdiction ?? null, verified, !!data])).rows[0];
        await db.query(`UPDATE integration_transactions SET status=$2, provider_ref=$3, http_status=$4, duration_ms=$5, attempts=$6, error_code=$7, updated_at=now() WHERE id=$1`, [tx, status, providerRef, http, ms, attempts, code]);
        return r;
      };
      let res;
      try { res = await provider.lookup({ gstin }); }
      catch (e) {
        const code = e instanceof ProviderError ? e.code : 'provider_error';
        const hard = ['provider_auth_failed', 'host_not_allowed', 'insecure_url', 'provider_not_configured', 'invalid_url', 'credentials_in_url'].includes(code);
        const status = hard ? STATUS.FAILED : STATUS.REQUIRES_MANUAL_REVIEW; // outage or malformed answer -> a human decides; never VERIFIED
        const r = await finish(status, { code: hard ? code : code === 'malformed_response' ? 'malformed_response' : 'provider_unavailable', http: e.httpStatus ?? null, attempts: e.attempts ?? 1 });
        await ev('failed', { outcome: 'failure', severity: hard ? 'error' : 'warning', errorCode: code }, { ...rowRef, providerRef: null }, { status });
        logger?.warn('gst_verification_not_completed', { code, status }); return { verification: view(r) };
      }
      const common = { http: res.httpStatus, ms: res.durationMs, attempts: res.attempts };
      if (!res.found) { const r = await finish(STATUS.FAILED, { ...common, code: 'gstin_not_found' }); await ev('failed', { outcome: 'failure', errorCode: 'gstin_not_found' }, rowRef); return { verification: view(r) }; }
      const d = res.data;
      if (!d?.gstin || !d.legalName || !d.registrationStatus) { const r = await finish(STATUS.REQUIRES_MANUAL_REVIEW, { ...common, code: 'incomplete_response' }); await ev('manual_review', { outcome: 'pending', severity: 'warning', errorCode: 'incomplete_response' }, rowRef); return { verification: view(r) }; }
      if (d.gstin.toUpperCase() !== gstin) { const r = await finish(STATUS.REQUIRES_MANUAL_REVIEW, { ...common, code: 'gstin_mismatch' }); await ev('manual_review', { outcome: 'pending', severity: 'warning', errorCode: 'gstin_mismatch' }, rowRef); return { verification: view(r) }; }
      const data = { ...d, gstin };
      if (!activeValues.map(x => x.toUpperCase()).includes(d.registrationStatus.toUpperCase())) {
        const r = await finish(STATUS.FAILED, { ...common, data, providerRef: res.providerRef, code: 'registration_not_active', nameMatch: nameMatches(u.organisation, d) ? 'match' : 'mismatch' });
        await ev('failed', { outcome: 'failure', errorCode: 'registration_not_active' }, { ...rowRef, providerRef: res.providerRef }, { registration_status: d.registrationStatus }); return { verification: view(r) };
      }
      const match = nameMatches(u.organisation, d);
      if (!match) { const r = await finish(STATUS.REQUIRES_MANUAL_REVIEW, { ...common, data, providerRef: res.providerRef, code: 'name_mismatch', nameMatch: 'mismatch' }); await ev('business_mismatch', { outcome: 'pending', severity: 'warning', errorCode: 'name_mismatch' }, { ...rowRef, providerRef: res.providerRef }); return { verification: view(r) }; }
      const r = await finish(STATUS.VERIFIED, { ...common, data, providerRef: res.providerRef, nameMatch: 'match' }); await ev('completed', {}, { ...rowRef, providerRef: res.providerRef }); return { verification: view(r) };
    },
    // The user declares they are associated with the verified business. Recorded for evidence; grants no privilege.
    async confirm({ userId, id }) {
      const r = await db.query(`UPDATE business_verifications SET user_confirmed_at=now(), updated_at=now() WHERE id=$1 AND user_id=$2 AND verification_status='VERIFIED' AND user_confirmed_at IS NULL RETURNING *`, [id, userId]);
      if (!r.rowCount) { const cur = (await db.query('SELECT verification_status FROM business_verifications WHERE id=$1 AND user_id=$2', [id, userId])).rows[0]; throw err(cur ? 'not_confirmable' : 'not_found', cur ? 409 : 404); }
      await audit.safeRecord({ category: 'gst_verification', eventType: 'gst.user_confirmed_association', actorId: userId, targetType: 'business_verification', targetId: id, detail: { gstin: r.rows[0].gstin } }); return view(r.rows[0]);
    },
    async list(userId) { return (await db.query('SELECT * FROM business_verifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20', [userId])).rows.map(view); },
    // staff queue
    async queue({ status = 'REQUIRES_MANUAL_REVIEW', limit = 100 } = {}) {
      return (await db.query(`SELECT b.id, b.user_id, u.email, u.organisation, b.gstin, b.legal_name, b.trade_name, b.registration_status, b.verification_status, b.name_match, b.failure_code, b.user_confirmed_at, b.created_at, b.updated_at FROM business_verifications b JOIN users u ON u.id=b.user_id WHERE b.verification_status=$1 ORDER BY b.updated_at DESC LIMIT $2`, [status, Math.min(limit, 200)])).rows
        .map(r => ({ ...r, gstin: maskGstinForDisplay(r.gstin) }));
    },
    async review({ id, reviewerId, decision, note }) {
      if (!['approve', 'reject'].includes(decision)) throw err('invalid_decision'); if (!note || String(note).trim().length < 5) throw err('note_required');
      const status = decision === 'approve' ? STATUS.VERIFIED : STATUS.FAILED;
      const r = await db.query(`UPDATE business_verifications SET verification_status=$2, failure_code=CASE WHEN $2='FAILED' THEN 'manual_rejection' ELSE NULL END, reviewed_by=$3, reviewed_at=now(), review_note=$4, verified_at=CASE WHEN $2='VERIFIED' THEN now() ELSE verified_at END, updated_at=now() WHERE id=$1 AND verification_status='REQUIRES_MANUAL_REVIEW' RETURNING *`, [id, status, reviewerId, String(note).trim().slice(0, 500)]);
      if (!r.rowCount) throw err('not_in_review', 409);
      await audit.safeRecord({ category: 'gst_verification', eventType: decision === 'approve' ? 'gst.manual_approved' : 'gst.manual_rejected', severity: 'notice', actorId: reviewerId, targetType: 'business_verification', targetId: id, detail: { gstin: r.rows[0].gstin, note_length: String(note).length } });
      return view(r.rows[0]);
    },
    stats: async () => (await db.query(`SELECT verification_status AS status, count(*)::int AS n FROM business_verifications GROUP BY 1`)).rows,
  };
}
