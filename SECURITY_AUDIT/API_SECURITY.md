# API security

101 routes inventoried in `ATTACK_SURFACE.md`. Findings are from code reading.

- **Validation:** zod `.strict()` schemas reject unknown fields (mass-assignment protection); ids validated as UUID/int; pagination bounded.
- **AuthN/Z:** every non-public route sits behind `auth`/`staff` and `need(perm)`; ownership enforced in SQL. Public allow-list is asserted by `test/security.test.js` (route matrix) and now includes `robots.txt` and `security.txt`.
- **CSRF and CORS:** same-origin only, no permissive CORS; CSRF token for session-cookie requests.
- **Rate limiting:** per-route limiters on login, registration, reset, OTP, public RFQ and uploads; nginx adds coarse limits. F-13: auth endpoints share a limiter bucket (low).
- **Responses:** `no-store`, generic errors, request id header; no stack traces.
- **Webhooks:** raw body captured before JSON parsing, HMAC compared in constant time, duplicate event ids ignored.
- **Outbound:** integrations call fixed hosts through `src/integrations/http.js` with timeouts; no user-supplied URLs fetched (SSRF not applicable by construction, not dynamically tested).
- **Not tested:** fuzzing, oversized/deeply nested JSON, HTTP method tampering, GraphQL (none exists), rate-limit thresholds on a live instance. A ZAP baseline workflow exists (`zap-baseline.yml`) but its results were not available here.
