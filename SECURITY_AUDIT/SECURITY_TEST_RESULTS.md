# Security test results

## 1. Run in this sandbox (offline, no `express`/`pg`)
| Test | Result |
|---|---|
| `test/mfa-secret.test.js` (8 tests: roundtrip, rotation, legacy plaintext, fail-closed, tamper, wrong key, parsing, direction convert) | pass; sabotage check (removing fail-closed) made them fail |
| `test/storefront.test.js` incl. robots/security.txt and wiring | pass |
| `test/password-policy.test.js` (4 tests: blocklist, valid phrases, existing rules, DB session limit parsing incl. injection-style input) | pass; sabotage check (blocklist removed) made it fail |
| Other pure unit suites runnable without express/pg (28 in total) | pass |
| `node scripts/check-files.js` | 89 files present, pass |
| `bash deploy/linux/test/run-tests.sh` | 129 tests pass (5 for backup encryption and 13 for the Cloudflare-only firewall; sabotage checks on both made tests fail) |
| Workflow YAML parse | valid |

## 2. Written but **not run here** (need express + PostgreSQL, run in CI)
- `test/api.test.js`: locked-account oracle (F-01), staff lock audit event and alert (F-03).
- `test/security.test.js`: route matrix with the two new public routes.

Every other suite that does not import `pg` also passes offline; the ones that import `pg` (account, admin, api, auth-integration, credit, documents, enhancements, payments, security, uploads) cannot start here.

`test/step-up.test.js` (4 unit tests: enablement rules, guard pass/refuse, fail-closed on a failing check) passes offline. `test/step-up-integration.test.js` (3 tests: refund/credit-note refusal and grant, per-session expiry, deactivated account) needs PostgreSQL and was **not run**.

## 3. Not run at all
`npm audit` (no registry), Semgrep, Gitleaks, OSV, Trivy, CodeQL, ZAP, any live-instance test, load or race tests, restore drill.

## 4. Semgrep and Gitleaks (correction)
An earlier version of this file said Semgrep had 11 findings. That was not supported by the log. The downloaded log of the `security` job on `b67b4db` shows Semgrep "Found 0 findings (0 blocking) from 235 rules", and the job failed at `gitleaks-action` ("GITHUB_TOKEN is now required to scan pull requests"). Semgrep and Gitleaks have not run since: `ci.yml` was deleted on `main` (commit `a97223b`), and every run of the current `supply-chain` workflow is blocked by the GitHub billing limit. Status: NOT TESTED on current code. Fix: a restored `ci.yml` (tests on PostgreSQL 16, `npm audit`, Semgrep, Gitleaks with `GITHUB_TOKEN`) is proposed in a PR. Its YAML parses, but it has never run: the workflow cannot execute until the billing limit is lifted, and Semgrep and Gitleaks were not run locally. Status stays NOT TESTED until a green run exists.

## 5. Dynamic checks to run on staging before any PASS
Cross-customer access to every document type; role matrix as each staff role; login/lockout behaviour; headers on the wire; upload abuse files; webhook replay; rate limits; direct-to-origin access.
