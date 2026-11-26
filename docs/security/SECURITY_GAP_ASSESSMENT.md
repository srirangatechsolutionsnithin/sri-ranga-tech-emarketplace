# Security Gap Assessment

Scope: backend `src/`, migrations, deploy files, CI, as of branch `frontend/sri-ranga-brand-preserving-redesign` (`2adb37f`). Method: manual source review plus a pattern scan of tracked files for committed secrets (none found; `.env` is git-ignored and no key/cert files are tracked). **Not performed:** dependency vulnerability scan (`npm audit` needs the registry, unreachable from the audit sandbox), runtime penetration test, infrastructure review of the production server. Those remain open and are listed as unknown, not as passed.

Severity: Critical / High / Medium / Low. "Mandate" means it blocks a requirement of the master prompt rather than being a vulnerability today.

## Strengths worth keeping
Hashed session ids; per-session CSRF; argon2id; timing-equalised login; staff MFA required; object-level authorisation with indistinguishable 404s; strict zod schemas; magic-byte upload checks with fail-closed AV; immutable invoices via triggers; idempotent payment webhooks with HMAC verification; non-enumerating register and reset flows; single-use hashed reset tokens that revoke all sessions.

## Findings
| ID | Sev | Finding | Evidence | Planned action |
|---|---|---|---|---|
| G-01 | High (mandate) | Audit trail is a plain mutable table. Any DB user with write access can UPDATE/DELETE rows silently. No integrity chain | `migrations/001_init.sql` `audit_log` | New append-only `audit_events` table with hash chain, UPDATE/DELETE/TRUNCATE blocked by triggers, separate DB role guidance, verify command |
| G-02 | High (mandate) | No request/correlation id, no IP, no user agent, no outcome, no severity on audit rows; logging is two `console` lines | `src/app.js` `audit()`, error handler | Structured JSON logger + request-id middleware + audit fields required by section 9.1 |
| G-03 | High (mandate) | No log search or export; `/admin/audit` returns the last 200 rows unfiltered | `src/app.js:485` | Filtered query + export with manifest and SHA-256, request/SLA tracking |
| G-04 | Medium | Authorization denials (403), cross-account probes (404s on foreign ids), lockouts, logout/session revocation and MFA failures are not recorded as distinct events | `need()`, login handler | Emit security events from `need()`/`auth()` and auth handlers (additive; behaviour unchanged) |
| G-05 | Medium | TOTP secrets stored in plaintext in `users.mfa_secret`; DB or backup read gives MFA bypass for every staff account | `001_init.sql`, `security.js` | Application-level AES-256-GCM envelope helper added; migration of existing secrets is a **separate, reversible, operator-run step** (not auto-run) |
| G-06 | Medium | `users.gstin` is accepted as free text and later copied to invoices as `buyer_gstin` without any registry check | register handler, invoice code | GST verification module; invoices keep working with unverified GSTIN, UI labels status |
| G-07 | Medium | `payment_events.payload` stores full gateway payloads (may include email/phone/card metadata) | webhook handler | Document; retention matrix entry; redaction job proposed. Not changed now (payments untouched) |
| G-08 | Low | `migrate({reset:true})` drops the whole schema and is callable from any code path | `scripts/migrate.js` | Refuse when `NODE_ENV=production` |
| G-09 | Low | Lockout is per account only: an attacker can lock a victim out (DoS); IP-only limiter is shared by NAT users | login handler | Log and alert; progressive delay noted; no behaviour change without product decision |
| G-10 | Low | Sessions have a fixed 8 h life, no idle timeout, no user-visible session list | sessions | Documented; optional follow-up |
| G-11 | Low | `/account` CSP allows `style-src 'unsafe-inline'` | `src/app.js:67` | Documented; the portal ships inline style attributes. Admin CSP is strict |
| G-12 | Low | `trust proxy` is `1` in production only; behind more than one proxy the rate limit and audit IP would be wrong | `src/app.js` | Document in deployment checklist |
| G-13 | Info | No outbound allowlist, timeout, retry or circuit-breaker layer (Razorpay calls use bare `fetch`) | `src/payments.js` | New shared `src/integrations/http.js` used by the new modules only; payments untouched |
| G-14 | Unknown | Dependency CVEs (`argon2`, `express`, `pg`, `helmet`, `pdfkit`, `nodemailer`, `zod`) | not scanned | CI already runs `npm audit --audit-level=high`; run locally before release |
| G-15 | Unknown | Production server, nginx, backups, NTP, disk encryption | not accessible | Checklist in `PRODUCTION_DEPLOYMENT_CHECKLIST.md` |
| G-16 | Info | No customer-facing privacy notice or consent records exist; no data-rights workflow | repo-wide | Consent design + records table; legal text must be supplied by counsel |

No Critical vulnerabilities were identified in the reviewed code. This does not mean none exist; items G-14 and G-15 are unassessed.
