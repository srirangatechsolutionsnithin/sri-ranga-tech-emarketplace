// Threshold alerts for security events (OWASP A09). In-memory sliding window per event kind; when the count in the
// window reaches the limit, one alert is sent and further alerts of that kind are held back for a cooldown, so an
// attack cannot flood the operator's mailbox. State is per process and resets on restart (fail-safe: at worst a repeat alert).
export const RULES = {
  webhook_bad_signature: { limit: 3, windowMs: 10 * 60_000, subject: 'Security alert: repeated payment webhook signature failures' },
  access_denied: { limit: 20, windowMs: 10 * 60_000, subject: 'Security alert: many denied access attempts' },
  refund_issued: { limit: 3, windowMs: 60 * 60_000, subject: 'Security alert: unusual number of refunds' },
};
export function createAlerter({ send, now = () => Date.now(), rules = RULES, cooldownMs = 60 * 60_000 } = {}) {
  const hits = new Map(), last = new Map();
  return async function record(kind, detail = '') {
    const r = rules[kind]; if (!r) return false;
    const t = now(), a = (hits.get(kind) || []).filter(x => t - x < r.windowMs); a.push(t); hits.set(kind, a);
    if (a.length < r.limit || t - (last.get(kind) ?? -Infinity) < cooldownMs) return false;
    last.set(kind, t);
    try { await send(r.subject, `${a.length} "${kind}" events in the last ${Math.round(r.windowMs / 60000)} minutes. ${String(detail).slice(0, 200)} Check the audit log and application logs.`); } catch { /* alerting must never break the request */ }
    return true;
  };
}
