// Retention helpers for stored gateway payloads (F-14). The payload column is only read for idempotency (the key is provider + event_id),
// so redacting old payloads to {event, redacted:true} keeps duplicate protection while dropping customer details.
export function parseDays(argv) {
  const i = argv.indexOf('--days'); if (i < 0) return null;
  const n = Number(argv[i + 1]); return Number.isInteger(n) && n >= 30 && n <= 3650 ? n : null; // at least 30 days: refunds and disputes need the evidence
}
export const REDACT_SQL = `UPDATE payment_events SET payload = jsonb_build_object('event', payload->>'event', 'redacted', true)
  WHERE received_at < now() - ($1::int * interval '1 day') AND NOT (payload ? 'redacted')`;
export const COUNT_SQL = `SELECT count(*)::int AS n FROM payment_events WHERE received_at < now() - ($1::int * interval '1 day') AND NOT (payload ? 'redacted')`;
