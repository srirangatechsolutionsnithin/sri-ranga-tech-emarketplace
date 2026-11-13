import { ProviderError, NOT_CONFIGURED } from '../status.js';
// Configurable REST adapter for a GSTIN lookup API. It deliberately contains NO provider-specific URL, header or field names:
// those come from the approved API specification via configuration (see docs/integrations/GST_VERIFICATION.md). Without configuration it refuses to run.
const get = (o, p) => String(p).split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
export function gstConfigured(cfg) { return !!(cfg && cfg.baseUrl && cfg.pathTemplate && cfg.apiKey && cfg.map?.gstin && cfg.map?.legalName && cfg.map?.registrationStatus); }
export function httpGstProvider({ http, cfg }) {
  return {
    name: cfg?.providerName || 'gst-api', apiVersion: cfg?.apiVersion || null, enabled: gstConfigured(cfg),
    async lookup({ gstin, correlationId }) {
      if (!gstConfigured(cfg)) throw NOT_CONFIGURED();
      const url = cfg.baseUrl.replace(/\/$/, '') + cfg.pathTemplate.replace('{gstin}', encodeURIComponent(gstin));
      const headers = { Accept: 'application/json', [cfg.authHeader || 'Authorization']: cfg.apiKey, ...(correlationId ? { 'X-Correlation-Id': correlationId } : {}) };
      const res = await http.request({ method: 'GET', url, headers });
      if (res.status === 401 || res.status === 403) throw new ProviderError('provider_auth_failed', { httpStatus: res.status });
      if (res.status === 404) return { found: false, httpStatus: 404, durationMs: res.durationMs, attempts: res.attempts };
      if (res.status !== 200) throw new ProviderError('provider_unexpected_status', { httpStatus: res.status });
      let j; try { j = JSON.parse(res.text); } catch { throw new ProviderError('malformed_response', { httpStatus: res.status }); }
      if (j === null || typeof j !== 'object') throw new ProviderError('malformed_response', { httpStatus: res.status });
      const m = cfg.map, data = {};
      for (const k of ['gstin', 'legalName', 'tradeName', 'registrationStatus', 'constitution', 'registrationDate', 'principalPlace', 'stateCode', 'jurisdiction']) { const v = m[k] ? get(j, m[k]) : undefined; data[k] = v == null || typeof v === 'object' ? null : String(v).slice(0, 300); }
      return { found: true, data, providerRef: m.providerRef ? String(get(j, m.providerRef) ?? '').slice(0, 120) || null : null, httpStatus: res.status, durationMs: res.durationMs, attempts: res.attempts };
    },
  };
}
// Test-only provider with the same contract; it can never be selected in production (enforced in the factory below).
export function mockGstProvider(table = {}) {
  return { name: 'mock-gst', apiVersion: 'mock', async lookup({ gstin }) { const r = table[gstin]; if (r instanceof Error) throw r; if (!r) return { found: false, httpStatus: 404, durationMs: 1, attempts: 1 };
    return { found: true, data: { gstin, tradeName: null, constitution: null, registrationDate: null, principalPlace: null, stateCode: gstin.slice(0, 2), jurisdiction: null, ...r }, providerRef: 'mock-' + gstin.slice(2, 8), httpStatus: 200, durationMs: 1, attempts: 1 }; } };
}
export function selectGstProvider({ env, cfg, http, mock }) {
  if (cfg?.provider === 'mock') { if (env === 'production') throw new Error('mock GST provider is not allowed in production'); return mock || mockGstProvider(); }
  return httpGstProvider({ http, cfg });
}
