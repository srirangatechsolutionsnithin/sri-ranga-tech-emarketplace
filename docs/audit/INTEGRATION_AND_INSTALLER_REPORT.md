# Login/account/admin integration and Linux installer - report (v1.0.17 branch, uncommitted)

## Root cause
Backend authorization was already correct (`need(permission)`, 401/403, CSRF, sliding session timeouts, HttpOnly/SameSite=Lax/Secure cookies).
The front ends were disconnected: two separate sign-in screens that rejected the other role with a message instead of redirecting, no
Login link on the storefront, no return path, no role-based landing, silent session expiry.

## Application changes (no new auth system, no schema change, no new dependency)
| File | Change |
|---|---|
| `src/redirect.js` (new) | `safeNext(next, role)`: only same-origin paths inside the user's own area (`/account` for customers, `/admin` for staff); everything else falls back to the role's home. `homeFor(role)`. |
| `src/app.js` | `POST /api/v1/auth/login` accepts optional `next` and returns `redirect`; `GET /api/v1/me` returns `home`. Role comes from the server-side session only. |
| `account/account.js`, `account/index.html` | Staff session -> `/admin/`; staff credentials on the customer form -> message then `/admin/`; follows server `redirect`; "session expired" message; Storefront links. |
| `admin/admin.js`, `admin/index.html` | Customer session -> `/account/`; follows server `redirect`; "session expired" message; Storefront and My account links. |
| `sri-ranga-emarket.html` | "Login" link in the navigation (to `/account/`). |
Unchanged on purpose: RBAC, session lifetimes, cookie flags, CSRF, rate limits, the other login/registration/reset flows, all migrations.

## Installer (`deploy/linux/`, new)
Entry scripts: install, validate, deploy, update, rollback, configure, healthcheck, backup, restore, diagnostics, uninstall. Libraries in `lib/`.
Production compose (`docker/docker-compose.production.yml`): `api` + `mail` (same image) with Neon as the only database, loopback port, read-only
filesystem, `cap_drop ALL`, log rotation, restart policy, limits; `migrate` service (profile `tools`) with the owner credential in a separate file.
Nginx server block for the eMarketplace host only (storefront `/`, `/account/`, `/admin/`, `/api/`, Cloudflare real-IP, 6 MB uploads, auth rate limits).
Templates: `config/install.conf.example`, `.env.production.example`, `.env.migrate.example`. systemd: boot unit, backup service/timer. `README.md`.
Compatibility decisions: the repository `Dockerfile` is reused (Node 22 kept); the image CMD runs migrations, so production overrides it
(`node src/server.js`) and migrations run only via `deploy.sh --migrate` with typed approval; the mail worker is a second service because the app
needs it (`scripts/send-mail.js`); `docker-compose.prod.yml` (local Postgres) is untouched.

## Tests
Run in the sandbox (Ubuntu 24.04 amd64, local PostgreSQL 16, no network):
- `test/redirect.test.js` 5/5, `test/auth-ui-wiring.test.js` 6/6, `test/installer-scripts.test.js` 1/1 (wraps `deploy/linux/test/run-tests.sh`: 86 checks).
- Existing suites that can run here: customers, db-resilience, digilocker, esign, gst, gst-verification, http-client, integration-config, logexport, logging, ticket-category, vendors - all pass (vendors: 1 skipped, argon2 not loadable).
- `docker compose config` validates the production compose file.

NOT run here (need `express`, `pg`, `argon2` installed - they are empty shells in this sandbox): `test/auth-integration.test.js` (new, 13 tests) and the existing
account, admin, api, credit, documents, enhancements, payments, security, uploads suites. **Run `npm ci && npm test` on your Kali machine before merging.**
Also not run: any real Docker build or run, Ubuntu/Debian ARM64, Kali/Oracle Linux hosts (classification is tested from fixture `os-release` files only),
argon2 on ARM64, Neon connectivity from a server, Nginx `-t` with real certificates, backup/restore against Neon, Cloudflare and Oracle steps.

## Remaining manual steps
Oracle VM and VCN; `A emarket -> VM IP` (proxied) in the live Cloudflare account; Cloudflare Origin Certificate; fill the two env files; Razorpay webhook and
DigiLocker redirect URIs (see README); production Neon migration and role (needs your approval); email provider test; first staff user.
