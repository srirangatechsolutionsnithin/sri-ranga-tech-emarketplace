# Sri Ranga Tech Emarket: API (phase 1 backend)

Modular-monolith Node 22 + Express + PostgreSQL 16. The storefront is the separate single-file page; this API is what it will call.

## Run locally
```
cp .env.example .env            # edit values; never commit .env
docker compose up -d db         # or use any PostgreSQL 16
npm ci && npm run migrate && npm run seed
npm run staff -- you@sri-ranga.com super_admin   # prints one-time password and TOTP secret
npm start                       # http://localhost:4000/healthz
```

## Running the tests
Run `npm test` from a **source checkout** (this folder on the server or your laptop), never inside the production `api` container: that image holds only the files the app runs (no tests, docs or deploy files, no dev tooling) and `npm test` stops there with an explanation. The tests also **drop and recreate the public schema of the database they connect to**, so point them at a throwaway database, never the live one (the reset is refused when `NODE_ENV=production`).
```
docker run -d --name emarket-test-db -e POSTGRES_PASSWORD=test -e POSTGRES_DB=emarket_test -p 127.0.0.1:55432:5432 postgres:16
npm ci
DATABASE_URL=postgres://postgres:test@127.0.0.1:55432/emarket_test PAYMENT_WEBHOOK_SECRET=test-webhook-secret-0123456789abcdef npm test
docker rm -f emarket-test-db      # when finished
```
On the production server, if Node 22 is not installed, run the same steps inside a disposable container: `docker run --rm --network host -v "$PWD":/app -w /app -e DATABASE_URL=... node:22 sh -c 'npm ci && npm test'`.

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
| Payments | Razorpay checkout (UPI, cards, net banking on Razorpay's hosted form; no card data touches this server), server-side signature verification, signed and idempotent webhook, amount must match the order, payments ledger. Also a generic signed webhook for other gateways |
| Audit | auth, RFQ, quotation, price, order and payment events in `audit_log` |
| Ops | Dockerfile, compose, CI (tests, npm audit, Semgrep, Gitleaks), health check, migrations |

## Security hardening, live refresh (added in 0.9)
- **Staff sign-in:** each TOTP code works once (replay blocked) and 8 one-time **backup codes** are issued by `npm run staff` (new codes: `npm run staff:codes -- you@sri-ranga.com`). The admin sign-in page has a *Use a backup code instead* switch.
- **Sessions:** idle timeout (2 h customers, 30 min staff); in production the cookie is `__Host-sid`; changing a password (`POST /api/v1/me/password`, Profile tab) signs out other devices; `Permissions-Policy` and `Cache-Control: no-store` on all API responses.
- **Privacy:** `GET /api/v1/me/export` (download my data) and `POST /api/v1/me/erasure-request`.
- **Security tests and report:** `test/security.test.js` (route authorization matrix, headers and cookies, MFA, idle timeout, fuzzing, stored XSS), `npm run lint`, and `docs/SECURITY.md` (evidence, OWASP mapping, open risks). A ZAP baseline script and manual GitHub workflow are included but untested.
- **Live refresh:** `admin/enhancements.js` and `account/enhancements.js` refresh the open list every 20 s (and when the tab regains focus) without a page reload, never while someone is typing, a dialog is open, or an RFQ is open for editing. They are loaded by one extra line in each `index.html` (`<script src="enhancements.js"></script>` after the main script) and change no existing file. They also add the backup-code switch (admin) and a Security & privacy panel on the Profile tab (account).
- Run `npm run migrate` (applies `011_hardening.sql`).

## Uploads and support tickets (added in 0.8)
- **Datasheets:** product managers upload an official PDF per product (admin, Products tab). Customers download it from `GET /api/v1/catalogue/:sku/datasheet`; the catalogue flags `has_datasheet`.
- **Purchase orders:** customers attach PDF/PNG/JPG purchase orders to an order (Orders tab, *Attach PO*, up to 5 per order) with a PO number, which becomes the default PO number on the invoice. Order, finance and super-admin staff can open them in the admin.
- **Support tickets:** customers raise tickets (optionally about an order), reply and attach files; support engineers reply, set status and priority in the admin *Support* tab, and the customer is emailed. Sales managers and auditors can read but not post. A closed ticket accepts no more replies. 10 new tickets per user per hour.
- **Upload security:** type is decided from the file's own bytes (PDF/PNG/JPEG only; a renamed script is rejected), 5 MB limit (`MAX_UPLOAD_BYTES`), names sanitised, stored outside every web root under a random name with no extension and owner-only permissions, always downloaded as an attachment with `nosniff` and a sandbox CSP, access checked per file (owner or the staff permission that matches its purpose), and optional ClamAV scanning (`CLAMD_HOST`; if the scanner is set but unreachable, uploads are refused). Without ClamAV files are stored as `not_scanned`.
- Persist and back up `UPLOAD_DIR` (the production compose file mounts a volume; `backup.sh` archives it when `UPLOAD_SRC` is set). Run `npm run migrate` (applies `006_uploads_tickets.sql`).
- **Checkout completeness:** `npm run check` (also run before `npm test`) lists any required file that is missing or empty.
- Not tested in a real browser: the file-chooser dialogs (the API and the ticket screens are tested).

## Credit notes and refunds (added in 0.7)
Finance (and super admin) open **Orders & invoices**, press **Credit note** next to an invoice, enter the quantity to credit per line and a reason. The server reverses GST proportionally (CGST+SGST or IGST as on the invoice), numbers it `SRTS-CN-YYYYMM-001`, and produces a PDF in the invoice style that references the original invoice. The last credited unit takes the exact remainder, so credits can never exceed the invoice and a full credit equals it. Credit notes are immutable (database trigger), like invoices. Customers see them under **Invoices** in `/account/`.
- **Refund:** press *Refund* on a credit note; the server refunds that amount to the original Razorpay payment. A pending refund row is committed first and the gateway is called second, so a retry cannot double-refund; one active refund per credit note is enforced by the database. The Razorpay webhook (`refund.processed`, `refund.failed`) updates the status, and the order shows *partially refunded* or *refunded*. Enable those two events on the webhook.
- Permissions: `credit_note:write`, `refund:write` (finance manager, super admin); `credit_note:read` for order manager and auditor.
- Run `npm run migrate` (applies `005_credit_notes.sql`).
- Open points: refunds work only for Razorpay payments; a refund left *pending* with no gateway id (server crash between the two steps) needs manual reconciliation in the Razorpay dashboard; GST's 16-character limit applies to credit-note numbers as well as invoices, so ask your accountant.

## Online payment (added in 0.6)
Customers press **Pay now** on an order in `/account/`; the server creates a Razorpay order for the exact order total (rounded to the rupee, equal to the invoice total), Razorpay Checkout opens, and the signed result is verified on the server before the order becomes *paid* and *confirmed*. The Razorpay webhook (`payment.captured`, `order.paid`) does the same if the customer closes the tab early; both paths share one payments ledger, so nothing is counted twice.
- Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; register `https://YOUR-DOMAIN/api/v1/payments/webhook` in the Razorpay dashboard with those events. Without keys the portal says online payment is not enabled.
- Run `npm run migrate` (applies `004_payments.sql`).

## Going live (added in 0.5)
See `docs/DEPLOY.md` for the full guide. `deploy/` holds the nginx snippet (storefront at `/marketplace/`, proxy to `/api/`, `/account/`, `/admin/`, auth rate limit), the production compose file (database, API and mail worker, localhost-only ports), and `backup.sh` / `restore-verify.sh` (tested: backup, gzip check, restore into a scratch database, row-count comparison). The storefront's "Continue in my account" button appears when the page's `emarket-account` meta tag is set to `/account/`, and the portal then imports the storefront's quote list (same domain required).

## Customer portal and email (added in 0.4)
Open `http://localhost:4000/account/`. Customers can create an account, verify their email from a link, reset a forgotten password, edit billing details, **request a quote** (search the catalogue, add items, delivery location, GSTIN, installation), follow **My requests**, **review and accept or decline quotations** (with PDF), see **orders**, and download **invoices**. Staff accounts are redirected to `/admin/`. Same strict CSP and server-side checks as the admin; customers only ever see their own records.
- **Email:** the API queues messages in the `outbox` table; `npm run mail` sends them over SMTP in a branded template (set `SMTP_URL`, `MAIL_FROM`, and `PUBLIC_URL` to your public https address). `npm run mail -- --once` sends one batch. Failed sends are retried up to 5 times and the error is stored. Without `SMTP_URL` nothing is sent and mail stays queued, so verification and reset emails will not reach customers until you configure it. Run the worker as a service (systemd, a second container, or a scheduler).
- **Run steps:** `npm run migrate` (applies `003_mail.sql`), set the env values above, `npm start`, and in a second terminal `npm run mail`.
- **Storefront link-up:** the published storefront page cannot call this API from claude.ai. When you host `sri-ranga-emarket.html` and the API on the same domain (for example `/marketplace` and `/api`), its quote form can post to `/api/v1/rfqs` instead of Formspree; until then its "Send quotation request" button keeps using Formspree, and customers can use `/account/` for the full flow.
- Online payment is still not enabled, and the portal says so.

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
1. **Not built:** connecting the published storefront page to this API (see Customer portal), datasheet and PO uploads, wishlist/compare/saved items on the server, support tickets, content management, WhatsApp, saved configurations, order tracking pages.
2. **Payments:** code is complete and tested against a stand-in Razorpay server, **not against the real Razorpay**. You must complete Razorpay KYC, test with `rzp_test_` keys in staging (including the checkout popup under the portal's CSP), then switch to live keys. Not built: payment receipts/receipt vouchers for advances, part payments, failed-payment retries beyond reopening checkout.
3. **Tax review:** delivery charge SAC is `TBC`; installation and delivery use `EXTRA_GST_BPS` (18%). Vendor list prices do not state tax inclusion, so quotations take the price you enter as ex-GST. Have your CA confirm HSN/SAC and treatment of bundles.
4. **Security gaps:** no TOTP replay protection or backup codes; no malware scanning (uploads not implemented); no DAST (OWASP ZAP) run yet; session/idle policy is fixed at 8 h; email-change and account-deletion flows (DPDP) not built. Run ZAP against staging and record results before launch. This is not an OWASP certification.
5. **Data:** prices and availability come from the SKU master snapshot (retrieved 2026-10-30) and must be refreshed.
6. **Deployment:** serve behind HTTPS reverse proxy at `/marketplace` or a subdomain; set `NODE_ENV=production`, `CORS_ORIGINS`, secrets from a manager; schedule `pg_dump` backups and test a restore.
