# Integration architecture

All additions are additive. No existing table, route, page or permission was removed or changed in meaning.

## Layout
| Area | Files |
|---|---|
| Composition root | `src/integrations/index.js` builds every service from `src/integrations/config.js`; `src/app.js` calls it once |
| Providers (config-driven adapters) | `src/integrations/{gst,digilocker,esign}/provider.js` |
| Business logic | `src/integrations/{gst,digilocker,esign}/service.js` |
| Outbound HTTP | `src/integrations/http.js`: https only, host allowlist, no redirects, timeout, size cap, retry with jitter (idempotent calls only), circuit breaker |
| Audit and logging | `src/logging/*` (structured logger, redaction, request context, hash-chained audit, export, 4-hour request workflow) |
| Consent | `src/compliance/*` |
| HTTP surface | `src/routes/integrations.js` (mounted before the 404 handler; the eSign callback is mounted before `express.json`) |
| Schema | migrations 007 to 010, each with a reverse script in `migrations/down/` |

## Request flow
`requestContext` assigns `X-Request-Id` and a correlation id (inbound `X-Correlation-Id` is accepted only if it is a harmless token) -> session middleware (`setActor`) -> CSRF -> route -> service -> provider via the hardened client -> `audit.record` (hash-chained) and `integration_transactions` row.

## Safe defaults
* A provider that is not fully configured reports `integration_not_enabled` (503). No record is created and nothing is faked.
* Mock providers exist for tests and are refused when `NODE_ENV=production`.
* No endpoint, field name or scope is hard-coded. Every one comes from configuration supplied by the approved provider.
* `migrate reset` is refused when `NODE_ENV=production`.

## New permissions
`verification:read/write`, `agreement:read/write`, `audit:export`, `compliance:read`. `super_admin` has `*`. `auditor` gains `compliance:read`, `verification:read`, `agreement:read`. `sales_manager` gains `verification:read/write`. Nothing else changed.
