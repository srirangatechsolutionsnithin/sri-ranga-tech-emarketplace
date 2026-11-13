import crypto from 'node:crypto';
import { encrypt, decrypt, sha256hex } from '../../crypto.js';
import { STATUS, ProviderError } from '../status.js';
import { pkce } from './provider.js';
// DigiLocker authentication, account linking and consent-based document retrieval.
// Security decisions (see docs/integrations/DIGILOCKER_INTEGRATION.md):
//  * state is random, stored only as a hash, single use, 10 minute life; the PKCE verifier is stored AES-GCM encrypted and bound to the transaction id.
//  * redirect_uri comes from server configuration only, never from the request.
//  * Accounts are NEVER linked by email or name. Linking requires an already authenticated session (purpose 'link'); login works only for an existing link.
//  * Staff roles cannot sign in through DigiLocker (they need MFA). Tokens are discarded (and revoked where supported) unless retention is explicitly authorised.
const err = (code, http = 400) => Object.assign(new Error(code), { code, http });
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const PUBLIC = t => ({ id: t.id, purpose: t.purpose, status: t.status, errorCode: t.error_code, createdAt: t.created_at, expiresAt: t.expires_at });
export function createDigilockerService({ db, audit, consent, provider, dataKey, subjectKey, trustedIssuers = {}, ttlSeconds = 600, logger = null, now = () => new Date() }) {
  const ev = (type, t, o = {}) => audit.safeRecord({ category: 'digilocker', eventType: 'digilocker.' + type, severity: o.severity ?? 'info', outcome: o.outcome ?? 'success', actorId: o.userId ?? t?.user_id ?? undefined, targetType: 'digilocker_transaction', targetId: t?.id, provider: provider.name, providerRef: o.providerRef, errorCode: o.errorCode, detail: o.detail });
  const setStatus = async (id, status, errorCode = null, providerRef = null) => (await db.query(`UPDATE digilocker_transactions SET status=$2, error_code=$3, provider_ref=COALESCE($4, provider_ref), updated_at=now() WHERE id=$1 RETURNING *`, [id, status, errorCode, providerRef])).rows[0];
  const subjectHash = s => crypto.createHmac('sha256', subjectKey).update(String(s)).digest('hex');
  async function start({ purpose, userId = null, docTypes = null }) {
    if (provider.enabled === false) throw err('integration_not_enabled', 503);
    if (!['login', 'link', 'documents'].includes(purpose)) throw err('invalid_purpose');
    if (purpose !== 'login' && !userId) throw err('unauthenticated', 401);
    if (purpose === 'link' && !(await consent.granted(userId, 'digilocker_authentication'))) throw err('consent_required', 403);
    if (purpose === 'documents') {
      if (!(await consent.granted(userId, 'digilocker_document_retrieval'))) throw err('consent_required', 403);
      if (!provider.supportsDocuments) throw err('integration_not_enabled', 503);
      if (!Array.isArray(docTypes) || !docTypes.length || docTypes.length > 10 || !docTypes.every(d => typeof d === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(d))) throw err('invalid_doc_types');
    }
    if (purpose === 'login' && userId) throw err('invalid_purpose');
    const state = crypto.randomBytes(32).toString('base64url'), nonce = crypto.randomBytes(16).toString('base64url'), { verifier, challenge } = pkce(), id = crypto.randomUUID();
    const t = (await db.query(`INSERT INTO digilocker_transactions(id,user_id,purpose,doc_types,state_hash,nonce_hash,code_verifier_enc,redirect_uri,expires_at) VALUES($1,$2,$3,$4::text[],$5,$6,$7,$8,$9) RETURNING *`,
      [id, userId, purpose, docTypes ? '{' + docTypes.join(',') + '}' : null, sha(state), sha(nonce), encrypt(verifier, dataKey, 1, id), provider.redirectUri, new Date(now().getTime() + ttlSeconds * 1000)])).rows[0];
    await ev('authentication_initiated', t, { outcome: 'pending', detail: { purpose } });
    return { transactionId: t.id, authorizeUrl: provider.buildAuthorizeUrl({ state, nonce, codeChallenge: challenge }) };
  }
  // Called for the provider redirect. Returns {status, userId?, transaction}; never throws for provider-side failures (they are recorded).
  async function callback({ state, code, error }) {
    if (typeof state !== 'string' || state.length < 20 || state.length > 128) { await audit.safeRecord({ category: 'digilocker', eventType: 'digilocker.callback_invalid', severity: 'warning', outcome: 'failure', errorCode: 'invalid_state_format' }); throw err('invalid_callback'); }
    // single-use claim: only a PENDING, unexpired, unconsumed transaction can proceed; a replay finds nothing to claim
    const claimed = (await db.query(`UPDATE digilocker_transactions SET consumed_at=now(), updated_at=now() WHERE state_hash=$1 AND consumed_at IS NULL AND status='PENDING' AND expires_at > $2 RETURNING *`, [sha(state), now()])).rows[0];
    if (!claimed) {
      const seen = (await db.query('SELECT * FROM digilocker_transactions WHERE state_hash=$1', [sha(state)])).rows[0];
      if (seen && seen.status === 'PENDING' && !seen.consumed_at) { await setStatus(seen.id, STATUS.EXPIRED, 'expired'); await ev('callback_failed', seen, { outcome: 'failure', errorCode: 'expired', severity: 'notice' }); }
      else await ev('callback_replay_or_unknown', seen ?? null, { outcome: 'denied', severity: 'warning', errorCode: seen ? 'replayed' : 'unknown_state' });
      throw err('invalid_callback');
    }
    if (error || !code) { const t = await setStatus(claimed.id, STATUS.CANCELLED, 'consent_declined'); await ev('consent_declined', t, { outcome: 'denied' }); if (claimed.user_id) await consent.record({ userId: claimed.user_id, purpose: claimed.purpose === 'documents' ? 'digilocker_document_retrieval' : 'digilocker_authentication', status: 'declined' }); return { status: STATUS.CANCELLED, transaction: PUBLIC(t) }; }
    if (typeof code !== 'string' || code.length > 2048) throw err('invalid_callback');
    const fail = async (status, c, e) => { const t = await setStatus(claimed.id, status, c); await ev('callback_failed', t, { outcome: 'failure', errorCode: c, severity: e ? 'warning' : 'notice' }); return { status, transaction: PUBLIC(t) }; };
    let tok;
    try {
      const verifier = decrypt(claimed.code_verifier_enc, dataKey, claimed.id).toString();
      tok = await provider.exchangeCode({ code, codeVerifier: verifier });
    } catch (e) { return fail(STATUS.FAILED, e instanceof ProviderError ? (e.code === 'code_rejected' ? 'code_invalid_or_expired' : e.retryable ? 'provider_unavailable' : e.code) : 'exchange_failed', true); }
    const discard = async () => { try { const r = await provider.revoke({ token: tok.accessToken }); await ev('token_revoked', claimed, { outcome: r.revoked ? 'success' : 'failure', errorCode: r.reason ?? undefined }); } catch { /* best effort, token is dropped from memory either way */ } };
    let subj;
    try { subj = await provider.fetchSubject({ accessToken: tok.accessToken }); }
    catch (e) { await discard(); return fail(STATUS.FAILED, e instanceof ProviderError ? e.code : 'userinfo_failed', true); }
    if (subj.nonce != null && sha(subj.nonce) !== claimed.nonce_hash) { await discard(); await audit.safeRecord({ category: 'security', eventType: 'digilocker.nonce_mismatch', severity: 'error', outcome: 'failure', targetType: 'digilocker_transaction', targetId: claimed.id }); return fail(STATUS.FAILED, 'nonce_mismatch', true); }
    const sh = subjectHash(subj.subject), link = (await db.query('SELECT * FROM digilocker_links WHERE subject_hash=$1', [sh])).rows[0];
    try {
      if (claimed.purpose === 'login') {
        if (!link || link.revoked_at) { await discard(); const t = await setStatus(claimed.id, STATUS.FAILED, 'not_linked', subj.providerRef); await ev('login_failed', t, { outcome: 'failure', errorCode: 'not_linked', severity: 'notice' }); return { status: STATUS.FAILED, reason: 'not_linked', transaction: PUBLIC(t) }; }
        const u = (await db.query('SELECT id, role, locked_until FROM users WHERE id=$1', [link.user_id])).rows[0];
        if (!u || u.role !== 'customer' || (u.locked_until && new Date(u.locked_until) > now())) { await discard(); const t = await setStatus(claimed.id, STATUS.FAILED, 'role_or_lock_not_permitted', subj.providerRef); await ev('login_failed', t, { outcome: 'denied', errorCode: 'role_or_lock_not_permitted', severity: 'warning', userId: link.user_id }); return { status: STATUS.FAILED, reason: 'not_permitted', transaction: PUBLIC(t) }; }
        await discard(); const t = await setStatus(claimed.id, STATUS.VERIFIED, null, subj.providerRef); await ev('login_succeeded', t, { providerRef: subj.providerRef, userId: u.id }); return { status: STATUS.VERIFIED, userId: u.id, transaction: PUBLIC(t) };
      }
      if (claimed.purpose === 'link') {
        if (link && !link.revoked_at && link.user_id !== claimed.user_id) { await discard(); const t = await setStatus(claimed.id, STATUS.FAILED, 'subject_already_linked', subj.providerRef); await ev('account_link_conflict', t, { outcome: 'denied', severity: 'warning', errorCode: 'subject_already_linked' }); return { status: STATUS.FAILED, reason: 'conflict', transaction: PUBLIC(t) }; }
        const mine = (await db.query('SELECT * FROM digilocker_links WHERE user_id=$1 AND revoked_at IS NULL', [claimed.user_id])).rows[0];
        if (mine && mine.subject_hash !== sh) { await discard(); const t = await setStatus(claimed.id, STATUS.FAILED, 'user_already_linked_to_other', subj.providerRef); await ev('account_link_conflict', t, { outcome: 'denied', severity: 'warning', errorCode: 'user_already_linked_to_other' }); return { status: STATUS.FAILED, reason: 'conflict', transaction: PUBLIC(t) }; }
        if (!mine) { if (link?.revoked_at) await db.query('UPDATE digilocker_links SET user_id=$2, revoked_at=NULL, linked_at=now() WHERE id=$1', [link.id, claimed.user_id]); else await db.query('INSERT INTO digilocker_links(user_id,subject_hash) VALUES($1,$2)', [claimed.user_id, sh]); }
        await discard(); const t = await setStatus(claimed.id, STATUS.VERIFIED, null, subj.providerRef); await ev('account_linked', t, { providerRef: subj.providerRef }); return { status: STATUS.VERIFIED, userId: claimed.user_id, transaction: PUBLIC(t) };
      }
      // documents: the DigiLocker identity must be the one linked to this account (stops someone fetching a different person's documents into this account)
      if (!link || link.revoked_at || link.user_id !== claimed.user_id) { await discard(); const t = await setStatus(claimed.id, STATUS.FAILED, 'identity_not_linked_to_account', subj.providerRef); await ev('document_request_failed', t, { outcome: 'denied', severity: 'warning', errorCode: 'identity_not_linked_to_account' }); return { status: STATUS.FAILED, reason: 'not_linked', transaction: PUBLIC(t) }; }
      await ev('document_request_initiated', claimed, { outcome: 'pending', detail: { doc_types: claimed.doc_types } });
      const out = await fetchDocuments(claimed, tok.accessToken); await discard();
      const t = await setStatus(claimed.id, out.overall, out.overall === STATUS.VERIFIED ? null : out.overall === STATUS.REQUIRES_MANUAL_REVIEW ? 'documents_need_review' : 'no_valid_documents', subj.providerRef);
      return { status: out.overall, documents: out.docs, transaction: PUBLIC(t) };
    } catch (e) { logger?.error('digilocker_callback_error', { error: e.message }); await discard(); return fail(STATUS.FAILED, 'internal_error', true); }
  }
  async function fetchDocuments(t, accessToken) {
    const wanted = new Set(t.doc_types || []), docs = []; let issued;
    try { issued = await provider.listDocuments({ accessToken }); } catch (e) { await ev('document_retrieval_failed', t, { outcome: 'failure', errorCode: e.code ?? 'list_failed' }); return { overall: STATUS.FAILED, docs }; }
    for (const d of issued.filter(x => wanted.has(x.docType))) {
      const ref = sha(d.uri).slice(0, 16); let status, failure = null, h = null;
      try {
        const f = await provider.fetchDocument({ accessToken, uri: d.uri }); h = sha256hex(f.bytes); if (!f.bytes.length) throw new ProviderError('empty_document');
        const trusted = trustedIssuers[d.docType];
        if (!trusted?.length) { status = STATUS.REQUIRES_MANUAL_REVIEW; failure = 'issuer_policy_not_configured'; }
        else if (!d.issuerId || !trusted.includes(d.issuerId)) { status = STATUS.REQUIRES_MANUAL_REVIEW; failure = 'issuer_not_trusted'; }
        else status = STATUS.VERIFIED;
        await ev('document_retrieved', t, { providerRef: ref, detail: { doc_type: d.docType, bytes: f.bytes.length } });
      } catch (e) { status = STATUS.FAILED; failure = e.code ?? 'fetch_failed'; await ev('document_retrieval_failed', t, { outcome: 'failure', errorCode: failure, providerRef: ref }); }
      const row = (await db.query(`INSERT INTO digital_documents(user_id,doc_type,issuer_id,issuer_name,doc_sha256,status,provider_ref,failure_code,retrieved_at,retention_until,correlation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now(),$9,$10) RETURNING id,doc_type,issuer_id,status,failure_code`,
        [t.user_id, d.docType.slice(0, 40), d.issuerId, d.issuerName, h, status, ref, failure, new Date(now().getTime() + 180 * 86400_000), null])).rows[0];
      await ev('document_validated', t, { outcome: status === STATUS.VERIFIED ? 'success' : 'pending', providerRef: ref, detail: { doc_type: d.docType, status, failure_code: failure } });
      docs.push({ id: row.id, docType: row.doc_type, issuerId: row.issuer_id, status: row.status, failureCode: row.failure_code });
    }
    const overall = !docs.length ? STATUS.FAILED : docs.every(x => x.status === STATUS.VERIFIED) ? STATUS.VERIFIED : docs.some(x => x.status === STATUS.VERIFIED || x.status === STATUS.REQUIRES_MANUAL_REVIEW) ? STATUS.REQUIRES_MANUAL_REVIEW : STATUS.FAILED;
    return { overall, docs };
  }
  // Withdrawal: record it, then end the link (and drop any retained token). Further document or login requests are refused until consent is granted again.
  async function withdraw({ userId, purpose }) {
    const rec = await consent.record({ userId, purpose, status: 'withdrawn' });
    if (purpose === 'digilocker_authentication') {
      const r = await db.query('UPDATE digilocker_links SET revoked_at=now(), token_enc=NULL, token_expires_at=NULL WHERE user_id=$1 AND revoked_at IS NULL RETURNING id', [userId]);
      await audit.safeRecord({ category: 'digilocker', eventType: 'digilocker.link_revoked', actorId: userId, targetType: 'user', targetId: userId, detail: { links: r.rowCount } });
    }
    await audit.safeRecord({ category: 'digilocker', eventType: 'digilocker.consent_withdrawn', actorId: userId, targetType: 'consent', targetId: rec.id, action: purpose });
    return rec;
  }
  const getOwn = async (userId, id) => { const t = (await db.query('SELECT * FROM digilocker_transactions WHERE id=$1 AND user_id=$2', [id, userId])).rows[0]; return t ? PUBLIC(t) : null; };
  const documents = async userId => (await db.query('SELECT id, doc_type, issuer_id, status, failure_code, retrieved_at FROM digital_documents WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [userId])).rows;
  const linked = async userId => !!(await db.query('SELECT 1 FROM digilocker_links WHERE user_id=$1 AND revoked_at IS NULL', [userId])).rowCount;
  async function expireStale() { const r = await db.query(`UPDATE digilocker_transactions SET status='EXPIRED', error_code='expired', updated_at=now() WHERE status='PENDING' AND consumed_at IS NULL AND expires_at <= $1 RETURNING id`, [now()]); return r.rowCount; }
  return { start, callback, withdraw, getOwn, documents, linked, expireStale };
}
