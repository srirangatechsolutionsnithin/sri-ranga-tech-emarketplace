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
| docs | `SECURITY_AUDIT/` (this set) and `SECURITY_AUDIT/sbom.cdx.json` | | none | |

## Database migrations

None. The MFA conversion is an operator-run script, not a migration, because it needs a key that must never live in the repository.

## Operator steps to finish F-02

1. Back up the database. 2. `openssl rand -base64 32`, put `MFA_ENCRYPTION_KEYS=1:<key>` in `/etc/sri-ranga-emarket/.env.production`, store the key in your password manager (not in the database or its backups). 3. Redeploy. 4. `node scripts/encrypt-mfa-secrets.js` (dry run), then `--apply`. 5. Check a staff sign-in. 6. Optionally set `MFA_REQUIRE_ENCRYPTION=1`.
