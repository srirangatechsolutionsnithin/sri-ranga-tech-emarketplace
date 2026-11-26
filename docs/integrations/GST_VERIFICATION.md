# GST verification (`POST /api/verification/gst`, also under `/api/v1/verification/gst`)

**Status: adapter, configuration, tests and docs complete. Awaiting external approval and credentials. Not live.**

## Behaviour
1. GSTIN format and state-code check locally. A bad format never reaches the provider.
2. Per-user daily cap (`GST_DAILY_LIMIT`) and a duplicate window to stop repeat calls.
3. Provider call through the hardened client. The response is mapped using values from configuration (`GST_ACTIVE_VALUES`).
4. Legal name from the provider is compared with the registered organisation name (normalised, company suffixes ignored). A mismatch gives `REQUIRES_MANUAL_REVIEW`, never `VERIFIED`.
5. Statuses: `VERIFIED`, `PENDING`, `FAILED`, `REQUIRES_MANUAL_REVIEW`, `EXPIRED`, `CANCELLED`. `VERIFIED` is set only when the provider confirmed an active registration and the name matched. Provider outage gives `PENDING`/`FAILED` with a `failure_code`, never a guess.
6. `user_confirmed_at` is the customer's own declaration. It is stored separately and grants no privilege.

## Endpoints
`POST/GET /verification/gst`, `POST /verification/gst/:id/confirm`, staff: `GET /admin/verifications`, `POST /admin/verifications/:id/review` (note of 5+ characters is mandatory; GSTIN shown masked).

## Configuration
`GST_API_*` and `GST_ALLOWED_HOSTS` in `.env.example`. Obtain through an approved GST Suvidha Provider or API Setu. Do not use scraping.

## Audit
Every attempt writes an `integration_transactions` row and audit events (`gst_verification` category). Full GSTIN and provider payloads are not logged; GSTIN is masked.
