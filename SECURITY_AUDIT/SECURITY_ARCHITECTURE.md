# Security architecture

```
Internet -> Cloudflare (TLS, WAF, rate limiting - to be configured)
         -> GCP firewall (443 from Cloudflare ranges only - recommended, F-11)
         -> nginx (TLS 1.2/1.3, origin certificate, request limits, security headers for proxied paths)
         -> app container (Express, non-root, read-only filesystem where supported)
         -> PostgreSQL (private Docker network, no published port)
mail worker -> outbox table -> SMTP
```

## Layers
- **Edge:** Cloudflare Full (strict) with an Origin Certificate; HSTS enabled at the edge; see `CLOUDFLARE_HARDENING.md`.
- **Host:** installer creates a dedicated user, firewall rules (22 restricted, 80/443), env files mode 600, backups mode 0700.
- **Application:** helmet with CSP (strict on `/admin/`), HSTS 1 y, `frame-ancestors 'none'`, no-store on API, CSRF token per session, opaque cookie sessions with idle and absolute timeouts, central error handler, redacted structured logs, hash-chained audit log.
- **Data:** two DB roles (`emarket_owner` for migrations, `srs_emarket_app` least privilege), immutability triggers on issued documents, parameterised SQL only, sensitive columns sealed with AES-256-GCM where implemented (MFA secrets, integration tokens).
- **Secrets:** environment files only; production config refuses to start with weak or missing secrets, a non-https public URL or test keys where live mode is requested.
- **Supply chain:** lockfile, `npm audit` gate, Semgrep, Gitleaks, plus the new OSV/Trivy/CodeQL/SBOM workflow.

## Trust boundaries
Browser/API, API/database, API/third-party gateways, webhooks into the API, operator shell/VM. Every boundary has validation (zod strict), signature checking (webhooks) or role checks (staff).
