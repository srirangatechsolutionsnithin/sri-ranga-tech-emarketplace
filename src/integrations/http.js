import { ProviderError } from './status.js';
// The single outbound HTTP path for government / provider calls: https only, host allowlist (SSRF), no redirects, timeout, response-size cap,
// bounded retries with exponential backoff and full jitter (idempotent calls only) and a per-client circuit breaker.
export function createHttpClient({ name, allowedHosts = [], timeoutMs = 10_000, retries = 2, baseDelayMs = 300, maxDelayMs = 4000, maxBytes = 1024 * 1024, breaker = { threshold: 5, cooldownMs: 30_000 },
  fetchImpl = globalThis.fetch, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), random = Math.random, allowInsecureLocalhost = false } = {}) {
  let failures = 0, openedAt = 0, probing = false;
  const hostOk = u => { const h = u.hostname.toLowerCase(); return allowedHosts.some(a => a.toLowerCase() === h); };
  const state = () => (failures >= breaker.threshold ? (now() - openedAt >= breaker.cooldownMs ? 'half-open' : 'open') : 'closed');
  async function once(url, opts) {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs), t0 = now();
    try {
      const res = await fetchImpl(url, { ...opts, redirect: 'manual', signal: ac.signal });
      if (res.status >= 300 && res.status < 400) throw new ProviderError('unexpected_redirect', { httpStatus: res.status });
      const len = Number(res.headers?.get?.('content-length')); if (len > maxBytes) throw new ProviderError('response_too_large', { httpStatus: res.status });
      if (opts.binary) { const bytes = Buffer.from(await res.arrayBuffer()); if (bytes.length > maxBytes) throw new ProviderError('response_too_large', { httpStatus: res.status }); return { status: res.status, headers: res.headers, bytes, text: '', durationMs: now() - t0 }; }
      const text = await res.text(); if (text.length > maxBytes) throw new ProviderError('response_too_large', { httpStatus: res.status });
      return { status: res.status, headers: res.headers, text, durationMs: now() - t0 };
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError(e?.name === 'AbortError' ? 'timeout' : 'network_error', { retryable: true });
    } finally { clearTimeout(timer); }
  }
  async function request({ method = 'GET', url, headers = {}, body, idempotent = method === 'GET', binary = false }) {
    let u; try { u = new URL(url); } catch { throw new ProviderError('invalid_url'); }
    const local = allowInsecureLocalhost && ['localhost', '127.0.0.1'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new ProviderError('insecure_url');
    if (u.username || u.password) throw new ProviderError('credentials_in_url');
    if (!hostOk(u)) throw new ProviderError('host_not_allowed');
    const s = state(); if (s === 'open' || (s === 'half-open' && probing)) throw new ProviderError('circuit_open', { retryable: true });
    if (s === 'half-open') probing = true;
    let attempts = 0, lastErr;
    try {
      for (;;) {
        attempts++;
        try {
          const r = await once(u.toString(), { method, headers, body, binary });
          if (r.status >= 500 || r.status === 429) throw Object.assign(new ProviderError(r.status === 429 ? 'rate_limited_by_provider' : 'provider_5xx', { retryable: true, httpStatus: r.status }), { res: r });
          failures = 0; return { ...r, attempts };
        } catch (e) {
          lastErr = e; const retry = e.retryable && idempotent && attempts <= retries;
          if (!retry) break;
          await sleep(Math.floor(random() * Math.min(maxDelayMs, baseDelayMs * 2 ** (attempts - 1))));
        }
      }
      if (lastErr.retryable) { failures++; if (failures >= breaker.threshold) openedAt = now(); }
      lastErr.attempts = attempts; throw lastErr;
    } finally { probing = false; }
  }
  return { request, name, circuit: state };
}
