import crypto from 'node:crypto';
import { ProviderError, NOT_CONFIGURED } from '../status.js';
// OAuth 2.0 authorization-code + PKCE client for DigiLocker / MeriPehchaan, configured entirely from the approved specification.
// Standard OAuth parameter names (RFC 6749, RFC 7636) are used. Anything provider-specific (endpoints, scopes, subject field, document APIs) is configuration, never code.
// If the approved specification differs from the standard flow, replace this adapter; the service depends only on the contract below.
const get = (o, p) => (p ? String(p).split('.').reduce((a, k) => (a == null ? undefined : a[k]), o) : undefined);
export const dlConfigured = c => !!(c && c.authorizeUrl && c.tokenUrl && c.userinfoUrl && c.clientId && c.clientSecret && c.redirectUri && c.map?.subject);
export function httpDigilockerProvider({ http, cfg }) {
  const json = text => { try { const j = JSON.parse(text); if (j && typeof j === 'object') return j; } catch { /* fallthrough */ } throw new ProviderError('malformed_response'); };
  const bearer = t => ({ Authorization: 'Bearer ' + t, Accept: 'application/json' });
  return {
    name: cfg?.providerName || 'digilocker', enabled: dlConfigured(cfg), redirectUri: cfg?.redirectUri,
    buildAuthorizeUrl({ state, nonce, codeChallenge }) {
      if (!dlConfigured(cfg)) throw NOT_CONFIGURED();
      const u = new URL(cfg.authorizeUrl); const q = u.searchParams;
      q.set('response_type', 'code'); q.set('client_id', cfg.clientId); q.set('redirect_uri', cfg.redirectUri); q.set('state', state); q.set('code_challenge', codeChallenge); q.set('code_challenge_method', 'S256');
      if (cfg.scope) q.set('scope', cfg.scope); if (cfg.sendNonce) q.set('nonce', nonce); return u.toString();
    },
    async exchangeCode({ code, codeVerifier }) {
      if (!dlConfigured(cfg)) throw NOT_CONFIGURED();
      const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, client_id: cfg.clientId, client_secret: cfg.clientSecret, code_verifier: codeVerifier }).toString();
      const r = await http.request({ method: 'POST', url: cfg.tokenUrl, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, idempotent: false });
      if (r.status === 400 || r.status === 401) throw new ProviderError('code_rejected', { httpStatus: r.status }); if (r.status !== 200) throw new ProviderError('provider_unexpected_status', { httpStatus: r.status });
      const j = json(r.text); if (typeof j.access_token !== 'string' || !j.access_token) throw new ProviderError('malformed_response');
      return { accessToken: j.access_token, expiresIn: Number(j.expires_in) || null, refreshToken: typeof j.refresh_token === 'string' ? j.refresh_token : null, durationMs: r.durationMs, attempts: r.attempts };
    },
    async fetchSubject({ accessToken }) {
      const r = await http.request({ method: 'GET', url: cfg.userinfoUrl, headers: bearer(accessToken) });
      if (r.status === 401 || r.status === 403) throw new ProviderError('token_rejected', { httpStatus: r.status }); if (r.status !== 200) throw new ProviderError('provider_unexpected_status', { httpStatus: r.status });
      const j = json(r.text), subject = get(j, cfg.map.subject);
      if (typeof subject !== 'string' && typeof subject !== 'number') throw new ProviderError('malformed_response');
      const nonce = get(j, cfg.map.nonce); return { subject: String(subject).slice(0, 200), nonce: nonce == null ? null : String(nonce), providerRef: get(j, cfg.map.providerRef) == null ? null : String(get(j, cfg.map.providerRef)).slice(0, 120), durationMs: r.durationMs };
    },
    // Document APIs are approval-specific; they are only available when the operator configured them.
    get supportsDocuments() { return !!(cfg?.documents?.listUrl && cfg?.documents?.map?.docType && cfg?.documents?.map?.uri); },
    async listDocuments({ accessToken }) {
      if (!this.supportsDocuments) throw NOT_CONFIGURED();
      const r = await http.request({ method: 'GET', url: cfg.documents.listUrl, headers: bearer(accessToken) }); if (r.status !== 200) throw new ProviderError('provider_unexpected_status', { httpStatus: r.status });
      const j = json(r.text), arr = get(j, cfg.documents.itemsPath || 'items'); if (!Array.isArray(arr)) throw new ProviderError('malformed_response');
      const m = cfg.documents.map; return arr.slice(0, 100).map(x => ({ docType: String(get(x, m.docType) ?? ''), uri: String(get(x, m.uri) ?? ''), issuerId: get(x, m.issuerId) == null ? null : String(get(x, m.issuerId)), issuerName: get(x, m.issuerName) == null ? null : String(get(x, m.issuerName)).slice(0, 200) })).filter(d => d.docType && d.uri);
    },
    async fetchDocument({ accessToken, uri }) {
      if (!this.supportsDocuments) throw NOT_CONFIGURED();
      const u = new URL(uri, cfg.documents.listUrl); // relative URIs resolve against the configured API; absolute ones are still subject to the host allowlist
      const r = await http.request({ method: 'GET', url: u.toString(), headers: bearer(accessToken), binary: true }); if (r.status !== 200) throw new ProviderError('document_unavailable', { httpStatus: r.status });
      return { bytes: r.bytes, durationMs: r.durationMs };
    },
    async revoke({ token }) { if (!cfg?.revokeUrl) return { revoked: false, reason: 'not_supported' }; try { const r = await http.request({ method: 'POST', url: cfg.revokeUrl, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token, client_id: cfg.clientId, client_secret: cfg.clientSecret }).toString(), idempotent: false }); return { revoked: r.status >= 200 && r.status < 300, reason: null }; } catch { return { revoked: false, reason: 'revoke_failed' }; } },
  };
}
export function mockDigilockerProvider({ subjects = {}, docs = {}, failExchange = null } = {}) { // test-only; same contract
  const issued = new Map(); let n = 0, lastV = null;
  return { name: 'mock-digilocker', enabled: true, redirectUri: 'https://app.example.test/api/v1/digilocker/callback', supportsDocuments: true, revoked: [],
    buildAuthorizeUrl({ state, nonce, codeChallenge }) { return `https://mock.example.test/authorize?state=${state}&code_challenge=${codeChallenge}&nonce=${nonce}`; },
    async exchangeCode({ code, codeVerifier }) { if (failExchange) throw failExchange; const s = subjects[code]; if (!s) throw new ProviderError('code_rejected', { httpStatus: 400 }); lastV = codeVerifier; const tok = 'tok-' + (++n); issued.set(tok, { s, codeVerifier }); return { accessToken: tok, expiresIn: 600, refreshToken: null, durationMs: 1, attempts: 1 }; },
    async fetchSubject({ accessToken }) { const i = issued.get(accessToken); if (!i) throw new ProviderError('token_rejected'); return { subject: i.s.subject, nonce: i.s.nonce ?? null, providerRef: 'mock-ref-' + n, durationMs: 1 }; },
    async listDocuments({ accessToken }) { const i = issued.get(accessToken); if (!i) throw new ProviderError('token_rejected'); return docs.list ?? []; },
    async fetchDocument({ uri }) { const d = docs.files?.[uri]; if (d instanceof Error) throw d; if (!d) throw new ProviderError('document_unavailable'); return { bytes: Buffer.from(d), durationMs: 1 }; },
    async revoke({ token }) { this.revoked.push(token); issued.delete(token); return { revoked: true, reason: null }; },
    lastVerifier: () => lastV };
}
export function selectDigilockerProvider({ env, cfg, http, mock }) {
  if (cfg?.provider === 'mock') { if (env === 'production') throw new Error('mock DigiLocker provider is not allowed in production'); return mock || mockDigilockerProvider(); }
  return httpDigilockerProvider({ http, cfg });
}
export const pkce = () => { const verifier = crypto.randomBytes(48).toString('base64url'); return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }; };
