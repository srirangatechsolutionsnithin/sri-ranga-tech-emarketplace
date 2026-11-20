# Sri Ranga Tech eMarketplace — completion report (v1.0.17)

Status is taken from the code (routes, migrations, tests), not from what the UI shows. "Tested" says exactly how.

## Workflow status

| # | Workflow | Status | Evidence / gap |
|---|---|---|---|
| 1 | Registration and authentication | Implemented | register, verify-email, login, logout, password reset; argon2id; staff TOTP MFA + backup codes; idle timeout |
| 2 | Account management | Implemented | `GET/PATCH /me`, password change, data export, erasure request |
| 3 | Catalogue and categories | Implemented | `/catalogue`, `/catalogue/:sku`, datasheets; staff price/availability editing |
| 4 | Search and filtering | Implemented | full-text + trigram search on the server; storefront filters |
| 5 | Specifications and comparison | Partial | comparison is client-side in the storefront; no server comparison endpoint |
| 6 | Product configuration | Missing | no server-side configurator (bundles/compatibility rules need business input) |
| 7 | Cart and checkout | Partial by design | cart is client-side and feeds RFQ; orders come from accepted quotations, then Razorpay payment. No self-serve cart-to-order API |
| 8 | RFQ | Implemented | `POST/GET /rfqs`, staff queue |
| 9 | Quotation prepare / approve | Implemented | staff create + send, customer accept/decline, PDF, GST calculated server-side |
| 10 | Order processing and tracking | Implemented | status updates, PO upload, payments (verify + webhook), invoices, credit notes, refunds |
| 11 | Vendors and distributors | **New in 1.0.17** | migration 013, `/admin/vendors*`, admin "Vendors" tab |
| 12 | Admin dashboard and permissions | Implemented; one gap | RBAC `PERMS` map enforced by `need()`. Customer directory added in 1.0.17. Missing: staff user management UI (staff are created with `scripts/create-staff.js`) |
| 13 | Installation and AMC requests | **New in 1.0.17** | ticket `category` (general / installation / amc / warranty), migration 012, shown in portal and admin |
| 14 | Email notifications and records | Implemented | outbox table, transaction/audit records |

Government integrations (GST, DigiLocker, eSign), the hash-chained audit log, encrypted 4-hour log export and consent records were merged earlier and are unchanged. They remain **not production-ready** until API Setu approval, real credentials, a signature verifier and end-to-end testing.

## Changes in 1.0.17
- Admin login: field labels left-aligned (the form is itself `.login`, so the old `.login form` rule never matched).
- Glass refinement (portal + admin CSS only): tab buttons, status pills and theme toggle get blur; press, hover and focus-visible states; reduced-motion respected. Colours, fonts and layout unchanged.
- Migration `012_ticket_category.sql`; `POST /tickets` accepts optional `category` (default `general`, so existing clients keep working); list endpoints return it.
- Migration `013_vendors.sql`; permissions `vendor:read` (super_admin, product_manager, sales_manager, auditor) and `vendor:write` (super_admin, product_manager); routes:
  `GET/POST /admin/vendors`, `GET/PATCH /admin/vendors/:id`, `PUT/DELETE /admin/vendors/:id/products/:sku`. All writes are audited.
- Customer directory (read-only, `customer:read`): `GET /admin/customers?q=&limit=&offset=` and `GET /admin/customers/:id`, an admin "Customers" tab (super_admin, sales_manager, quotation_manager, support_engineer, auditor). GSTINs are masked; no password, MFA or lock fields are selected.
- Tests: `test/ticket-category.test.js`, `test/vendors.test.js`, `test/customers.test.js`.

## Preserved (unchanged)
Branding, colours, typography, light/dark theme, existing API contracts (new fields and routes are additive), migrations 001–011, integrations, logging and compliance modules, user files `*/enhancements.js`, `eslint.config.js`, ZAP workflow.

## Remaining gaps, in priority order
1. Staff management UI (create/disable staff, role changes, MFA reset), audited. Security-sensitive, so it needs a decision on who may grant `super_admin`.
2. Server-side product comparison and configuration (needs product rules from the business).
3. Cart-to-order API if self-serve checkout without a quotation is wanted (business decision: it changes the commercial model).
4. Link vendors to purchase orders / procurement (not requested yet).
5. Production readiness of the government integrations (external: approvals, credentials, signature verifier, end-to-end test).

## Deploy
```
npm run migrate      # applies 012 and 013; rollbacks are in migrations/down/
```
No new environment variables or dependencies.

## Testing report
- Run here: `node --check` on every JS file; 60 tests pass (migrations 001–013 apply on PostgreSQL 16, 012/013 constraints and rollbacks, logging, export, GST, DigiLocker, eSign, HTTP client, integration config).
- Browser: admin login alignment, portal login, vendors screen (write and read-only roles) against a stand-in API under the real admin CSP; no CSP errors.
- **Not run here:** `account`, `admin`, `api`, `credit`, `documents`, `enhancements`, `payments`, `security`, `uploads` suites, `npm audit` and eslint, because `pg`/`argon2`/`express` are not installed in this sandbox. The new routes in `src/app.js` were syntax-checked and their SQL was run against PostgreSQL, but the HTTP handlers themselves have not been exercised. Run `npm ci && npm test` before merging; `security.test.js` should cover the new `/admin/vendors*` and `/admin/customers*` routes (401 anonymous, 403 customer, 403 without CSRF).
