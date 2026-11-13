import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
// Per-request context so every log line and audit event carries the same request and correlation ids.
export const als = new AsyncLocalStorage();
export const getContext = () => als.getStore() || {};
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;
export const newId = () => crypto.randomUUID();
export const sessionRef = sid => (sid ? crypto.createHash('sha256').update(String(sid)).digest('hex').slice(0, 12) : null);
// Express middleware. Inbound X-Correlation-Id is honoured only if it is a harmless token (no log injection); X-Request-Id is always server generated.
export function requestContext({ trustProxyHeaders = false } = {}) {
  return (req, res, next) => {
    const inbound = req.get?.('x-correlation-id');
    const ctx = { requestId: newId(), correlationId: inbound && SAFE_ID.test(inbound) ? inbound : newId(), method: req.method, path: (req.originalUrl || req.url || '').split('?')[0].slice(0, 200),
      ip: trustProxyHeaders ? req.ip : req.socket?.remoteAddress, userAgent: String(req.get?.('user-agent') || '').slice(0, 200) };
    res.setHeader('X-Request-Id', ctx.requestId);
    req.ctx = ctx;
    als.run(ctx, next);
  };
}
// Called after authentication so later events know the actor.
export function setActor(req, user, sid) {
  if (!req.ctx) return;
  req.ctx.actorId = user?.id ?? null; req.ctx.actorRole = user?.role ?? null; req.ctx.sessionRef = sessionRef(sid);
}
