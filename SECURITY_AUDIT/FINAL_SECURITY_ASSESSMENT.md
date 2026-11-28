# Final security assessment

## Executive summary
The application already had a solid baseline (argon2id, server-side sessions, CSRF, RBAC, strict validation, hash-chained audit, immutable invoices). This audit found no critical vulnerability by code review. It fixed or mitigated six issues (F-01 to F-06) and documented the rest. **This is a code-review-based hardening pass, not a penetration test or a compliance certification.** No category of OWASP Top 10:2025 is marked PASS.

## Initial vs final
| Severity | Initial (open) | Final (open) |
|---|---|---|
| Critical | 0 | 0 |
| High | 0 | 0 |
| Medium | F-01, F-02, F-06, F-08, F-09, F-11 | F-11 now an owner decision: option built, off by default (F-02 and F-09 fixed in code, pending operator key steps; F-08 fixed in code, integration tests pending in CI) |
| Low | F-03, F-04, F-05, F-07, F-08, F-10, F-12, F-13, F-14, F-15 | F-12 (F-10 storefront part fixed; portal and legal-page style allowances remain; F-15 partly fixed: threshold alerts added, API-abuse and 5xx alerts not built; F-07 accepted by the owner; F-14 needs the owner to choose a retention period) |

Exact definitions are in `INITIAL_ASSESSMENT.md`; fixes in `REMEDIATION_REPORT.md`.

## Files modified
`deploy/linux/lib/backup.sh`, `src/app.js`, `src/config.js`, `src/stepUp.js` (new), `src/app.js` (rate-limit buckets), `src/crypto.js`, `src/security.js`, `src/db.js`, `src/dbSession.js` (new), `src/storefront.js`, `src/mfaSecret.js` (new), `scripts/create-staff.js`, `scripts/encrypt-mfa-secrets.js`, `scripts/set-user-active.js` (new), `scripts/redact-payment-payloads.js` (new), `src/retention.js` (new), `src/securityAlerts.js` (new), `src/mailTemplate.js` (new), `src/mail.js`, `admin/admin.js`, `deploy/linux/lib/networking.sh`, `deploy/linux/lib/common.sh`, `.github/dependabot.yml`, `.github/workflows/supply-chain.yml` (new), and new tests under `test/`. The authoritative list is the git history of the merged audit PRs. (new), `scripts/check-files.js`, `.env.example`, `deploy/linux/config/.env.production.example`, `.github/` (ci, dependabot, supply-chain), tests (`mfa-secret`, `storefront`, `security`, `api`), `SECURITY_AUDIT/`.

## Database migrations
The audit added one, approved: `014_account_active_and_reauth.sql` (two additive columns). Migrations `015` to `020` come from other feature work merged since; all apply cleanly in order on PostgreSQL 16 (checked locally). Run every pending migration, in order, before the new application version starts. Take a backup first.

## Remaining risks
Origin lock (F-11: option built, owner must enable it), step-up covers refunds and credit notes only (order-status changes and a second factor are not covered), alerting limited to three event kinds (F-15), untested object-level authorisation, no Semgrep/Gitleaks scanning since `ci.yml` was deleted, integration tests unrun, Cloudflare unreviewed.

## Deployment
1. Review the diff; approve commit and push to the branch; open a PR (never straight to `main`).
2. Require CI green, including the PostgreSQL integration tests and the new workflow.
3. Merge, then on the VM: back up, run pending migrations (`014` to `020` if not yet applied), pull, rebuild, `docker compose up -d`, then run `seed.js --missing`.
4. Complete F-02 with the operator steps in `REMEDIATION_REPORT.md`.
5. Apply `CLOUDFLARE_HARDENING.md` on staging/the live zone as owner decides.

## Rollback
Redeploy the previous image tag. Behaviour changes are additive; if MFA secrets were sealed, first run `node scripts/encrypt-mfa-secrets.js --decrypt --apply` while the keys are still set, then unset the variable.

## Maintenance schedule
Weekly: Dependabot PRs, Cloudflare security events. Monthly: audit-log review, access review of staff, `npm audit`. Quarterly: restore drill, secret rotation review, header and TLS recheck. Annually: independent penetration test and threat-model refresh.

## Scope and limitations
Sandbox without network, Docker, or the `express`/`pg`/native `argon2` packages; no staging environment; no live testing; Cloudflare and the production VM not inspected.
