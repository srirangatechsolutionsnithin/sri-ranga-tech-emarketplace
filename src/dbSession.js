// Optional per-connection limits (OWASP A10: quotas and timeouts so one stuck query or transaction cannot hold the pool).
// Off unless set, because a pooled managed endpoint may not accept session settings; recommended for the local database: 60000.
export function sessionStatements(env = {}) {
  const num = k => { const n = Number(env[k]); return Number.isInteger(n) && n > 0 && n <= 3600000 ? n : 0; };
  const out = [], st = num('DB_STATEMENT_TIMEOUT_MS'), idle = num('DB_IDLE_IN_TRANSACTION_TIMEOUT_MS');
  if (st) out.push(`SET statement_timeout = ${st}`);
  if (idle) out.push(`SET idle_in_transaction_session_timeout = ${idle}`);
  return out; // values are validated integers, never user input
}
