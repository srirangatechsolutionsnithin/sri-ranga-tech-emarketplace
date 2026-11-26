# Integration test report

Executed in a cloud sandbox on 2026-11-13. Only what was actually run is reported.

| Suite | Result |
|---|---|
| `test/logging.test.js` | 7 pass, 0 fail |
| `test/logexport.test.js` | 5 pass, 0 fail |
| `test/http-client.test.js` | 8 pass, 0 fail |
| `test/gst-verification.test.js` | 10 pass, 0 fail |
| `test/digilocker.test.js` | 10 pass, 0 fail |
| `test/esign.test.js` | 12 pass, 0 fail |
| Migrations 007 to 010: up, reverse, up again on PostgreSQL 16 | succeeded (36 tables after re-apply; 24 before) |
| `node --check` on every added or changed JS file | passed |

Coverage: hash chain and tamper detection, append-only triggers, redaction, legacy-audit mirroring, export encryption/manifest/integrity, 4-hour request lifecycle and alerts, HTTP client safety, GST statuses and review, DigiLocker state/PKCE/replay/linking/consent, eSign callback authentication, duplicates, tamper and manual review. No live government API was called; providers are mocked through injected `fetch`.

## Not run (be aware)
* **The pre-existing suites (`api`, `account`, `admin`, `payments`, ...) and the Express app itself were not executed.** Express, `pg` and `argon2` are not installed in the sandbox. The new routes and the `app.js` wiring are syntax-checked only. Run `npm ci && npm test` in CI before merging.
* The new SQL tests run through the `psql` client, which inlines parameters. They cannot reveal parameter-type inference problems of the real `pg` driver.
* `npm audit`, SAST, load and penetration tests were not run. The pdfkit incident-summary PDF path was not exercised.
* HTTP route tests (supertest-style) for the new endpoints are not yet written.
