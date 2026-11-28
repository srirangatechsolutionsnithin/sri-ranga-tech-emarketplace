# Initial security assessment

Base: `main` at `63afddb` (v1.0.22). Method: source review of the whole backend (`src/`), the portal/admin/storefront front ends, migrations, deployment files and CI; no live system was probed. Earlier registers are kept and referenced, not repeated: `docs/security/SECURITY_GAP_ASSESSMENT.md` (G-01..G-16) and `docs/SECURITY_REVIEW.md` (S-01..S-09). Nothing in this assessment touched production, the production database or any payment system.

## 1. Stack and architecture (verified from the repository)

| Layer | Fact | Where |
|---|---|---|
| Runtime | Node 22, Express 4, ES modules, `helmet`, `express-rate-limit`, `zod` 4, `pdfkit`, `nodemailer` | `package.json` |
| Database | PostgreSQL via `pg`, raw parameterised SQL (no ORM), 13 forward migrations | `src/db.js`, `migrations/` |
| Auth | Server-side sessions (opaque cookie, only its SHA-256 stored), per-session CSRF token, argon2id, staff TOTP MFA plus single-use backup codes | `src/app.js`, `src/security.js` |
| Front ends | Storefront single HTML (own CSP), customer portal `/account/`, admin `/admin/` (strict CSP, no inline script) | `src/storefront.js`, `src/app.js` |
| Integrations | Razorpay (orders, checkout verify, webhook, refunds), GST verification, DigiLocker, eSign, SMTP outbox + worker, Formspree (storefront form) | `src/payments.js`, `src/integrations/`, `src/mail.js` |
| Hosting | Docker (api + mail + optional local PostgreSQL) behind nginx behind Cloudflare, Ubuntu VM | `deploy/linux/` |
| CI | `ci.yml` (tests, `npm audit`, Semgrep, Gitleaks) and `zap-baseline.yml` existed at baseline; both have since been deleted on `main` | `.github/workflows/` |

```
Browser ── Cloudflare (WAF, TLS) ── nginx (TLS 1.2/1.3, rate limits, static /legal)
                                       └─ Node app :4000 (127.0.0.1) ── PostgreSQL (private Docker network, no published port)
                                            ├─ outbound: Razorpay, GST/DigiLocker/eSign providers (allow-listed client)
                                            └─ outbox ── mail worker ── SMTP
```

Attack surface, permission matrix and API controls: `ATTACK_SURFACE.md`, `AUTHORIZATION_MATRIX.md`, `API_SECURITY.md`.

## 2. Existing controls observed (code evidence)

Hashed session ids and cookie flags (`HttpOnly`, `SameSite=Lax`, `Secure` + `__Host-` prefix in production); idle timeout 2 h customers / 30 min staff and 8 h absolute life; CSRF on every authenticated unsafe request; argon2id with timing-equalised login and a 12-character minimum; account lockout after 5 failures; non-enumerating register and reset; single-use hashed reset and verification tokens, reset revokes all sessions; staff MFA required, each TOTP step usable once; strict `zod` schemas (`.strict()`, so unknown or privileged fields are rejected); object-level authorisation with indistinguishable 404s; magic-byte upload checks, random storage names, fail-closed optional ClamAV; HMAC-verified, idempotent payment webhooks and amount-matched `markPaid`; no-store on `/api/*`; CORS allow-list; hash-chained append-only `audit_events`; CSV export neutralises formula cells (`src/logging/export.js`); production refuses to start without an https `PUBLIC_URL` and a 24+ character webhook secret.

## 3. Findings register

Severity uses the master prompt scale. "Evidence" is what was actually read or run; a finding is not called confirmed without it.

| ID | Sev | Finding | Evidence | Status |
|---|---|---|---|---|
| F-01 | Low | A locked account answered `423 account_locked` to a wrong password, so anyone could learn which emails are registered by failing logins until the lock appeared | `src/app.js` login (line `423`), `test/api.test.js` lock test | **Fixed**: 423 now only when the password is correct; wrong password gets the same 401 as an unknown email. New test (CI) |
| F-02 | Medium | Staff TOTP secrets stored in plaintext (`users.mfa_secret`): database or backup read gives MFA bypass for every staff account (G-05) | `migrations/001_init.sql`, `src/app.js`, `scripts/create-staff.js` | **Fixed in code, operator step pending**: AES-256-GCM sealing (`src/mfaSecret.js`), opt-in by `MFA_ENCRYPTION_KEYS`, backward compatible; existing rows need `scripts/encrypt-mfa-secrets.js --apply` |
| F-03 | Low | No alert when a staff account is locked by repeated failures (A09) | `src/app.js` | **Fixed**: audit event `auth.account_locked` for all roles, email alert to the support address for staff |
| F-04 | Info | `createDecipheriv('aes-256-gcm')` without a pinned tag length (Semgrep) | `src/crypto.js`, CI log | **Fixed**: `authTagLength: 16` |
| F-05 | Low | No `robots.txt` or `security.txt` (S-08) | repository | **Fixed**: both served; `security.txt` Expires computed per request |
| F-06 | Medium | No dependency-update automation, CodeQL, OSV or container scan, no SBOM; CI token had default permissions | `.github/` | **Partly fixed**: Dependabot, `supply-chain.yml` (OSV, Trivy, CodeQL, CycloneDX SBOM) and `permissions: contents: read` added. **Not yet run**; see `DEPENDENCY_AUDIT.md` |
| F-07 | Low | `GET /admin/stats` is open to every staff role and returns invoiced revenue and customer count | `src/app.js` `staff` guard | **Accepted by the owner (26 Nov 2026)**: all staff roles keep the dashboard figures; no code change |
| F-08 | Medium | No step-up re-authentication for sensitive staff actions (refunds, credit notes, order status) | `src/app.js` routes use `need()` only | **Fixed in code (owner approved 26 Nov 2026)**: refunds and credit-note issue now need a password confirmation within the last 5 minutes (`POST /auth/reauth`, admin dialog); on in production by default (`STEP_UP_REAUTH`). Order status changes are not covered. Integration tests written, not run here |
| F-09 | Medium | Database dump and uploaded-document archive in backups are not encrypted by the installer; only the env-file archive is GPG-encrypted. Local backup directory is mode 0700 | `deploy/linux/lib/backup.sh` | **Fixed in code, operator step pending**: with `BACKUP_GPG_RECIPIENT` set the dump and uploads are GPG-encrypted and restore decrypts them (5 installer tests). Off by default; key management and off-site copy remain operator tasks (`BACKUP_AND_RECOVERY.md`) |
| F-10 | Low | Storefront CSP allowed inline script and style (one inline document); portal CSP allows `style-src 'unsafe-inline'` (G-11, S-02) | `src/storefront.js`, `src/app.js`, `deploy/` nginx files | **Storefront fixed**: script and style moved to `assets/store/*`, `'unsafe-inline'` removed from the Node and both nginx storefront CSPs. Checked in Chromium under the new CSP: same DOM and behaviour as before, 0 CSP violations. **Portal `/account/` remains**: Razorpay Checkout needs inline styles (accepted, documented). Legal pages keep `style-src 'unsafe-inline'` (static pages, no script) |
| F-11 | Medium | Direct access to the origin can bypass Cloudflare unless the firewall is limited to Cloudflare ranges (optional in the installer) | `deploy/linux/lib/networking.sh`, `nginx/emarket.conf` | **Option added (off by default)**: `CLOUDFLARE_ONLY=1` with `install.sh --configure-ufw` restricts 80/443 to Cloudflare\'s ranges (13 installer tests); the same can be done with a GCP firewall rule (`deploy/linux/GCP.md`). The owner must choose and apply it once DNS is proxied |
| F-12 | Medium | CI `security` job was red. Earlier text here claimed 11 Semgrep findings; the log of the run on `b67b4db` shows Semgrep 0 findings (0 blocking, 235 rules) and the job failing at the Gitleaks step, which now requires `GITHUB_TOKEN` on pull requests | CI log | **Corrected; open**: `ci.yml` (Semgrep, Gitleaks, tests) was deleted on `main`, so no static or secret scanning runs. Re-add it once billing is fixed; see `SECURITY_TEST_RESULTS.md` §4 |
| F-13 | Info | Auth rate limit is per IP and shared by all five auth routes (10 per 15 min), so a busy office behind one NAT address can lock itself out of sign-in; account lockout is per account (G-09) | `src/app.js` `authLimit` | **Fixed**: register/verify, login, password reset and password change now have separate buckets with the same allowance (wiring test, offline) |
| F-14 | Info | `payment_events.payload` keeps the full gateway payload (G-07) | `src/app.js` webhook | **Tool added, operator decision pending**: `scripts/redact-payment-payloads.js --days N` redacts old payloads (dry run by default, minimum 30 days); the retention period is yours to choose |
| F-15 | Medium | Alerts existed only for staff lockout and log-export SLA (A09) | `src/securityAlerts.js`, `src/app.js` | **Fixed (partly)**: threshold emails to the operator via the outbox for webhook signature failures (3 in 10 min), denied access (20 in 10 min) and refunds (3 in 1 h), with a 1 h cooldown. State is in memory per process. Unit tests pass offline; delivery not exercised against SMTP. Thresholds are defaults for the owner to tune; API-abuse and 5xx-spike alerts are not built |
| F-16 | Low | No account deactivation flag: a departing or compromised staff account can only be stopped by setting `locked_until` far in the future and revoking its sessions, or by deleting the user | `migrations/001_init.sql` (no `is_active`), session query in `src/app.js` | **Fixed in code (owner approved)**: migration 014 adds `users.is_active`; deactivated accounts cannot sign in, open sessions stop at once, no reset mail is sent. Operator tool `scripts/set-user-active.js`. Found while building it: a password reset used to clear `locked_until`, so the lock workaround was bypassable |

No Critical finding was identified in the reviewed code. That is a statement about what was reviewed, not proof that none exists (see `FINAL_SECURITY_ASSESSMENT.md` for scope).

## 4. Sensitive data inventory

Customer name, email, phone, organisation, GSTIN, billing address; RFQs, quotations, orders, invoices, credit notes; purchase-order and ticket attachments (private files outside the web root); GST verification results; DigiLocker links and retrieved documents; consent records; payment references and gateway event payloads (no card data is handled: Razorpay checkout runs in Razorpay's origin); staff MFA secrets and backup-code hashes; audit events. Retention and DPDP mapping: `docs/compliance/`.
