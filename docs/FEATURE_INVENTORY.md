# Feature Inventory (Phase 1 discovery)

Snapshot of the source at `552dd56`, 2026-11-25. "Verified" means read in source or exercised by a test run in this session. Statuses and counts come from `migrations/*.sql`. The master prompt's target lists are used as the comparison baseline.

Legend for the last column: **R** = regression risk if changed (L low, M medium, H high).

## A. Existing features

| # | Feature | Frontend | Backend routes (`/api/v1`) | Tables | External | Current behaviour | Known limitations | Proposed improvement | R |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Catalogue and search | `sri-ranga-emarket.html` (`v-products`, `#q` suggestions) | `GET /catalogue`, `GET /catalogue/:sku`, `GET /catalogue/:sku/datasheet` | `products` (full-text + trigram search) | none | 67 seeded records; search by text, section, brand, kind; paging (limit <= 50) | No server-side price filter or sort option; only 40 of 67 records carry a price and the seed notes say tax inclusion is **not stated**; no price-type field (indicative / confirmed / quote required) beyond `quote_only` | Add `price_type` and last-verified date columns (additive migration), expose manufacturer and price filters | M |
| 2 | Product admin | `admin/` Products tab | `PUT /admin/products/:sku`, `POST /admin/products/:sku/datasheet` | `products`, `files` | ClamAV optional | Edit list price, availability, active flag; upload datasheet | No create/delete, no categories/brands/images/spec management | Extend after data-model review | M |
| 3 | Quote basket and RFQ | storefront `v-quote`, portal "Request a quote" | `POST /rfqs`, `GET /rfqs`, `GET /rfqs/:id`, `GET /admin/rfqs` | `rfqs`, `rfq_items` | none | Server validates items; number `rfq-<fy>` sequence | RFQ statuses are only `submitted`, `quoted`, `closed` (master prompt lists 12); no audited status history; no attachments on RFQ; number format differs from the example `SRT-RFQ-2026-00001` | Status model migration with transition log; decide numbering format with owner | H |
| 4 | Quotations | admin RFQs tab, portal Quotations | `POST /admin/rfqs/:id/quotations`, `POST /admin/quotations/:id/send`, `GET /admin/rfqs/:id/quotations`, `GET /quotations`, `GET /quotations/:id`, `GET /quotations/:id/pdf`, `POST /quotations/:id/respond` | `quotations`, `quotation_lines` | pdfkit | Revisions numbered `-R2`, `-R3`; statuses draft/sent/accepted/rejected/superseded/expired; PDF; customer accept/reject | No explicit "revision requested" status; change notes per revision not recorded; PDF content not yet compared against the master prompt checklist | Add change note and customer-response timestamps; verify PDF fields | M |
| 5 | GST maths | n/a | used by quotation and invoice code | n/a | none | Integer paise, half-up rounding, CGST+SGST vs IGST by place of supply, discount spread across lines | Supplier state fixed to `29` in config; `extraGstBps` default 18% for added service lines | Keep; add property tests | H |
| 6 | Orders | portal Orders, admin Orders & invoices | `GET /orders`, `GET /admin/orders`, `PATCH /admin/orders/:id/status`, `POST /orders/:id/po` | `orders`, `order_documents` | none | 6 statuses: pending_payment, confirmed, processing, dispatched, delivered, cancelled | Master prompt lists 16 states incl. procurement, installation; no tracking number or shipping fields found | Additive status/tracking columns; procurement table | H |
| 7 | Payments | portal pay flow (loads Razorpay checkout) | `GET /payments/config`, `POST /orders/:id/pay`, `POST /orders/:id/pay/verify`, `POST /payments/webhook` | `payments`, `payment_events`, `refunds` | Razorpay | Server creates the gateway order, verifies signatures, webhook idempotent by event id | Payment reconciliation against the gateway and retry rules not verified; `payment_events.payload` stores full gateway payloads (gap G-07) | Review only; **no change without approval** | H |
| 8 | Invoices and credit notes | portal Invoices, admin | `POST /admin/orders/:id/invoice`, `GET /invoices(/:id[/pdf])`, `GET/POST /admin/invoices/:id/credit-notes`, `POST /admin/credit-notes/:id/refund`, `GET /credit-notes(/:id/pdf)` | `invoices`, `invoice_lines`, `credit_notes`, `credit_note_lines`, `refunds` | pdfkit | Invoices immutable via DB trigger; sequential numbering by month | E-invoicing / GST portal integration is **not** implemented | Document clearly; do not claim e-invoicing | H |
| 9 | Support tickets | portal Support, admin Support | `POST/GET /tickets`, `GET /tickets/:id`, `POST /tickets/:id/messages`, `POST /tickets/:id/files`, `GET /admin/tickets`, `PATCH /admin/tickets/:id` | `tickets`, `ticket_messages`, `ticket_files` | ClamAV optional | Create, categorise, reply, attach files; statuses open, pending_customer, resolved, closed | Master prompt lists 7 statuses (assigned, in progress, waiting for supplier) | Add statuses additively | M |
| 10 | Customer portal | `account/` tabs: Home, Request a quote, My requests, Quotations, Orders, Invoices, Support, Profile | `/me`, `PATCH /me`, `POST /me/password`, `GET /me/export`, `POST /me/erasure-request` | `users`, `sessions`, `consent_records` | none | Individual customer accounts; data export; erasure request | No organisation entity, multiple contacts or roles; no warranty, AMC, notifications, saved addresses or session list | Organisation model (design first) | H |
| 11 | Admin console | `admin/` tabs: Overview, RFQs & quotations, Orders & invoices, Products, Support, Audit log (filtered by `ROLE_TABS`) | `GET /admin/stats`, `GET /admin/audit`, `GET /admin/customers(/:id)` | `audit_log`, `audit_events` | none | Role-restricted tabs; stats overview | No reports, margin calculator, supplier PO workflow | Reports from real data only | M |
| 12 | Vendors | admin (`vendors.js`) | `GET/POST /admin/vendors`, `GET/PATCH /admin/vendors/:id`, `PUT/DELETE /admin/vendors/:id/products/:sku` | `vendors`, `vendor_products` | none | Vendor profiles and per-product vendor data | Purchase-price handling and visibility rules need a review before any further use | Verify permissions on every vendor route | H |
| 13 | Auth | portal and admin sign-in cards | `/auth/register`, `verify-email`, `login`, `logout`, `password-reset/request|confirm` | `users`, `sessions`, `tokens`, `mfa_backup_codes` | SMTP | See architecture doc section 5 | Fixed 8 h sessions (G-10); lockout can be abused (G-09) | Follow the security review | H |
| 14 | Integrations | portal Verification/Agreements/Privacy tabs | `src/routes/integrations.js` | `business_verifications`, `digilocker_*`, `esign_*`, `agreements`, `signed_documents`, `integration_transactions` | GST, DigiLocker, eSign providers (disabled until configured) | Provider-neutral modules with consent records | Not exercised against live providers | None now | M |
| 15 | Compliance logging | admin Audit log | `GET /admin/audit`, log-export requests | `audit_events` (hash chain), `log_export_requests` | none | Tamper-evident audit, export with manifest | Operator procedures documented in `docs/compliance/` | None now | M |
| 16 | Planning tools | storefront `v-tools`: Network infrastructure builder, Wireless planning assistant, CCTV storage calculator, Server and storage sizing, Firewall selection assistant, Book a free network audit | none (client-side) | none | none | Client-side calculators and an audit request form (Formspree is allowed in the storefront CSP `connect-src`) | Assumptions and "preliminary, not a survey" wording not yet verified tool by tool; no BOM-to-RFQ hand-off checked; audit form posts to a third party | Review each tool's maths against the master prompt lists | L |
| 17 | Legal pages | `legal/*.html` | `GET /legal/:name` | none | none | Six policy pages with consent links | **22 unresolved placeholders** (see section B) | Owner decisions needed | L |
| 18 | Mail | n/a | outbox written inside transactions | `outbox` | SMTP | Verification, reset, quotation-sent, ticket reply, erasure-request mails | Delivery is by a separate script; failure handling and duplicate suppression not verified | Review `scripts/send-mail.js` | M |
| 19 | **Sub-navigation row** (new this session) | all three headers, `subnav.js` | none | none | none | Left-aligned section tabs below the header with arrows at both ends | Verified in headless Chrome at 1440, 820 and 390 px for all three surfaces | n/a | L |

## B. Gaps against the master prompt (nothing below exists in the code today)

- Organisations with several contacts and roles (administrator, purchaser, technical, accounts).
- Warranty records and AMC records. AMC exists only as catalogue service records (`SV-AMC-005`).
- Procurement workflow (supplier PO, supplier SKU, tracking number) and shipping/fulfilment fields.
- Reports (sales, margin, RFQ conversion, GST summary, outstanding payments).
- Margin calculator (internal only).
- SMB network assessment workflow beyond the existing "Book a free network audit" form.
- Notifications centre and AMC reminders.
- SEO assets: the storefront has a title, description and viewport tag only; no canonical, Open Graph, structured data, `robots.txt` or sitemap were found in the repository or the nginx sample.

## C. Content that conflicts with the master prompt (owner decision needed, not changed)

1. The storefront hero chip says "Free first-year AMC" and a catalogue record is titled "Free first-year AMC with installation". The master prompt allows this only where the installation qualifies under a written policy.
2. Prices are vendor-store list prices with tax inclusion unstated; they should be labelled *indicative* until confirmed.
3. Twenty-two legal placeholders (below).

### Legal placeholders reported by `npm run check:legal`

terms: DATE, MARKETPLACE URL, 1.5% per month, 30 days, NAME · privacy: DATE, NAME · refund-cancellation: DATE, confirm with distributors, 24 hours, AMOUNT, 7 days (x2), 5 business days, 30 days · shipping: DATE, "all of India or a list of states", "Bengaluru and nearby areas, confirm", confirm · pricing: DATE, confirm · contact: NAME.

None of these can be filled by engineering; each needs a confirmed business decision.
