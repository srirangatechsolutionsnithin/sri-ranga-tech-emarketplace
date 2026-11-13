# Security implementation summary

| Control | Implementation |
|---|---|
| Secrets | Only from environment. `.env.example` has placeholders. Keys are base64 32-byte values (`APP_DATA_KEY`, `DIGILOCKER_SUBJECT_KEY`, `LOG_EXPORT_KEY`), one per purpose |
| Encryption | AES-256-GCM (`src/crypto.js`); PKCE verifiers bound to their transaction by AAD; log exports encrypted per file ("SRX1"), plaintext never written to disk |
| Outbound calls | https only, host allowlist, no redirects, no credentials in URLs, timeout, size cap, retries only for idempotent calls, circuit breaker |
| Callback authentication | eSign: HMAC-SHA256 over raw bytes, constant-time compare, timestamp window, duplicate suppression |
| Replay / CSRF | DigiLocker `state` single use and hashed; existing per-session CSRF token applies to all new authenticated writes |
| Authorisation | Existing `need(perm)` and role map; ownership checks on every user-facing read; 404 (not 403) for other users' objects |
| Input validation | zod `.strict()` on every body; UUID checks on ids; query values never reflected |
| Rate limiting | Per-route limits on verification and DigiLocker endpoints, on top of existing limits |
| Audit | Hash-chained, append-only (UPDATE/DELETE/TRUNCATE blocked by triggers); `GET /admin/audit/verify` detects tampering, including by a privileged user who disabled the trigger |
| Redaction | Passwords, OTPs, tokens, cookies, auth codes, Aadhaar-like and PAN-like values are redacted before logging; GSTIN masked |
| Fail-safe | Unconfigured integration => 503 `integration_not_enabled`; no fabricated result; mock providers blocked in production |

## Known limits
* The audit chain is tamper-evident, not tamper-proof: a database superuser can rewrite the whole chain. Ship periodic chain heads (`audit/verify`) to a separate store.
* No dependency scan (`npm audit`) or penetration test was run in this environment.
