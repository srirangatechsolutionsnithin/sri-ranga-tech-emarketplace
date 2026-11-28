# Attack surface and API inventory

Generated from the route declarations in `src/app.js` and `src/routes/integrations.js` at the commit this branch is based on (`63afddb`) plus the routes this branch adds in `src/storefront.js`. It lists what the code declares; it is not the result of probing a running server. Regenerate it when routes change.

## Summary

- 101 routes declared in `src/app.js` and `src/routes/integrations.js`, plus 4 static-page routes from `src/storefront.js`. **19 are reachable without signing in** (15 API/callback routes and the 4 static ones); the other 86 need a session.
- Every `/api/v1/admin/*` route is guarded by `need(<permission>)` or the `staff` guard; none relies on a check inside the handler alone.
- Unsafe methods from a signed-in browser also need the per-session CSRF token (middleware before all routes). The public POSTs below are exempt because they run before a session exists or are authenticated by a signature.
- `/api/*` responses carry `Cache-Control: no-store`; the global limiter allows 300 requests/minute/IP and the auth limiters 10 per 15 minutes/IP each (one bucket for sign-up and verification, one for login, one for password reset, one for password change since F-13).

## Public (no session)

| Method | Path | Notes |
|---|---|---|
| GET | `/healthz` | database ping; nginx restricts it to localhost |
| POST | `/api/v1/payments/webhook` | HMAC signature on the raw body, idempotent by event id |
| GET | `/robots.txt` | static |
| GET | `/.well-known/security.txt` | static, RFC 9116 |
| GET | `/legal/:name` | six allow-listed pages |
| GET | `/ , /marketplace , /marketplace/` | storefront page |
| GET | `/healthz` |  |
| POST | `/api/v1/auth/register` | auth limiter, non-enumerating response |
| POST | `/api/v1/auth/verify-email` | auth limiter, single-use hashed token |
| POST | `/api/v1/auth/login` | auth limiter, lockout, generic failure, staff MFA |
| POST | `/api/v1/auth/password-reset/request` | auth limiter, non-enumerating |
| POST | `/api/v1/auth/password-reset/confirm` | auth limiter, single-use 30 min token, revokes all sessions |
| GET | `/api/v1/catalogue` | allow-listed columns, validated query, limit ≤ 50 |
| GET | `/api/v1/catalogue/:sku` | allow-listed columns |
| GET | `/api/v1/payments/config` | public key id only |
| GET | `/api/v1/catalogue/:sku/datasheet` | file served with sniffed type |
| POST | `/api/v1/esign/callback` | raw body, provider signature |
| GET | `/api/v1/digilocker/availability` | status flag |
| POST | `/api/v1/digilocker/login/start` | redirect start |
| GET | `/api/v1/digilocker/callback` | state-checked callback |

## Signed in

| Method | Path | Access rule |
|---|---|---|
| POST | `/api/v1/auth/logout` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/me/password` | Signed-in user, auth rate limit |
| GET | `/api/v1/me/export` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/me/erasure-request` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/me` | Signed-in user; ownership or permission checked in the handler |
| PUT | `/api/v1/admin/products/:sku` | Staff permission product:write |
| GET | `/api/v1/admin/customers` | Staff permission customer:read |
| GET | `/api/v1/admin/customers/:id` | Staff permission customer:read |
| GET | `/api/v1/admin/vendors` | Staff permission vendor:read |
| POST | `/api/v1/admin/vendors` | Staff permission vendor:write |
| GET | `/api/v1/admin/vendors/:id` | Staff permission vendor:read |
| PATCH | `/api/v1/admin/vendors/:id` | Staff permission vendor:write |
| PUT | `/api/v1/admin/vendors/:id/products/:sku` | Staff permission vendor:write |
| DELETE | `/api/v1/admin/vendors/:id/products/:sku` | Staff permission vendor:write |
| POST | `/api/v1/rfqs` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/rfqs` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/rfqs/:id` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/admin/rfqs` | Staff permission rfq:read |
| POST | `/api/v1/admin/rfqs/:id/quotations` | Staff permission quotation:write |
| POST | `/api/v1/admin/quotations/:id/send` | Staff permission quotation:write |
| GET | `/api/v1/quotations/:id` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/quotations/:id/respond` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/quotations` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/orders` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/admin/orders` | Staff permission order:read |
| POST | `/api/v1/orders/:id/pay` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/orders/:id/pay/verify` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/admin/products/:sku/datasheet` | Staff permission product:write |
| POST | `/api/v1/orders/:id/po` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/files/:id` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/tickets` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/tickets` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/admin/tickets` | Staff permission ticket:read |
| GET | `/api/v1/tickets/:id` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/tickets/:id/files` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/tickets/:id/messages` | Signed-in user; ownership or permission checked in the handler |
| PATCH | `/api/v1/admin/tickets/:id` | Staff permission ticket:write |
| GET | `/api/v1/admin/invoices/:id/credit-notes` | Staff permission credit_note:read |
| POST | `/api/v1/admin/invoices/:id/credit-notes` | Staff permission credit_note:write |
| POST | `/api/v1/admin/credit-notes/:id/refund` | Staff permission refund:write |
| GET | `/api/v1/credit-notes` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/credit-notes/:id/pdf` | Signed-in user; ownership or permission checked in the handler |
| PATCH | `/api/v1/admin/orders/:id/status` | Staff permission order:write |
| GET | `/api/v1/admin/audit` | Staff permission audit:read |
| GET | `/api/v1/admin/stats` | Any staff role (not customers) via the `staff` guard |
| GET | `/api/v1/admin/rfqs/:id/quotations` | Staff permission quotation:read |
| PATCH | `/api/v1/me` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/quotations/:id/pdf` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/admin/orders/:id/invoice` | Staff permission invoice:write |
| GET | `/api/v1/invoices` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/invoices/:id` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/invoices/:id/pdf` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/auth/session` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/integrations/status` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/consents` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/consents` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/consents/:purpose/withdraw` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/verification/gst` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/verification/gst` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/verification/gst/:id/confirm` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/admin/verifications` | Staff permission verification:read |
| POST | `/api/v1/admin/verifications/:id/review` | Staff permission verification:write |
| POST | `/api/v1/digilocker/link/start` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/digilocker/documents/start` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/digilocker/status` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/digilocker/transactions/:id` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/agreements` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/agreements/:id/document` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/agreements/:id/sign` | Signed-in user; ownership or permission checked in the handler |
| GET | `/api/v1/esign/requests/:id` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/esign/requests/:id/cancel` | Signed-in user; ownership or permission checked in the handler |
| POST | `/api/v1/admin/agreements` | Staff permission agreement:write |
| GET | `/api/v1/admin/customers/lookup` | Staff permission customer:read |
| GET | `/api/v1/admin/esign/review` | Staff permission agreement:write |
| POST | `/api/v1/admin/esign/requests/:id/review` | Staff permission agreement:write |
| GET | `/api/v1/admin/audit/events` | Staff permission audit:read |
| GET | `/api/v1/admin/audit/verify` | Staff permission audit:read |
| POST | `/api/v1/admin/log-requests` | Staff permission audit:export |
| GET | `/api/v1/admin/log-requests` | Staff permission audit:export |
| POST | `/api/v1/admin/log-requests/:id/${name}` | Staff permission audit:export |
| POST | `/api/v1/admin/log-requests/:id/deliver` | Staff permission audit:export |
| POST | `/api/v1/admin/log-requests/:id/reject` | Staff permission audit:export |
| GET | `/api/v1/admin/log-requests/:id` | Staff permission audit:export |
| GET | `/api/v1/admin/log-requests/:id/files/:name` | Staff permission audit:export |
| GET | `/api/v1/admin/compliance/decisions` | Staff permission compliance:read |
| GET | `/api/v1/admin/compliance/summary` | Staff permission compliance:read |

## What was not enumerated

Static files under `/admin/` and `/account/` (served with their own CSP, `no-store`), nginx locations, and the Razorpay/GST/DigiLocker/eSign provider endpoints that the server calls outbound. See `SECURITY_ARCHITECTURE.md` for the outbound allow-list.

## Addendum: routes added after the baseline (reviewed 27 Nov 2026 by reading `src/app.js` on `main` at `8121031`)

| Method and path | Guard | Notes from the code |
|---|---|---|
| `POST /api/v1/auth/reauth` | signed in + own limiter (30 per 15 min/IP) | password re-entry for step-up; failures count toward the 5-failure lockout and are audited |
| `GET`, `PUT /api/v1/basket` | signed in | one row per user (`user_id = req.user.id`); body validated (`basketZ`), at most 50 lines, SKUs checked against active products |
| `PATCH /api/v1/admin/rfqs/:id/status` | `need('quotation:write')` | enum of known statuses, allowed-transition table, row lock, audited |
| `GET /api/v1/admin/rfqs/:id/quotations` | `need('quotation:read')` | UUID checked |
| `GET /api/v1/orders/:id` | signed in | owner, or staff with `order:read`; anyone else gets 404; customers see statuses and times only, staff also see actor and notes |
| `PATCH /api/v1/admin/orders/:id/tracking` | `need('order:write')` | strict schema (carrier, tracking number pattern, dates), row lock, audited |
| `PATCH /api/v1/admin/orders/:id/status` | `need('order:write')` | extended: note and tracking fields; history written by a database trigger |
| `POST .../credit-notes`, `POST .../credit-notes/:id/refund` | `need(...)` + `stepUp` | password confirmed within 5 minutes when step-up is on |

None of these is public. Status: PARTIAL (read, not tested live; their integration tests run in CI only).

### Procurement routes (added by PR #31, reviewed 27 Nov 2026)

| Method and path | Guard | Notes from the code |
|---|---|---|
| `GET /api/v1/admin/orders/:id/procurement` | `need('procurement:read')` | UUID checked; vendor list only returned to roles that can write |
| `POST /api/v1/admin/orders/:id/procurement` | `need('procurement:write')` | strict schema; column names come from a fixed list, values are bound parameters; order row locked; refused for cancelled orders; audited |
| `PATCH /api/v1/admin/procurement/:id` | `need('procurement:write')` | strict, non-empty body; same fixed column list; audited |

Supplier names, purchase costs and PO references live in `order_procurement`, which no customer-facing query reads (checked by searching `src/` for the table name; the PR also adds a leak test that needs the database). Roles: `order_manager` read and write; `finance_manager` and `auditor` read. Status: PARTIAL (code read, migration 020 applied and rolled back on PostgreSQL 16, tests not run here).

### Margin and report routes (added by PR #32, reviewed 27 Nov 2026)

| Method and path | Guard | Notes from the code |
|---|---|---|
| `POST /api/v1/admin/margin/calculate` | `need('margin:read')` | strict schema, integer paise with upper bounds; pure calculation, no database access |
| `GET /api/v1/admin/orders/:id/margin` | `need('margin:read')` | UUID checked; reads revenue and recorded procurement costs |
| `GET /api/v1/admin/reports` | `need('report:read')` | dates validated, range limited to 366 days, all values bound parameters; the margin block is added only when the caller also has `margin:read` |

Roles: `margin:read` is `finance_manager` and `super_admin`; `report:read` is also given to `order_manager` and `auditor`, who therefore see sales, outstanding and GST totals but not margin or purchase costs. Whether order managers should see GST and outstanding totals is a business decision, recorded here so it is deliberate. Status: PARTIAL (code read; tests not run here).

### SEO routes (PR #34, reviewed by reading `src/seo.js`, `src/storefront.js`, `src/app.js` on `main` at `10c8eb0`)
| Route | Auth | Finding |
|---|---|---|
| `GET /sitemap.xml` | none | Public by design. Base URL comes from `PUBLIC_URL`, not the request `Host`, so no host-header injection into the output. Lists public catalogue pages only. |
| `GET /assets/logo.png` | none | Static asset. |
| `X-Robots-Tag: noindex` | n/a | Set on `/api`, `/admin`, `/account`. Hint only, not an access control. |
| Storefront meta/JSON-LD | n/a | Attributes escaped; JSON-LD escapes `<`. No vulnerability found by reading. Status PARTIAL (not exercised against a running server). |

### Warranty and AMC routes (PR #39, reviewed 28 Nov 2026 by reading `src/app.js`, `migrations/021_warranty_amc.sql` on `main` at `93b5333`)
| Route | Auth | Finding |
|---|---|---|
| `GET/POST /admin/service/warranties`, `PATCH .../warranties/:id` | `service:read` / `service:write` | zod `.strict()` bodies, UUID check on `:id`, parameterised SQL (dynamic column lists come from fixed allow-lists or from the validated key set). Writes are audited (`warranty.create`, `warranty.update`). |
| `GET/POST /admin/service/amc`, `GET/PATCH .../amc/:id`, `POST .../amc/:id/devices`, `POST .../amc/:id/visits`, `PATCH /admin/service/visits/:id` | `service:read` / `service:write` | Same validation pattern, row locks (`FOR UPDATE`) on writes, audited. The free-first-year rule is enforced in the route and again by DB constraints (`amc_free_requires_end_to_end`, one free plan per order). |
| `GET /warranties`, `GET /amc`, `GET /amc/:id` | any signed-in user | Every query filters by `user_id = session user`; another customer's id returns 404. Staff identities, `internal_note` and `claim_note` are not selected. |
| `GET /admin/reports` (service block) and `GET /admin/stats` | `report:read` / any staff | Adds AMC renewals due in 60 days to the report, and open-AMC counts to the stats; no customer data beyond name and AMC number. |

Roles: `service:read` is held by sales_manager, order_manager, support_engineer, finance_manager and auditor; `service:write` by support_engineer and super_admin (`*`). Customer lists in staff views expose customer email to those read roles.

Verification: migrations 001 to 021 apply in order on PostgreSQL 16 and 021 re-runs cleanly (checked locally); the DB rejected a free-first-year AMC without an order, confirming the constraint. `test/warranty-amc.test.js` needs PostgreSQL and the Express server and was **not run** here (CI only). Cross-customer isolation on `/amc/:id` is therefore PARTIAL (read by code, not exercised).

### Ticket workflow and price classification (PRs #42 and #43, reviewed 28 Nov 2026 by reading `src/app.js` and migrations 022, 023 on `main` at `14b62bc`)
| Area | Auth | Finding |
|---|---|---|
| `GET /admin/tickets` (new `status`, `assigned` filters), `GET /admin/ticket-assignees` | `ticket:read` | Filters are zod enums with `.strict()`, bound as parameters. The assignee list returns staff id and email only, to staff who already see tickets. |
| `PATCH /admin/tickets/:id` (status, priority, `assigned_to`) | `ticket:write` | Row-locked. The assignee must be an active user whose role has `ticket:write` (else 400). A closed ticket cannot be reopened (409). Audited with the changed fields. Customer replies reopen only `pending_customer` or `resolved` tickets, not `assigned` or `in_progress` ones. |
| `GET /catalogue` (new `price_type`, `price_min`, `price_max`, `sort`) | public | All values are enums or bounded integers and go in as `$n` placeholders; sort is a fixed allow-list; the relevance-order parameters are added only when that sort is used. Response adds `price_type` and `price_verified_on` only; no cost or margin. |
| `PUT /admin/products/:sku` (`price_type`, `price_verified_on`) | `product:write` | An indicative price needs a number and other types must have none (400). Migration 023 also enforces this in the database. |

Verification: migrations 001 to 023 apply in order on PostgreSQL 16. In the database, an insert with a price becomes `indicative`, one without a price asked as `indicative` becomes `quote_required`, and a conflicting `price_type` is corrected by the trigger. `test/ticket-workflow.test.js` and `test/price-classification.test.js` need PostgreSQL and Express and were **not run** here (CI only), so route behaviour is PARTIAL (read, not exercised).
