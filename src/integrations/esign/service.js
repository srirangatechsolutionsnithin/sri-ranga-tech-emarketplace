import crypto from 'node:crypto';
import { STATUS, ProviderError } from '../status.js';
import { inspectSignedPdf } from './pdf.js';
// Agreements and electronic signing through an authorised ESP. An HTTP 200 or a "signed" callback is never proof of signing: the signed PDF is fetched and verified.
// VERIFIED requires (1) authentic callback, (2) fetched PDF whose original bytes are untouched, (3) a signature range covering the file, and (4) a real signature verifier
// confirming signature + certificate chain. Without (4) the result is REQUIRES_MANUAL_REVIEW and the agreement stays unsigned.
const err = (code, http = 400) => Object.assign(new Error(code), { code, http });
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const MAX_PDF = 10 * 1024 * 1024;
export const KINDS = ['customer_onboarding', 'vendor', 'service', 'amc', 'purchase', 'quotation_acceptance', 'other'];
const AG = a => ({ id: a.id, kind: a.kind, title: a.title, status: a.status, sha256: a.sha256, createdAt: a.created_at, updatedAt: a.updated_at });
const RQ = r => ({ id: r.id, agreementId: r.agreement_id, status: r.status, errorCode: r.error_code, expiresAt: r.expires_at, completedAt: r.completed_at });
export function createEsignService({ db, audit, consent, provider, files, signatureVerifier = null, ttlSeconds = 86400, logger = null, now = () => new Date() }) {
  const ev = (type, o = {}) => audit.safeRecord({ category: o.category ?? 'esign', eventType: 'esign.' + type, severity: o.severity ?? 'info', outcome: o.outcome ?? 'success', actorId: o.actorId, targetType: o.targetType ?? 'esign_request', targetId: o.targetId, provider: provider.name, providerRef: o.providerRef, errorCode: o.errorCode, detail: o.detail });
  const storeFile = async (buf, { kind, ownerId, name }) => {
    const key = await files.put(buf); const scan = (await files.scan?.(buf)) ?? 'not_scanned';
    await db.query(`INSERT INTO files(id,kind,owner_id,name,mime,size_bytes,sha256,scan) VALUES($1,$2,$3,$4,'application/pdf',$5,$6,$7)`, [key, kind, ownerId, name.slice(0, 120), buf.length, sha(buf), scan]); return key;
  };
  async function createAgreement({ kind, userId, title, pdf, createdBy }) {
    if (!KINDS.includes(kind)) throw err('invalid_kind'); if (!title || String(title).trim().length < 3) throw err('invalid_title');
    if (!Buffer.isBuffer(pdf) || pdf.length < 8 || pdf.length > MAX_PDF || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw err('invalid_pdf');
    const u = (await db.query('SELECT id FROM users WHERE id=$1', [userId])).rows[0]; if (!u) throw err('user_not_found', 404);
    const h = sha(pdf), key = await storeFile(pdf, { kind: 'agreement', ownerId: userId, name: String(title).trim() + '.pdf' });
    const a = (await db.query(`INSERT INTO agreements(kind,user_id,title,status,file_id,sha256,created_by) VALUES($1,$2,$3,'final',$4,$5,$6) RETURNING *`, [kind, userId, String(title).trim().slice(0, 200), key, h, createdBy])).rows[0];
    await ev('document_hash_generated', { actorId: createdBy, targetType: 'agreement', targetId: a.id, detail: { sha256: h, kind } }); return AG(a);
  }
  async function start({ agreementId, userId, consentAccepted, signerName = '' }) {
    if (provider.enabled === false) throw err('integration_not_enabled', 503);
    if (consentAccepted !== true) throw err('consent_required', 403);
    const a = (await db.query('SELECT * FROM agreements WHERE id=$1 AND user_id=$2', [agreementId, userId])).rows[0]; if (!a) throw err('not_found', 404);
    if (a.status !== 'final') throw err(a.status === 'signing' ? 'signing_in_progress' : 'not_signable', 409);
    const pdf = await files.get(a.file_id);
    if (sha(pdf) !== a.sha256) { await ev('document_integrity_mismatch', { category: 'security', severity: 'critical', outcome: 'failure', targetType: 'agreement', targetId: a.id, errorCode: 'stored_document_changed' }); throw err('document_integrity_failure', 409); }
    const c = await consent.record({ userId, purpose: 'esign', status: 'granted' });
    const nonce = crypto.randomBytes(16).toString('base64url'), id = crypto.randomUUID();
    let rq;
    try { rq = (await db.query(`INSERT INTO esign_requests(id,agreement_id,user_id,provider,document_sha256,consent_id,nonce_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [id, a.id, userId, provider.name, a.sha256, c.id, sha(nonce), new Date(now().getTime() + ttlSeconds * 1000)])).rows[0]; }
    catch (e) { if (/esign_requests_one_open_per_agreement|duplicate key/.test(e.message)) throw err('signing_in_progress', 409); throw e; }
    await db.query(`UPDATE agreements SET status='signing', updated_at=now() WHERE id=$1`, [a.id]);
    await ev('request_created', { actorId: userId, targetId: rq.id, detail: { agreement_id: a.id, sha256: a.sha256 } }); await ev('consent_obtained', { actorId: userId, targetId: rq.id, detail: { consent_id: c.id } });
    try {
      const r = await provider.initiate({ requestId: rq.id, agreementId: a.id, documentSha256: a.sha256, documentBase64: pdf.toString('base64'), nonce, signerName });
      await db.query(`UPDATE esign_requests SET provider_ref=$2, initiated_at=now(), updated_at=now() WHERE id=$1`, [rq.id, r.providerRef]);
      await db.query(`INSERT INTO integration_transactions(provider,kind,user_id,status,provider_ref,duration_ms) VALUES($1,'esign_init',$2,'PENDING',$3,$4)`, [provider.name, userId, r.providerRef, r.durationMs ?? null]);
      await ev('initiated', { actorId: userId, targetId: rq.id, providerRef: r.providerRef }); return { request: RQ({ ...rq }), redirectUrl: r.redirectUrl };
    } catch (e) {
      const code = e instanceof ProviderError ? e.code : 'initiate_failed';
      await db.query(`UPDATE esign_requests SET status='FAILED', error_code=$2, updated_at=now() WHERE id=$1`, [rq.id, code]); await db.query(`UPDATE agreements SET status='final', updated_at=now() WHERE id=$1`, [a.id]);
      await ev('failed', { actorId: userId, targetId: rq.id, outcome: 'failure', severity: 'warning', errorCode: code }); throw err(e instanceof ProviderError && e.retryable ? 'provider_unavailable' : 'signing_unavailable', 502);
    }
  }
  async function finish(rq, status, code, { agreementStatus = null } = {}) {
    const r = (await db.query(`UPDATE esign_requests SET status=$2, error_code=$3, completed_at=now(), updated_at=now() WHERE id=$1 AND status='PENDING' RETURNING *`, [rq.id, status, code])).rows[0]; if (!r) return null;
    if (agreementStatus) await db.query(`UPDATE agreements SET status=$2, updated_at=now() WHERE id=$1`, [rq.agreement_id, agreementStatus]); return r;
  }
  // Called by the public callback endpoint. Throws {http:401} only for an unauthenticated callback; everything else is idempotent and answered 200.
  async function callback({ headers, rawBody }) {
    const v = provider.verifyCallback({ headers, rawBody });
    if (!v.valid) { await ev('callback_validation_failed', { category: 'security', severity: 'warning', outcome: 'denied', errorCode: v.reason, targetType: 'esign_callback' }); throw err('invalid_callback', 401); }
    const dup = await db.query(`INSERT INTO esign_callbacks(provider,event_id,valid,outcome) VALUES($1,$2,true,$3) ON CONFLICT (provider,event_id) DO NOTHING RETURNING id`, [provider.name, v.eventId, v.outcome]);
    if (!dup.rowCount) { await ev('callback_duplicate', { severity: 'notice', outcome: 'success', targetType: 'esign_callback', providerRef: v.providerRef, detail: { event_id: v.eventId } }); return { duplicate: true }; }
    const rq = (await db.query('SELECT * FROM esign_requests WHERE provider=$1 AND provider_ref=$2', [provider.name, v.providerRef])).rows[0];
    if (!rq) { await ev('callback_unknown_transaction', { severity: 'warning', outcome: 'denied', targetType: 'esign_callback', providerRef: v.providerRef }); return { ignored: true }; }
    await db.query('UPDATE esign_callbacks SET esign_request_id=$2 WHERE provider=$1 AND event_id=$3', [provider.name, rq.id, v.eventId]);
    if (rq.status !== 'PENDING') return { status: rq.status, already: true };
    if (new Date(rq.expires_at) <= now()) { await finish(rq, STATUS.EXPIRED, 'expired', { agreementStatus: 'final' }); await ev('failed', { targetId: rq.id, outcome: 'failure', errorCode: 'expired', providerRef: v.providerRef }); return { status: STATUS.EXPIRED }; }
    if (v.outcome === 'cancelled') { await finish(rq, STATUS.CANCELLED, 'user_cancelled', { agreementStatus: 'final' }); await ev('cancelled', { targetId: rq.id, outcome: 'denied', providerRef: v.providerRef, actorId: rq.user_id }); return { status: STATUS.CANCELLED }; }
    if (v.outcome === 'failed' || v.outcome === 'otp_failed') { const c = v.outcome === 'otp_failed' ? 'otp_failed' : 'signing_failed'; await finish(rq, STATUS.FAILED, c, { agreementStatus: 'final' }); await ev('failed', { targetId: rq.id, outcome: 'failure', severity: 'notice', errorCode: c, providerRef: v.providerRef }); return { status: STATUS.FAILED }; }
    if (v.outcome !== 'signed') { await finish(rq, STATUS.REQUIRES_MANUAL_REVIEW, 'unknown_outcome'); await ev('failed', { targetId: rq.id, outcome: 'error', severity: 'warning', errorCode: 'unknown_outcome', providerRef: v.providerRef }); return { status: STATUS.REQUIRES_MANUAL_REVIEW }; }
    return retrieveAndVerify(rq);
  }
  async function retrieveAndVerify(rq) {
    const ag = (await db.query('SELECT * FROM agreements WHERE id=$1', [rq.agreement_id])).rows[0];
    let got; try { got = await provider.fetchSigned({ providerRef: rq.provider_ref }); } catch (e) {
      const code = e instanceof ProviderError ? e.code : 'fetch_failed'; await finish(rq, STATUS.REQUIRES_MANUAL_REVIEW, code); await ev('failed', { targetId: rq.id, outcome: 'failure', severity: 'warning', errorCode: code, providerRef: rq.provider_ref }); return { status: STATUS.REQUIRES_MANUAL_REVIEW, errorCode: code };
    }
    const original = await files.get(ag.file_id); const insp = inspectSignedPdf(got.bytes, original);
    await ev('signed_document_retrieved', { targetId: rq.id, providerRef: rq.provider_ref, detail: { bytes: got.bytes.length } });
    let status, code = null, verdict = { ok: false }, checked = false;
    if (!insp.isPdf) { status = STATUS.FAILED; code = 'invalid_pdf'; }
    else if (sha(original) !== rq.document_sha256) { status = STATUS.FAILED; code = 'stored_original_changed'; }
    else if (!insp.originalIntact) { status = STATUS.FAILED; code = 'document_tampered'; }
    else if (!insp.signatures || !insp.byteRangeOk || !insp.contentsPresent) { status = STATUS.FAILED; code = 'invalid_signature_structure'; }
    else if (!signatureVerifier) { status = STATUS.REQUIRES_MANUAL_REVIEW; code = 'signature_verifier_not_configured'; }
    else {
      try { verdict = await signatureVerifier({ signed: got.bytes, original, inspection: insp }); checked = true; } catch { verdict = { ok: false, reason: 'verifier_error' }; }
      if (verdict.ok && verdict.chainOk !== false) status = STATUS.VERIFIED; else if (verdict.reason === 'verifier_error') { status = STATUS.REQUIRES_MANUAL_REVIEW; code = 'verifier_error'; checked = false; } else { status = STATUS.FAILED; code = verdict.reason === 'invalid_certificate' || verdict.chainOk === false ? 'invalid_certificate' : 'invalid_signature'; }
    }
    if (code === 'document_tampered' || code === 'stored_original_changed') await ev('document_integrity_mismatch', { category: 'security', severity: 'critical', outcome: 'failure', targetId: rq.id, errorCode: code, providerRef: rq.provider_ref });
    if (insp.isPdf) {
      const key = await storeFile(got.bytes, { kind: 'signed_agreement', ownerId: rq.user_id, name: ag.title + ' (signed).pdf' });
      await db.query(`INSERT INTO signed_documents(esign_request_id,file_id,sha256,verification_status,signature_checked,signer_subject,certificate_serial,signed_at,verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [rq.id, key, insp.sha256, status, checked && status === STATUS.VERIFIED, verdict.signerSubject ?? null, verdict.certSerial ?? null, verdict.signedAt ?? null, status === STATUS.VERIFIED ? now() : null]);
    }
    const r = await finish(rq, status, code, { agreementStatus: status === STATUS.VERIFIED ? 'signed' : status === STATUS.FAILED ? 'final' : null });
    await ev('signature_verification_completed', { targetId: rq.id, outcome: status === STATUS.VERIFIED ? 'success' : 'failure', severity: status === STATUS.VERIFIED ? 'info' : 'warning', errorCode: code ?? undefined, providerRef: rq.provider_ref, detail: { status, structure_ok: insp.byteRangeOk, original_intact: insp.originalIntact } });
    if (status === STATUS.VERIFIED) await ev('signing_successful', { targetId: rq.id, actorId: rq.user_id, providerRef: rq.provider_ref });
    return { status, errorCode: code, request: r ? RQ(r) : null };
  }
  // Staff decision after a REQUIRES_MANUAL_REVIEW result (for example when no signature verifier is wired yet).
  async function manualReview({ requestId, reviewerId, decision, note }) {
    if (!['approve', 'reject'].includes(decision)) throw err('invalid_decision'); if (!note || String(note).trim().length < 5) throw err('note_required');
    const rq = (await db.query(`SELECT * FROM esign_requests WHERE id=$1 AND status='REQUIRES_MANUAL_REVIEW'`, [requestId])).rows[0]; if (!rq) throw err('not_in_review', 409);
    const sd = (await db.query('SELECT * FROM signed_documents WHERE esign_request_id=$1', [rq.id])).rows[0]; if (decision === 'approve' && !sd) throw err('no_signed_document', 409);
    const st = decision === 'approve' ? STATUS.VERIFIED : STATUS.FAILED;
    await db.query(`UPDATE esign_requests SET status=$2, error_code=$3, completed_at=now(), updated_at=now() WHERE id=$1`, [rq.id, st, decision === 'approve' ? null : 'manual_rejection']);
    if (sd) await db.query(`UPDATE signed_documents SET verification_status=$2, verified_at=CASE WHEN $2='VERIFIED' THEN now() ELSE NULL END WHERE id=$1`, [sd.id, st]);
    await db.query(`UPDATE agreements SET status=$2, updated_at=now() WHERE id=$1`, [rq.agreement_id, decision === 'approve' ? 'signed' : 'final']);
    await ev(decision === 'approve' ? 'manual_approved' : 'manual_rejected', { category: 'admin', actorId: reviewerId, severity: 'notice', targetId: rq.id, detail: { note_length: String(note).length, signature_checked: false } }); return { status: st };
  }
  async function cancel({ userId, requestId }) {
    const rq = (await db.query(`SELECT * FROM esign_requests WHERE id=$1 AND user_id=$2`, [requestId, userId])).rows[0]; if (!rq) throw err('not_found', 404);
    const r = await finish(rq, STATUS.CANCELLED, 'user_cancelled', { agreementStatus: 'final' }); if (!r) throw err('not_cancellable', 409); await ev('cancelled', { actorId: userId, targetId: rq.id, outcome: 'denied' }); return RQ(r);
  }
  // Download of the original or signed agreement: owner or authorised staff only; re-hashes the stored bytes; always audited.
  async function getDocument({ agreementId, which = 'original', actor, staffAllowed = false }) {
    const a = (await db.query('SELECT * FROM agreements WHERE id=$1', [agreementId])).rows[0];
    const owner = a && a.user_id === actor.id;
    if (!a || (!owner && !staffAllowed)) { await ev('document_access_denied', { category: 'authorization', severity: 'warning', outcome: 'denied', actorId: actor.id, targetType: 'agreement', targetId: agreementId }); throw err('not_found', 404); }
    let fileId, expected;
    if (which === 'signed' || which === 'review') { // 'review' = a signed copy awaiting manual review; staff only, so a reviewer can read what they are approving
      if (which === 'review' && !staffAllowed) throw err('not_found', 404);
      const sd = (await db.query(`SELECT s.* FROM signed_documents s JOIN esign_requests r ON r.id=s.esign_request_id WHERE r.agreement_id=$1 AND s.verification_status=$2 ORDER BY s.created_at DESC LIMIT 1`, [agreementId, which === 'review' ? 'REQUIRES_MANUAL_REVIEW' : 'VERIFIED'])).rows[0]; if (!sd) throw err('not_found', 404); fileId = sd.file_id; expected = sd.sha256; }
    else { fileId = a.file_id; expected = a.sha256; }
    const buf = await files.get(fileId);
    if (sha(buf) !== expected) { await ev('document_integrity_mismatch', { category: 'security', severity: 'critical', outcome: 'failure', actorId: actor.id, targetType: 'agreement', targetId: agreementId, errorCode: 'stored_document_changed' }); throw err('document_integrity_failure', 409); }
    await ev('document_downloaded', { category: 'document_access', actorId: actor.id, targetType: 'agreement', targetId: agreementId, detail: { which, by_owner: owner } });
    return { buf, name: a.title.replace(/[^\w\- ()]+/g, '_').slice(0, 80) + (which === 'signed' ? '-signed' : which === 'review' ? '-signed-UNVERIFIED' : '') + '.pdf' };
  }
  const listOwn = async userId => (await db.query('SELECT * FROM agreements WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [userId])).rows.map(AG);
  const getRequestOwn = async (userId, id) => { const r = (await db.query('SELECT * FROM esign_requests WHERE id=$1 AND user_id=$2', [id, userId])).rows[0]; return r ? RQ(r) : null; };
  const expireStale = async () => { const r = await db.query(`UPDATE esign_requests SET status='EXPIRED', error_code='expired', completed_at=now(), updated_at=now() WHERE status='PENDING' AND expires_at <= $1 RETURNING agreement_id`, [now()]); for (const x of r.rows) await db.query(`UPDATE agreements SET status='final', updated_at=now() WHERE id=$1 AND status='signing'`, [x.agreement_id]); return r.rowCount; };
  const stats = async () => (await db.query(`SELECT status, count(*)::int AS n FROM esign_requests GROUP BY 1`)).rows;
  const reviewQueue = async () => (await db.query(`SELECT r.id, r.agreement_id, r.user_id, r.error_code, r.updated_at, a.title FROM esign_requests r JOIN agreements a ON a.id=r.agreement_id WHERE r.status='REQUIRES_MANUAL_REVIEW' ORDER BY r.updated_at DESC LIMIT 100`)).rows;
  return { createAgreement, start, callback, manualReview, cancel, getDocument, listOwn, getRequestOwn, expireStale, stats, reviewQueue };
}
