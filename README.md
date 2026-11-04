# Sri Ranga Tech eMarket: API (phase 1 backend)

Modular-monolith Node 22 + Express + PostgreSQL 16. The storefront is the separate single-file page; this API is what it will call.

## Run locally
```
cp .env.example .env            # edit values; never commit .env
docker compose up -d db         # or use any PostgreSQL 16
npm ci && npm run migrate && npm run seed
npm run staff -- you@sri-ranga.com super_admin   # prints one-time password and TOTP secret
npm start                       # http://localhost:4000/healthz
DATABASE_URL=postgres://.../emarket_test npm test   # WARNING: resets the public schema of that database
```

## Implemented (all covered by `npm test`, 17 passing)
| Area | What exists |
|---|---|
| Catalogue | 67 products + 22 services imported from the SKU masters; full-text + trigram (typo-tolerant) search; HSN/SAC and GST bps per SKU; quote-only when no price |
| Auth | argon2id, password policy, email verification, single-use expiring reset tokens (30 min) that revoke sessions, 5-failure lockout (15 min), per-IP auth rate limit, opaque session cookie (HttpOnly, SameSite=Lax, Secure in prod, only SHA-256 stored), CSRF token, TOTP MFA required for every staff role |
| RBAC | 8 staff roles + customer, checked server-side per route (`src/security.js`) |
| Isolation | customer RFQs/quotations/orders always filtered by owner; other users get 404 |
| RFQ | multi-item, GSTIN validation, place of supply from GSTIN state code |
| Quotations | server-side GST in integer paise (`src/gst.js`): CGST+SGST vs IGST, proportional discount, installation and delivery lines, revisions (`-R2`), FY numbering, draft/send/accept/reject/supersede/expiry, audit trail. Client cannot set tax rates or HSN |
| Orders | created from accepted quotation; guarded status transitions |
| Payments | provider-neutral webhook: HMAC-SHA256 on raw body, idempotent by event id, amount must match the order. Gateway order creation is not implemented |
| Audit | auth, RFQ, quotation, price, order and payment events in `audit_log` |
| Ops | Dockerfile, compose, CI (tests, npm audit, Semgrep, Gitleaks), health check, migrations |

## Admin dashboard (added in 0.3)
Open `http://localhost:4000/admin/` after `npm start`. It is served by the API itself (same origin, strict CSP with no inline scripts) and signs in with email, password and authenticator code.
- Tabs follow the staff role (the server still enforces every permission): **Overview** (live counts), **RFQs & quotations** (open an RFQ, enter unit prices, create a draft quotation with GST calculated on the server, send it, open the PDF), **Orders & invoices** (advance status, issue the tax invoice, open the PDF), **Products** (edit list price, quote-only flag, availability), **Audit log**.
- Over HTTPS in production the session cookie is `Secure`; do not expose `/admin` on plain HTTP.
- Tested with API tests and a jsdom run of the real sign-in, RFQ and quotation flow. Not yet checked in real browsers or on phones.

## Documents (added in 0.2)
Quotation and tax-invoice PDFs follow `SRTS_Quotation_Template_v01_MASTER.docx` and `SRTS_Invoice_Calculator_v01_MASTER.xlsx` (Sri Ranga palette, Caladea/Carlito fonts bundled in `assets/fonts`, logo in `assets/logo.png`).
- **Quotation PDF** (`GET /quotations/:id/pdf`): A. Hardware, B. Services, C. Summary with CGST/SGST or IGST by slab, amount in words, D. What is included, E. Commercial terms, F. Acceptance. Number format `SRTS-QTN-YYYYMM-001` (revisions `-R2`); counter resets each month. Draft quotations are visible to staff only.
- **Tax invoice** (`POST /admin/orders/:id/invoice`, `GET /invoices`, `/invoices/:id`, `/invoices/:id/pdf`): issued by Sri Ranga Tech Solutions; number `SRTS-INV-YYYYMM-001` (counter resets each month; see the 16-character GST note below); rounds off to the rupee; GST summary by slab; bank details and terms. One invoice per order. Issued invoices are immutable (database trigger).
- Staff need `invoice:write` (finance manager, super admin) to issue; customers can only open their own.
- Profile fields used on documents: `PATCH /me` (`full_name`, `billing_address`, `billing_state`, `billing_pincode`).
- Run `npm run migrate` to apply `002_documents.sql`.
- Both documents are issued by Sri Ranga Tech Solutions (+91 81477 19129, nithin@sri-ranga.com). Bank details (Union Bank of India) appear on invoices only; edit `src/documents/issuer.js` to change them.
- **GST invoice number length:** GST Rule 46 allows at most 16 characters. `SRTS-INV-202611-001` is 19. Ask your CA; a compliant alternative is `SRTS-202611-001` (15). Change the one line in `src/app.js` that builds `number` for invoices. Batch, Mfg. and Exp. date columns are kept from the template and printed blank. Kannada text is not supported by the bundled fonts. Order `total_paise` is the unrounded quotation total while the invoice total is rounded to the rupee; reconcile payments against the invoice once checkout exists.

## API (`/api/v1`)
`POST auth/register | auth/verify-email | auth/login | auth/logout | auth/password-reset/request | auth/password-reset/confirm` · `GET me` · `GET catalogue[?q,section,brand,kind,limit,offset]`, `GET catalogue/:sku` · `POST rfqs`, `GET rfqs`, `GET rfqs/:id` · `GET quotations/:id`, `POST quotations/:id/respond` · `GET orders` · `payments/webhook` (signed)
Staff: `GET admin/rfqs` · `POST admin/rfqs/:id/quotations` · `POST admin/quotations/:id/send` · `GET admin/orders`, `PATCH admin/orders/:id/status` · `PUT admin/products/:sku` · `GET admin/audit`

## Known limitations and open items (not production-ready yet)
1. **Not built:** customer web UI wiring, credit notes, refunds, datasheet and PO uploads, wishlist/compare/saved items on the server, support tickets, content management, WhatsApp, real email delivery (`outbox` table stands in for SMTP/SES), saved configurations, order tracking pages.
2. **Payments:** needs merchant onboarding with Razorpay or similar, plus order creation and checkout. Webhook verification is done.
3. **Tax review:** delivery charge SAC is `TBC`; installation and delivery use `EXTRA_GST_BPS` (18%). Vendor list prices do not state tax inclusion, so quotations take the price you enter as ex-GST. Have your CA confirm HSN/SAC and treatment of bundles.
4. **Security gaps:** no TOTP replay protection or backup codes; no malware scanning (uploads not implemented); no DAST (OWASP ZAP) run yet; session/idle policy is fixed at 8 h; email-change and account-deletion flows (DPDP) not built. Run ZAP against staging and record results before launch. This is not an OWASP certification.
5. **Data:** prices and availability come from the SKU master snapshot (retrieved 2026-10-30) and must be refreshed.
6. **Deployment:** serve behind HTTPS reverse proxy at `/marketplace` or a subdomain; set `NODE_ENV=production`, `CORS_ORIGINS`, secrets from a manager; schedule `pg_dump` backups and test a restore.
