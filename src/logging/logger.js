import { getContext } from './context.js';
import { redact } from './redact.js';
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
// Structured JSON logger: one line per event on stdout, timestamps in UTC, always redacted. Shipping/retention of stdout is the platform's job (see SECURITY_LOGGING_POLICY).
export function createLogger({ component = 'api', environment = process.env.NODE_ENV || 'development', level = process.env.LOG_LEVEL || 'info', write = l => process.stdout.write(l + '\n') } = {}) {
  const min = LEVELS[level] ?? 20;
  const emit = (lvl, msg, fields) => {
    if (LEVELS[lvl] < min) return;
    const c = getContext();
    write(JSON.stringify({ ts: new Date().toISOString(), level: lvl, msg: String(msg).slice(0, 500), component, env: environment, request_id: c.requestId, correlation_id: c.correlationId, actor_id: c.actorId, ...redact(fields || {}) }));
  };
  return { debug: (m, f) => emit('debug', m, f), info: (m, f) => emit('info', m, f), warn: (m, f) => emit('warn', m, f), error: (m, f) => emit('error', m, f) };
}
