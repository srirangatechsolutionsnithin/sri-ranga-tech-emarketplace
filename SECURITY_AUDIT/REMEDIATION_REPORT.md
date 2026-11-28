# Remediation report

Branch `security/owasp-2025-hardening`, based on `63afddb`. Only confirmed gaps were changed; no business logic, schema or UI behaviour was altered beyond what each row states.

| ID | Change | Files | Behaviour change | Rollback |
|---|---|---|---|---|
| F-01 | Locked account returns 423 only if the password is correct, otherwise the normal 401 | `src/app.js`, `test/api.test.js` | A locked user who types a *wrong* password now sees "email or password is incorrect" instead of "too many attempts" | revert the one line |
| F-02 | Staff TOTP secrets can be sealed with AES-256-GCM; legacy plaintext still accepted; key ring supports rotation; fail closed; operator script (dry run default, `--decrypt` reverses) | `src/mfaSecret.js`, `src/config.js`, `src/app.js`, `scripts/create-staff.js`, `scripts/encrypt-mfa-secrets.js`, `.env.example`, `deploy/linux/config/.env.production.example`, `test/mfa-secret.test.js` | **None until `MFA_ENCRYPTION_KEYS` is set.** No migration runs automatically | unset the variable *before* converting rows; after converting, run the script with `--decrypt --apply` first |
| F-03 | `auth.account_locked` audit event; email alert to the support address when a staff account is locked | `src/app.js`, `test/api.test.js` | One extra email per staff lock | revert |
| F-04 | Pin GCM tag length to 16 on decrypt | `src/crypto.js` | none | revert |
| F-05 | `/robots.txt`, `/.well-known/security.txt` | `src/storefront.js`, `src/app.js`, tests | two new public static routes (added to the route-matrix allow-list) | revert |
| F-06 | Dependabot; `supply-chain.yml` (OSV, Trivy, CodeQL, CycloneDX SBOM); `permissions: contents: read` on `ci.yml`; both new files in `check-files` | `.github/`, `scripts/check-files.js` | New CI jobs; a failing scan will turn the check red | delete the workflow |
| F-09 | Optional GPG encryption of the database dump and uploads archive; restore decrypts transparently; backup is discarded if encryption fails | `deploy/linux/lib/backup.sh`, `deploy/linux/test/run-tests.sh`, `install.conf.example` | None unless `BACKUP_GPG_RECIPIENT` is set. Restoring an encrypted backup needs the private key | unset the variable; old encrypted backups stay readable with the key |
| F-15 (part) | Webhook signature failures logged as `webhook_bad_signature` | `src/app.js` | one warn log line per rejected webhook | revert |
| F-15 (part) | Failed staff/role checks logged as `access_denied` (path, method, role, user id, request id) | `src/app.js` | one warn log line per 403 from `need()`/`staff` | revert |
| F-15 (part) | Threshold alert emails (webhook signature failures, denied access, refunds) with cooldown | `src/securityAlerts.js`, `src/app.js`, `test/security-alerts.test.js` | at most one alert email per kind per hour; no schema change | revert the commit |
| A07 | Password blocklist: common passwords and product words are refused whatever digits/symbols follow ("Password2024!"); existing rules unchanged | `src/security.js`, `test/password-policy.test.js` | Users choosing such a password at registration/reset/change get "too easy to guess". Existing passwords keep working | revert |
| A10 | Optional `DB_STATEMENT_TIMEOUT_MS` / `DB_IDLE_IN_TRANSACTION_TIMEOUT_MS` per-connection limits; **off unless set** (a pooled managed endpoint may not accept session settings). Recommended for the local database: 60000 | `src/dbSession.js`, `src/db.js`, env examples | None unless set | unset |
| F-07 | Owner decision: stats stay visible to all staff roles | none | none | |
| F-14 | Operator script to redact stored gateway payloads older than N days (keeps event id, so replays are still recognised); dry run by default; N required, minimum 30 | `src/retention.js`, `scripts/redact-payment-payloads.js`, `test/retention.test.js` | None unless the operator runs it with `--apply` | not reversible once applied: back up first |
| A03 | Dependabot no longer proposes major-version bumps (security updates unaffected) and stays on Node 22 | `.github/dependabot.yml` | fewer surprise PRs | revert |
| F-08 | Step-up re-authentication: `POST /auth/reauth` (password, own rate-limit bucket, lockout counting) sets `sessions.reauth_at`; `stepUp` guard on credit-note issue and refund; admin shows a password dialog and retries once | `src/stepUp.js`, `src/app.js`, `src/config.js`, `admin/admin.js`, `migrations/014`, `test/step-up*.test.js` | Finance staff confirm their password at most once per 5 minutes when issuing credit notes or refunds. **On by default only when `NODE_ENV=production`**; `STEP_UP_REAUTH=0` turns it off, `=1` forces it on | set `STEP_UP_REAUTH=0` |
| F-16 | Account deactivation: `users.is_active`; session lookup, login and reset-mail respect it; `scripts/set-user-active.js` (dry run by default, refuses the last active super_admin, revokes sessions, audits) | `src/app.js`, `scripts/set-user-active.js`, `migrations/014` | None for existing users (all default to active) | `--activate`, or revert the code |
| F-11 | `CLOUDFLARE_ONLY=1` makes `--configure-ufw` allow 80/443 only from Cloudflare's published ranges (fetched and validated before any change; SSH rule and typed confirmation unchanged); `cloudflare_ranges` helper | `deploy/linux/lib/networking.sh`, `common.sh`, `install.conf.example`, `README.md`, `GCP.md`, `run-tests.sh` | None unless the option is set. If set while DNS is not proxied the site becomes unreachable | set `CLOUDFLARE_ONLY=0` and re-run, or `ufw delete` the per-range rules |
| F-13 | Separate rate-limit buckets for sign-up/verify, login, password reset and password change (same 10 per 15 minutes each) | `src/app.js`, `test/auth-limiters.test.js` | A visitor can now make 10 attempts per kind instead of 10 in total; per-account lockout still bounds password guessing | revert |
| docs | `SECURITY_AUDIT/` (this set) and `SECURITY_AUDIT/sbom.cdx.json` | | none | |

## Database migrations

**One: `014_account_active_and_reauth.sql`** (approved by the owner). Adds `users.is_active boolean NOT NULL DEFAULT true` and `sessions.reauth_at timestamptz`. Additive with safe defaults; down script in `migrations/down/`. Run the migration BEFORE starting the new application version (the new code reads the new columns); the previous version keeps working against the new schema, so rollback of the code is safe. The MFA conversion is an operator-run script, not a migration, because it needs a key that must never live in the repository.

## Operator steps to finish F-02

1. Back up the database. 2. `openssl rand -base64 32`, put `MFA_ENCRYPTION_KEYS=1:<key>` in `/etc/sri-ranga-emarket/.env.production`, store the key in your password manager (not in the database or its backups). 3. Redeploy. 4. `node scripts/encrypt-mfa-secrets.js` (dry run), then `--apply`. 5. Check a staff sign-in. 6. Optionally set `MFA_REQUIRE_ENCRYPTION=1`.

## Branded email (27 Nov 2026, not a vulnerability fix)

Transactional emails (verification, password reset, quotation, support tickets, alerts) now use the quotation/invoice look with the round logo, a message-type label, "details" rows and the issuer footer (`src/mailTemplate.js`, `assets/logo-email.png`). Security-relevant details: every dynamic value is HTML-escaped; only `http(s)` links become a button (a `javascript:` link is dropped); the logo is an inline attachment, so no remote image is fetched and nothing is tracked. Tests: `test/mail-template.test.js` (5, run offline). The real SMTP send with the inline logo was not run here (nodemailer is not installed in the sandbox).

## F-10: storefront without inline script or style
| Change | Files | Behaviour | Rollback |
|---|---|---|---|
| Moved the storefront stylesheet and three scripts to `assets/store/` (`store.css`, `store-theme.js`, `store.js`, `store-nav.js`), referenced from `sri-ranga-emarket.html` | `sri-ranga-emarket.html`, `assets/store/*` | Same code, same order; theme script still runs in `<head>` before first paint | revert the commit |
| `'unsafe-inline'` removed from the storefront CSP (Node and both nginx configs); new fixed-name asset route and nginx `location ^~ /assets/store/` | `src/storefront.js`, `deploy/linux/nginx/emarket.conf`, `deploy/nginx-marketplace.conf` | Only the four names are served; path traversal returns 404 | revert |
| Installer publishes `assets/store/*` next to `index.html` (`publish_storefront_assets`) | `deploy/linux/lib/deployment.sh` | **Deploy order matters**: publish the new HTML and the assets together (the installer does) | revert |
| Tests: `test/storefront-csp.test.js` (no inline code, asset allow-list, traversal, nginx CSP); page-inspecting tests read the page through `test/support/storefront.js` | `test/` | | |

Verification: page loaded in Chromium from the old and new code (old CSP vs new CSP): identical element count and computed styles, theme toggle, filter, basket add, compare dialog and form submits behave identically, 0 CSP violations or page errors. `test/storefront-ui.test.js` (jsdom) could not run here (jsdom not installed) and runs in CI. Installer tests: 129 pass.
