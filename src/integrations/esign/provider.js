import crypto from 'node:crypto';
import { ProviderError, NOT_CONFIGURED } from '../status.js';
// Adapter for an authorised eSign Service Provider (ESP) / ASP gateway. Sri Ranga does NOT implement signing or hold signing keys: the ESP signs, we only
// initiate, receive the callback, fetch the signed PDF and verify it. Endpoints, request body and callback format come from the ESP's approved specification (configuration).
const get = (o, p) => (p ? String(p).split('.').reduce((a, k) => (a == null ? undefined : a[k]), o) : undefined);
export const esignConfigured = c => !!(c && c.baseUrl && c.initiatePath && c.fetchSignedPathTemplate && c.apiKey && c.callbackSecret && c.callbackUrl && c.initiateBodyTemplate && c.map?.providerRef && c.map?.redirectUrl && c.callbackMap?.eventId && c.callbackMap?.providerRef && c.callbackMap?.outcome);
const fill = (node, vars) => typeof node === 'string' ? node.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : Array.isArray(node) ? node.map(x => fill(x, vars)) : node && typeof node === 'object' ? Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fill(v, vars)])) : node;
export function httpEsignProvider({ http, cfg, now = () => Date.now() }) {
  const hdr = () => ({ Accept: 'application/json', [cfg.authHeader || 'Authorization']: cfg.apiKey });
  return {
    name: cfg?.providerName || 'esign-esp', enabled: esignConfigured(cfg),
    async initiate({ requestId, agreementId, documentSha256, documentBase64 = '', nonce, signerName = '' }) {
      if (!esignConfigured(cfg)) throw NOT_CONFIGURED();
      const body = JSON.stringify(fill(JSON.parse(cfg.initiateBodyTemplate), { requestId, agreementId, documentSha256, documentBase64, nonce, callbackUrl: cfg.callbackUrl, signerName }));
      const r = await http.request({ method: 'POST', url: cfg.baseUrl.replace(/\/$/, '') + cfg.initiatePath, headers: { ...hdr(), 'Content-Type': 'application/json' }, body, idempotent: false });
      if (r.status === 401 || r.status === 403) throw new ProviderError('provider_auth_failed', { httpStatus: r.status }); if (r.status < 200 || r.status > 299) throw new ProviderError('provider_unexpected_status', { httpStatus: r.status });
      let j; try { j = JSON.parse(r.text); } catch { throw new ProviderError('malformed_response'); }
      const providerRef = get(j, cfg.map.providerRef), redirectUrl = get(j, cfg.map.redirectUrl);
      if (typeof providerRef !== 'string' || !providerRef || typeof redirectUrl !== 'string') throw new ProviderError('malformed_response');
      let u; try { u = new URL(redirectUrl); } catch { throw new ProviderError('malformed_response'); }
      if (u.protocol !== 'https:' || !(cfg.redirectHosts || []).includes(u.hostname)) throw new ProviderError('redirect_host_not_allowed');  // never send a user to a host we did not allowlist
      return { providerRef: providerRef.slice(0, 120), redirectUrl: u.toString(), durationMs: r.durationMs };
    },
    // Authenticates the ESP callback: HMAC-SHA256 of the RAW body with the shared secret, constant-time compare, optional timestamp window. Provider origin alone is never trusted.
    verifyCallback({ headers, rawBody }) {
      if (!esignConfigured(cfg)) return { valid: false, reason: 'not_configured' };
      const sigHeader = String(headers[(cfg.callbackSignatureHeader || 'x-signature').toLowerCase()] || ''); if (!sigHeader) return { valid: false, reason: 'missing_signature' };
      const expected = crypto.createHmac('sha256', cfg.callbackSecret).update(rawBody).digest(cfg.callbackSignatureEncoding === 'base64' ? 'base64' : 'hex');
      const a = Buffer.from(sigHeader), b = Buffer.from(expected); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false, reason: 'bad_signature' };
      if (cfg.callbackTimestampHeader) { const ts = Number(headers[cfg.callbackTimestampHeader.toLowerCase()]); if (!Number.isFinite(ts) || Math.abs(now() / 1000 - ts) > (cfg.callbackToleranceSeconds || 300)) return { valid: false, reason: 'stale_or_missing_timestamp' }; }
      let j; try { j = JSON.parse(rawBody.toString('utf8')); } catch { return { valid: false, reason: 'malformed_body' }; }
      const m = cfg.callbackMap, raw = String(get(j, m.outcome) ?? ''), ov = m.outcomeValues || {};
      const outcome = Object.keys(ov).find(k => String(ov[k]) === raw) || 'unknown';
      const eventId = get(j, m.eventId), providerRef = get(j, m.providerRef); if (typeof eventId !== 'string' || typeof providerRef !== 'string') return { valid: false, reason: 'malformed_body' };
      return { valid: true, eventId: eventId.slice(0, 120), providerRef: providerRef.slice(0, 120), outcome };
    },
    async fetchSigned({ providerRef }) {
      if (!esignConfigured(cfg)) throw NOT_CONFIGURED();
      const r = await http.request({ method: 'GET', url: cfg.baseUrl.replace(/\/$/, '') + cfg.fetchSignedPathTemplate.replace('{providerRef}', encodeURIComponent(providerRef)), headers: { ...hdr(), Accept: 'application/pdf' }, binary: true });
      if (r.status !== 200) throw new ProviderError('signed_document_unavailable', { httpStatus: r.status }); return { bytes: r.bytes, durationMs: r.durationMs };
    },
  };
}
export function mockEsignProvider({ secret = 'mock-secret' } = {}) { // test-only, same contract
  const store = new Map(); let n = 0;
  const p = { name: 'mock-esign', enabled: true, secret, store, initiated: [], failInitiate: null, failFetch: null,
    async initiate(a) { if (p.failInitiate) throw p.failInitiate; const ref = 'esp-' + (++n); p.initiated.push({ ...a, ref }); return { providerRef: ref, redirectUrl: 'https://esp.example.test/sign/' + ref, durationMs: 1 }; },
    sign(ref, bytes) { store.set(ref, bytes); },
    body: (eventId, providerRef, outcome) => Buffer.from(JSON.stringify({ event: eventId, ref: providerRef, status: outcome })),
    headersFor: raw => ({ 'x-signature': crypto.createHmac('sha256', secret).update(raw).digest('hex') }),
    verifyCallback({ headers, rawBody }) {
      const exp = crypto.createHmac('sha256', secret).update(rawBody).digest('hex'), got = String(headers['x-signature'] || ''); if (got.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(exp))) return { valid: false, reason: 'bad_signature' };
      const j = JSON.parse(rawBody.toString()); return { valid: true, eventId: j.event, providerRef: j.ref, outcome: j.status }; },
    async fetchSigned({ providerRef }) { if (p.failFetch) throw p.failFetch; const b = store.get(providerRef); if (!b) throw new ProviderError('signed_document_unavailable', { httpStatus: 404 }); return { bytes: b, durationMs: 1 }; } };
  return p;
}
export function selectEsignProvider({ env, cfg, http, mock }) {
  if (cfg?.provider === 'mock') { if (env === 'production') throw new Error('mock eSign provider is not allowed in production'); return mock || mockEsignProvider(); }
  return httpEsignProvider({ http, cfg });
}
