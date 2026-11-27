# Cloudflare hardening (recommendations, not applied)

The live `sri-ranga.com` zone is in a different Cloudflare account from the one reachable in this audit, so **nothing was inspected or changed**. These are recommendations for the zone owner. Do not change nameservers; preserve all existing records; add only `A emarket -> <VM IP>` (proxied).

| Setting | Recommendation |
|---|---|
| SSL/TLS mode | Full (strict) with a Cloudflare Origin Certificate on nginx |
| Min TLS | 1.2; enable TLS 1.3; Always Use HTTPS; Automatic HTTPS Rewrites |
| HSTS | Enable at edge (6 months to start, then 1 year; no preload until all subdomains are HTTPS) |
| Origin lock | Either `CLOUDFLARE_ONLY=1` with `install.sh --configure-ufw` (installer), or a GCP firewall rule: allow 80/443 only from Cloudflare IP ranges (current list at cloudflare.com/ips); keep 22 restricted to the admin IP. Optionally Authenticated Origin Pulls (mTLS) |
| WAF | Managed ruleset on; OWASP core ruleset in log mode first, then block |
| Rate limiting | `/api/v1/auth/*` and `/api/v1/*/public*`: e.g. 10 requests/min/IP; challenge on excess |
| Bot protection | Bot Fight Mode; Turnstile on registration and public RFQ forms if abuse appears |
| Cache | Cache static assets only; bypass `/api/*`, `/admin/*`, `/account/*` |
| Access | Optional Cloudflare Access in front of `/admin/*` for staff (adds a second factor before the app) |
| DNSSEC / CAA | Enable DNSSEC if the registrar supports it; add a CAA record for the chosen CA |
| Email auth | SPF, DKIM, DMARC for the sending domain (policy `p=none` then tighten) |
| Logging | Enable security events; review weekly |

Verification after enabling (staging first): `curl -I` shows HSTS and the expected headers; direct hit on the VM IP:443 is refused or times out; WAF test strings are blocked only in the intended paths.
