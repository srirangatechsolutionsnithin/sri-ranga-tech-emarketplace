# Project Architecture (Phase 1 discovery)

Status: discovery snapshot taken on 2026-11-25 from the checked-out source (`552dd56`). It **extends** `docs/architecture/EXISTING_ARCHITECTURE_AUDIT.md` (an earlier audit, kept unchanged) and `docs/architecture/INTEGRATION_ARCHITECTURE.md`. Where the two disagree, this file reflects the current source. No secret values are recorded here.

## 1. Stack (verified in source)

| Area | Finding |
|---|---|
| Runtime / language | Node.js >= 20 (Docker and CI use 22), JavaScript ES modules (`"type":"module"`) |
| Backend | Express 4.21 in `src/app.js` (665 lines) with `createApp()`; `src/server.js` starts it. Extra modules: `src/routes/integrations.js`, `src/integrations/*`, `src/compliance/*`, `src/logging/*`, `src/documents/*` |
| Validation | `zod` 4 (`.strict()` on most bodies) |
| Database | PostgreSQL 16, `pg` Pool (max 10), raw parameterised SQL, no ORM, `tx(fn)` helper |
| Migrations | `migrations/001..013_*.sql`, applied in order by `scripts/migrate.js` (each in a transaction, tracked in `schema_migrations`). Down scripts exist for 007-010, 012, 013 only. `migrate({reset:true})` drops the public schema; it is intended for tests and refuses to run when `NODE_ENV=production` (verified in `scripts/migrate.js`) |
| Frontend | Three framework-free static surfaces sharing one design system (CSS variables): storefront `sri-ranga-emarket.html` (single page, hash routing, inline CSS and JS), customer portal `account/`, staff console `admin/` |
| Money | Integer paise, GST rates in basis points (`src/gst.js`); intra/inter-state split by place of supply vs supplier state 29 |
| Documents | `pdfkit` quotations, invoices (immutable via DB trigger), credit notes |
| Payments | Razorpay (optional) plus generic HMAC webhook, idempotent by event id (`payment_events`) |
| Mail | `outbox` table, sent by `scripts/send-mail.js` (nodemailer/SMTP) |
| Integrations | GST verification, DigiLocker, eSign, hash-chained `audit_events`, log export. Providers stay disabled until configured (see `docs/integrations/`) |
| Packages | argon2, cookie-parser, dotenv, express, express-rate-limit, helmet, nodemailer, pdfkit, pg, zod. `npm audit`: 0 vulnerabilities on 2026-11-25 |

## 2. Surfaces and how they are served

| Surface | Path | Files | Served by | CSP |
|---|---|---|---|---|
| Storefront | `/`, `/marketplace/` | `sri-ranga-emarket.html` | nginx in production; Express also serves it (`src/storefront.js`) | `script-src 'self'; style-src 'self'` (script and style in `assets/store/*`; no inline code) |
| Customer portal | `/account/` | `index.html`, `account.css/js`, `trust.js`, `enhancements.js`, `subnav.js` | Express static | `script-src 'self' https://checkout.razorpay.com`; inline styles allowed |
| Admin console | `/admin/` | `index.html`, `admin.css/js`, `trust.js`, `vendors.js`, `customers.js`, `enhancements.js`, `subnav.js` | Express static | `script-src 'self'`, **no inline script or style** |
| Legal pages | `/legal/{terms,privacy,refund-cancellation,shipping,pricing,contact}` | `legal/*.html` | Express | `default-src 'none'; style-src 'self' 'unsafe-inline'` |
| API | `/api/v1/*` | `src/app.js` | Express | `Cache-Control: no-store` |

Constraint that shapes all UI work: admin pages cannot use inline scripts or `style=""` attributes, so behaviour goes in external files and styling in classes.

## 3. Design system (as found)

All three surfaces carry the same token block (`:root` / `[data-theme=light|dark]`) and fonts. These are the brand values to preserve:

- Fonts: **Playfair Display** (serif, headings/brand) and **DM Sans** (sans, UI), loaded from Google Fonts; Caladea/Carlito TTFs in `assets/fonts` are for PDF output.
- Brand colours: saffron `#D4811A`, saffron-light `#E8A040`, saffron-deep `#9E5C10`, cream `#F5E6C0`, green `#4A7C3F` / `#6AAB5E`, brown-900/800/700 `#1C130A` / `#241A0E` / `#2E2010`.
- Light theme background `#FFF8EA`; dark theme `#1F150A`. Glass surfaces, saffron glow, rounded pill controls.
- Tokens: spacing `--sp-*`, radii `--r-*`, shadows `--sh-*`, `--tr` transition, `--gutter`, `--maxw`, `--hdr-h`.

The token block is **duplicated** in three files (storefront, `account.css`, `admin.css`). Consolidating it is a roadmap item, not done yet, because the admin CSP forbids inline CSS but allows a shared stylesheet from `'self'`.

## 4. Header and navigation (changed in this session)

Each surface now has a sticky header made of two rows: brand/search/account controls, then a left-aligned **sub-navigation row** with a scroll arrow at each end. Account and admin fill `#nav` from JavaScript after sign-in; `subnav.js` (identical in both folders) keeps the arrows in sync using a `MutationObserver`. The storefront has the same logic inline. Arrows use `aria-disabled` rather than `disabled` so keyboard focus is never lost at either end. The tabs still work if the script fails.

## 5. Authentication and authorisation (from existing audit, spot-checked)

Opaque session cookie (only its SHA-256 stored, 8 h life), per-session CSRF token, argon2id, 5-failure lockout, mandatory TOTP for all non-customer roles plus backup codes (`mfa_backup_codes`), role map `PERMS` in `src/security.js`, object-level checks that return 404 for foreign ids. Roles: customer, super_admin, product_manager, sales_manager, quotation_manager, order_manager, support_engineer, finance_manager, auditor.

## 6. Data model (35 tables across 13 migrations)

users, sessions, tokens, outbox, products, counters, rfqs, rfq_items, quotations, quotation_lines, orders, payments, payment_events, refunds, invoices, invoice_lines, credit_notes, credit_note_lines, files, order_documents, tickets, ticket_messages, ticket_files, audit_log, audit_events, log_export_requests, integration_transactions, business_verifications, consent_records, digilocker_transactions, digilocker_links, digital_documents, agreements, esign_requests, esign_callbacks, signed_documents, mfa_backup_codes, vendors, vendor_products.

Document numbering uses the `counters` table: `rfq-<fy>`, `qtn-<YYYYMM>` (revisions suffixed `-R2`, `-R3`), `tkt-`, `cn-`, `inv-`.

## 7. Delivery and operations

- CI: none. Releases are pushed manually; there are no GitHub Actions workflows. Run `npm test` and `npm run check` locally before pushing. `.github/dependabot.yml` still opens dependency-update PRs.
- Docker: `node:22-slim`, non-root; the container runs `migrate` then `server` at start-up. `docker-compose.yml` for development, `deploy/docker-compose.prod.yml`, `deploy/nginx-marketplace.conf`, `deploy/backup.sh`, `deploy/restore-verify.sh`.
- Health: `GET /healthz` (runs `SELECT 1`).
- Tests: 27 `*.test.js` files under `test/` using `node:test`; integration tests boot the real app against real Postgres and use jsdom to drive the real pages.

## 8. Not determined in this discovery

Production hosting details, DNS, TLS configuration, live backup status, the production database contents, and Cloudflare configuration were not accessible from the sandbox and are **not assessed**.
