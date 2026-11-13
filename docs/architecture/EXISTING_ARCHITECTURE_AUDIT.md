# Existing Architecture Audit

Audited from source on the branch `frontend/sri-ranga-brand-preserving-redesign` (HEAD `2adb37f`). README text was not relied on. No secret values appear in this document.

## 1. Stack (verified)
| Area | Finding |
|---|---|
| Runtime | Node.js >= 20 (CI uses 22), ES modules (`"type":"module"`) |
| Backend | Express 4.21, single file `src/app.js` (544 lines) exporting `createApp()`; `src/server.js` starts it |
| Validation | `zod` 4 with `.strict()` schemas on most bodies |
| Database | PostgreSQL 16 via `pg` Pool (max 10), raw parameterised SQL, no ORM. `tx(fn)` helper for transactions |
| Migrations | `migrations/NNN_*.sql`, applied in name order by `scripts/migrate.js`, each in one transaction, tracked in `schema_migrations`. No down migrations. `migrate({reset:true})` runs `DROP SCHEMA public CASCADE` (used only by tests via `test/helpers.js`) |
| Frontend | Three static, framework-free pages: storefront `sri-ranga-emarket.html`, customer portal `account/`, staff console `admin/`. Served by Express (`/account`, `/admin`) with route-specific CSP; storefront is served by nginx |
| Auth | Opaque session id in `sid` cookie (httpOnly, sameSite=lax, secure in production); only the SHA-256 of the id is stored in `sessions` (8 h expiry, `revoked` flag). Per-session CSRF token checked on all unsafe authenticated requests |
| Passwords | argon2id (19 MiB, t=2), min 12 chars, small deny list, timing-equalised login with a dummy hash, lockout after 5 failures for 15 min (per user) |
| MFA | TOTP (RFC 6238) mandatory for every non-`customer` role; secret stored in `users.mfa_secret` |
| Authorization | `PERMS` role map in `src/security.js`; `need(perm)` middleware; object-level checks for customer-owned resources (404 on foreign ids) |
| Roles | customer, super_admin, product_manager, sales_manager, quotation_manager, order_manager, support_engineer, finance_manager, auditor |
| Rate limits | `express-rate-limit`: auth routes 10 / 15 min / IP (`AUTH_RATE_MAX`), API 300 / min / IP. nginx adds `limit_req` for `/api/v1/auth/` |
| Headers | helmet (CSP `default-src 'none'`, HSTS 1y, no-referrer), CORS allowlist from `CORS_ORIGINS` |
| Uploads | `src/files.js`: type from magic bytes (pdf/png/jpeg), random UUID key, stored outside web root with 0600, optional ClamAV (fail closed), sha256 recorded in `files` |
| Payments | Razorpay (optional) + generic HMAC webhook; `payments`, `payment_events`, `refunds`; idempotent by gateway ids |
| Documents | pdfkit quotations, invoices (immutable via DB trigger), credit notes |
| Mail | Outbox table + `scripts/send-mail.js` (SMTP, nodemailer) |
| Logging | `console.error(JSON.stringify({level,path,msg}))` in the error handler and one startup line. No request id, no log levels, no shipping |
| Audit | `audit_log(id, at, actor, action, entity, entity_id, detail)` written inline by `audit()` for ~15 business events. Plain table, mutable, no IP/request id/hash chain. Readable via `GET /admin/audit` (last 200 rows, `audit:read`) |
| CI | `.github/workflows/ci.yml`: Postgres 16 service, `npm test`, `npm audit --audit-level=high`, semgrep, gitleaks |
| Deploy | Dockerfile (node:22-slim, non-root), `docker-compose.yml` (dev), `deploy/docker-compose.prod.yml`, nginx snippet, backup and restore-verify scripts, `docs/DEPLOY.md` |
| Tests | `node --test`: account, admin, api, credit, documents, gst (pure tax maths), payments, uploads. Integration tests boot the real app against a real Postgres |

## 2. Data model (migrations 001-006)
users, sessions, tokens, outbox, products, rfqs/quotations (+lines), orders, invoices(+lines), credit_notes(+lines), refunds, payments, payment_events, files, order_documents, tickets(+messages, files), counters, audit_log. `users.gstin` is a free-text field validated only by regex (`GSTIN_RE`) and is never checked against any registry.

## 3. Integration readiness
- No government API, DigiLocker or eSign code exists. `src/gst.js` is tax arithmetic plus a GSTIN *format* regex only.
- There is no business-profile entity; the business is the `users` row (`organisation`, `gstin`, billing fields).
- There is no agreement/contract entity. Quotations and invoices exist; customer agreements, vendor agreements and AMC agreements do not yet.
- There is no vendor role or vendor onboarding flow in the code, although the project description mentions vendors.
- External HTTP: only Razorpay (`src/payments.js`). No shared outbound client with timeouts, retries or circuit breaking.

## 4. Environment constraints of this audit
- The package registry is unreachable from the audit sandbox, so `npm ci`, `npm audit` and the existing integration suite could **not** be run here. `package-lock.json` was not modified. Dependency vulnerabilities are therefore **not assessed** (see SECURITY_GAP_ASSESSMENT).
- PostgreSQL 16 binaries are available locally, so migrations can be run and tested for real.

## 5. Conventions the new work follows
Raw SQL + `pg`, ES modules, zod `.strict()`, `ah()` async wrapper, `fail()` error shape `{error, detail?}`, `/api/v1` prefix, `need(perm)` permissions, numbered migrations, `node:test`, no new runtime dependency unless unavoidable.
