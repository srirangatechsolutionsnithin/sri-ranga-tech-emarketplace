# Threat model (STRIDE, summary)

Scope: the single Express application, its PostgreSQL database, the Razorpay/DigiLocker/GST/eSign integrations, the mail worker, nginx and Cloudflare. Built from reading the code and `INITIAL_ASSESSMENT.md`; no live testing.

## Assets
Customer identity and KYC data, quotations/orders/invoices, payment records, staff credentials and TOTP secrets, session tokens, audit trail, integration secrets, backups.

## Actors
Anonymous internet user, registered customer, malicious customer (targets other customers), staff with limited role, compromised staff account, malicious or compromised third party (webhook sender, dependency), insider with VM access.

## Threats and where they are addressed
| STRIDE | Threat | Existing control | Gap / finding |
|---|---|---|---|
| Spoofing | Credential stuffing and password guessing | argon2id, lockout after 5 failures, rate limits, timing equalisation | F-13 shared limiter; no breached-password check |
| Spoofing | Account-lock probing | none before F-01 | **F-01 fixed** |
| Spoofing | Forged payment webhook | raw-body HMAC compare, duplicate event ignore | no timestamp window |
| Tampering | Price/GST manipulation by client | server-side computation, strict schemas | none found |
| Tampering | Altering issued invoices or audit rows | immutability triggers, hash-chained audit | DB owner role can still disable triggers (by design; app role cannot) |
| Repudiation | Staff denies a refund or status change | audit events with actor and request id | F-15 limited alerting |
| Info disclosure | IDOR on documents and files | ownership in SQL, 404 on mismatch | no live test (S-07) |
| Info disclosure | Database or backup theft | local DB on private network, backups mode 0700 | **F-09** backups unencrypted; **F-02** TOTP plaintext (fixed, operator step) |
| Info disclosure | Error and header leakage | generic errors, `server_tokens off`, helmet | not verified live |
| DoS | Login/OTP/API flooding, heavy uploads | per-route limiters, nginx limits, upload size caps | F-11 origin reachable directly unless firewall locked to Cloudflare |
| Elevation | Staff role escalation | `need(perm)` on every admin route, no role self-edit | F-08 no step-up for sensitive actions |
| Elevation | Compromised dependency or CI | lockfile, `npm audit` in CI | **F-06 addressed** (Dependabot, OSV, Trivy, CodeQL, SBOM) |
| Elevation | Stored XSS to steal staff session | strict CSP on `/admin/`, `esc()`, HttpOnly cookie | F-10: the storefront no longer allows inline code; the portal still allows inline styles |

## Highest residual risks
1. Compromised staff account (no step-up, alerting only for lockouts). 2. Origin reachable bypassing Cloudflare. 3. Unencrypted backups on the same VM. 4. Untested object-level authorisation for every document type.
