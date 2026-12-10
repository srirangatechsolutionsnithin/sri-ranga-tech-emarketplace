# Feature Inventory (Phase 1 discovery)

Snapshot of the source at `552dd56`, 2026-11-25. "Verified" means read in source or exercised by a test run in this session. Statuses and counts come from `migrations/*.sql`. The master prompt's target lists are used as the comparison baseline.

Legend for the last column: **R** = regression risk if changed (L low, M medium, H high).

## A. Existing features

| # | Feature | Frontend | Backend routes (`/api/v1`) | Tables | External | Current behaviour | Known limitations | Proposed improvement | R |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Catalogue and search | `sri-ranga-emarket.html` (`v-products`, `#q` suggestions) | `GET /catalogue`, `GET /catalogue/:sku`, `GET /catalogue/:sku/datasheet` | `products` (full-text + trigram search) | none | 67 seeded records; search by text, section, brand, kind; paging (limit <= 50) | The storefront has category, brand and price filters, but they run client-side (the API takes only text, section, brand and kind); only 40 of 67 records carry a price and the seed notes say tax inclusion is **not stated**; no price-type field (indicative / confirmed / quote required) beyond `quote_only` | Add `price_type` and last-verified date columns (additive migration), expose manufacturer and price filters | M |
| 2 | Product admin | `admin/` Products tab | `PUT /admin/products/:sku`, `POST /admin/products/:sku/datasheet` | `products`, `files` | ClamAV optional | Edit list price, availability, active flag; upload datasheet | No create/delete, no categories/brands/images/spec management | Extend after data-model review | M |
| 3 | Quote basket and RFQ | storefront `v-quote`, portal "Request a quote" | `POST /rfqs`, `GET /rfqs`, `GET /rfqs/:id`, `GET /admin/rfqs` | `rfqs`, `rfq_items` | none | Server validates items; number format `SRTS-RFQ-<year>-<5 digits>` for new RFQs (older RFQs keep `SRTS/RFQ/<fy>/<n>`) | 12 RFQ statuses with audited history since migration 015 (`PATCH /admin/rfqs/:id/status`; quoting, accept and reject set statuses automatically); no `draft` status, no status emails, no attachments on RFQ | Status model migration with transition log | H |
| 4 | Quotations | admin RFQs tab, portal Quotations | `POST /admin/rfqs/:id/quotations`, `POST /admin/quotations/:id/send`, `GET /admin/rfqs/:id/quotations`, `GET /quotations`, `GET /quotations/:id`, `GET /quotations/:id/pdf`, `POST /quotations/:id/respond` | `quotations`, `quotation_lines` | pdfkit | Revisions numbered `-R2`, `-R3`; statuses draft/sent/accepted/rejected/superseded/expired; PDF; customer accept/reject | Customer can accept, decline or request changes (`POST /quotations/:id/respond`, decision `revise` + note); `change_note`, `revision_note`, `responded_at` recorded since migration 016. PDF compared with the master prompt list on 2026-11-26 and completed (migration 017 adds `notes`); fixed template wording such as "Following our site audit" is the owner's to confirm; no email to staff when changes are requested | Staff notification | M |
| 5 | GST maths | n/a | used by quotation and invoice code | n/a | none | Integer paise, half-up rounding, CGST+SGST vs IGST by place of supply, discount spread across lines | Supplier state fixed to `29` in config; `extraGstBps` default 18% for added service lines | Keep; add property tests | H |
| 6 | Orders | portal Orders, admin Orders & invoices | `GET /orders`, `GET /admin/orders`, `PATCH /admin/orders/:id/status`, `POST /orders/:id/po` | `orders`, `order_documents` | none | 6 statuses: pending_payment, confirmed, processing, dispatched, delivered, cancelled | Since migration 019: 11 statuses (adds ready for dispatch, in transit, installation scheduled/completed, completed), carrier / tracking number / expected dates, audited history. Payment-related states (payment pending/verified, refund processing/refunded) stay on `payments.*` and `orders.payment_status` and are unchanged; internal procurement states and supplier fields are not implemented | Procurement table (Phase 5) | H |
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
| 17 | Legal pages | `legal/*.html` | `GET /legal/:name` | none | none | Six policy pages with consent links | Placeholders filled by the owner; `npm run check:legal --strict` passes. One template phrase left (see section C) | Site-visit cancellation fee set to ₹500 (paid or chargeable visits cancelled under 24 hours; free audit exempt) | L |
| 18 | Mail | n/a | outbox written inside transactions | `outbox` | SMTP | Verification, reset, quotation-sent, ticket reply, erasure-request mails | Delivery is by a separate script (`npm run mail`). More notifications, duplicate suppression and failure logging: see A5 | Review `scripts/send-mail.js` | M |
| 19 | **Sub-navigation row** (new this session) | all three headers, `subnav.js` | none | none | none | Left-aligned section tabs below the header with arrows at both ends | Verified in headless Chrome at 1440, 820 and 390 px for all three surfaces | n/a | L |

## A2. Warranty and AMC (added in Phase 6)

- Tables: `warranty_records`, `amc_contracts`, `amc_devices`, `amc_visits` (migration 021, down script provided).
- Staff API: `GET/POST /admin/service/warranties`, `PATCH /admin/service/warranties/:id`, `GET/POST /admin/service/amc`, `GET/PATCH /admin/service/amc/:id`, `POST /admin/service/amc/:id/devices`, `POST /admin/service/amc/:id/visits`, `PATCH /admin/service/visits/:id`. Permissions: `service:read` (sales, order, finance, auditor, support) and `service:write` (support engineer, super admin).
- Customer API: `GET /warranties`, `GET /amc`, `GET /amc/:id` (own records only).
- Free first-year AMC: only with all five services (supply, installation, configuration, security, support), linked to a real non-cancelled order, at most one year, one per order. Enforced in the API and by the DB constraint `amc_free_requires_end_to_end`. Customers are shown it as "Free first year (end-to-end package)".
- Hidden from customers: internal claim notes, visit internal notes, staff identities.

## A3. Support ticket workflow (added after Phase 6)

- Statuses: open, assigned, in progress, waiting for customer (stored as `pending_customer`, unchanged), waiting for supplier, resolved, closed. Migration 022 (down script provided) widens the CHECK and adds `ticket_assignments` (kept apart from `tickets` so customer queries never carry a staff id).
- `PATCH /admin/tickets/:id` accepts `status`, `priority`, `assigned_to` (active staff who can work tickets, or null). Assigning a fresh ticket moves it to Assigned. A closed ticket cannot be re-opened by a status patch (409). `GET /admin/tickets?status=&assigned=me|none`, `GET /admin/ticket-assignees`.
- A customer reply no longer drags an in-progress ticket back to Open; it only re-opens tickets that were waiting for the customer or resolved. A staff reply still sets waiting for customer.
- Customers see the status; assignment is staff-only. Resolved/closed emails: see A5. First-reply targets (8 h high, 48 h normal, derived; see `docs/TICKET_SLA.md`). Not done: ticket history table (changes are in the audit log).

## A4. Price classification (added after the ticket workflow)

- `products.price_type`: `indicative` (a list price shown as a guide), `quote_required`, `contact_availability`. A confirmed price exists only on a quotation, never in the catalogue. `products.price_verified_on` is the last price verification date, set by staff and shown only when it exists (no date is ever invented). Migration 023 (down script provided); a trigger plus a CHECK keep `price_type` consistent with `list_price_paise` for every writer, so existing code and the seed still work.
- `GET /catalogue` and `/catalogue/:sku` now also return `price_type` and `price_verified_on`; the list takes optional `price_type`, `price_min`, `price_max` (paise) and `sort` (relevance default, name, price_asc, price_desc). Existing parameters and responses are unchanged.
- `PUT /admin/products/:sku` accepts `price_type` and `price_verified_on`; a price is never dropped silently (changing to a non-price type requires clearing the price in the same request: 400 `price_not_allowed`; `indicative` needs a price: 400 `price_required`).
- The storefront wording changed from "list" to "indicative price". The storefront catalogue is still the embedded static data, so it shows no verification date until it is served from the API.

## A5. Customer notifications (added after price classification)

All are queued in the outbox inside the same transaction as the change they report (`src/notify.js`); the existing provider, `MAIL_FROM` identity and `scripts/send-mail.js` worker are unchanged. Migration 024 adds `outbox.dedupe_key` (unique when set) so an event is queued at most once.

| Notification | Trigger |
|---|---|
| Account verification, password reset | unchanged |
| Request received | `POST /rfqs` |
| Request status (under review, checking supplier prices, checking availability, preparing quotation, expired, closed) | every real RFQ status change; "quoted", revision, rejected and converted are not emailed because they have their own email or are the customer's own action |
| Quotation sent | unchanged |
| Quotation expiring (3 days) / expired | worker loop (`queueDueNotices`) |
| Quotation accepted + order confirmed | one email when the customer accepts |
| Payment received | payment verified or webhook amount matches; never for an amount mismatch |
| Dispatched (carrier, tracking number, expected delivery if set) / delivered | `PATCH /admin/orders/:id/status` |
| Support request resolved / closed | `PATCH /admin/tickets/:id`; staff replies were already emailed |
| Warranty claim update | claim status changes; the internal claim note is never included |
| AMC reminder | once at 60 days and once at 30 days before the end date (active or renewal-due contracts only) |
| Warranty ending soon | 30 days before the end date |

Delivery failures: each failure is stored in `outbox.last_error`, retried up to 5 times, logged as `mail_failed` / `mail_gave_up` (no recipient, body or SMTP setting in the log), and counted on the admin Overview ("Emails that could not be sent"). Not done: customer email preferences or unsubscribe for non-essential reminders, status emails to staff, a retry button for emails that gave up. The time-based notices run only while the mail worker (`npm run mail`, the `mail` service in `deploy/docker-compose.prod.yml`) is running.

## A6. Public product pages (SEO)

- `GET /products` (index by category) and `GET /products/:sku` (one page per active product), rendered by the server from the catalogue table (`src/productPages.js`), with `assets/store/product-page.css` served at `/products/static/page.css`. No JavaScript is needed or allowed (CSP `default-src 'none'`).
- Each page has one h1, title and description, canonical URL, Open Graph tags, breadcrumb and Product (or Service) JSON-LD built from real fields only. There is deliberately **no schema.org Offer, rating or stock status**: the catalogue price is indicative and stock is confirmed on the quotation, so the page says so in plain words. Price wording follows the price type (indicative with GST note and last-verified date only if recorded, price on quotation, contact for availability). Seed text "Not stated on page" is not shown as a warranty.
- Inactive, unknown or malformed SKUs return 404 with `noindex` (never 500). Names and descriptions are HTML-escaped; JSON-LD escapes `<`.
- `sitemap.xml` lists the pages only when `SITEMAP_PRODUCT_PAGES=true`. **Production needs an nginx rule forwarding `/products` to the app (docs/DEPLOY.md 3e); the repo's nginx file was not changed.** Until then the pages work when the Node app is reached directly.
- Not done: links from the single-page storefront cards to these pages (its catalogue is embedded static data), product images, per-category URLs, lastmod dates (the catalogue has no updated-at column).

## A7. Organisations with several contacts (added after SEO product pages)

Additive (migration 025 `organisations`, `org_members`, `org_invites`; rollback in `migrations/down/025_organisations.down.sql`). A customer with no organisation is an **individual** and behaves exactly as before.

| Item | Where | Notes |
|---|---|---|
| Roles | `src/orgs.js` | Organisation administrator, Purchaser, Technical contact, Accounts contact. Role is read from the database on every request, so a change or removal applies at once. |
| Scope | `scoped()/mayDo()` in `src/app.js` | Records keep the `user_id` of whoever created them; members see the organisation's records through `org_members`, limited by role. RFQs, quotations, orders, tickets and PO files also show a member what they created themselves; invoices, credit notes, warranty and AMC follow the role only. |
| Team API | `src/routes/orgs.js` | `GET/POST /orgs`, `PATCH /orgs/me`, `POST/DELETE /orgs/invites`, `PATCH/DELETE /orgs/members/:id`, public `POST /auth/org-invite` and `/auth/org-invite/accept`. Only an administrator manages the team; the last administrator cannot be demoted or removed. |
| Invitations | same | Single-use, 7-day link, only a hash stored, re-inviting replaces the old link. An email that already has an account cannot join through a link (no account merging). The invited account starts with the organisation's billing details copied once. |
| Removal | same | Sessions revoked at once; an account that exists only because of an invitation is deactivated; what they created stays with the organisation. |
| Portal | `account/team.js` | "Team" tab (also the create-organisation entry point for individuals) and the `#join=` page. |

Not extended to organisations (deliberately still per person): GST verification, DigiLocker, eSign agreements, credit applications, basket, data export. Payment start/verify is allowed to Administrator and Accounts contact only; the payment code itself is unchanged.

## A8. Product and supplier performance reports

Added to `GET /admin/reports` and the admin Reports page; no schema change. Permission `report:read`, same as the other reports.

- **Product performance:** top 10 catalogue products by sales excluding GST on non-cancelled orders created in the period (orders, units, sales); lines without a SKU are shown as one figure. Per-product margin is deliberately not produced because purchase costs are recorded per order, not per line.
- **Supplier performance:** per supplier, procurement rows created in the period: items, open, received, cancelled, average days from row creation to supplier confirmation. Purchase total is returned and shown only to roles with `margin:read`. Delivery lateness is not reported because actual dispatch dates are not recorded.
- Tests: `test/performance-reports.test.js`.

## A9. Notifications to organisation contacts

`fanMail()` in `src/notify.js`. The owner of a record still gets every email exactly as before (individuals: one row, unchanged). If the owner belongs to an organisation, the other **active, verified** members whose role may see that kind of record get the same email: RFQ receipt/status and quotation notices go to administrator and purchaser (quotations also to accounts); order notices to everyone; payment received to administrator and accounts; ticket notices to administrator and technical; warranty, AMC and expiry reminders to administrator and technical (quotation expiry as quotations). Removed or deactivated members are skipped. Each extra recipient has their own dedupe key, so time-based reminders are not repeated on re-runs. Tests: `test/org-notifications.test.js`.

Still open: per-person email preferences, staff-side notices, and a digest option.

## A10. Customer-raised warranty claims

Migration 026 adds `claim_description` and `claimed_at` to `warranty_records` (rollback in `migrations/down/026_warranty_customer_claim.down.sql`). `POST /warranties/:id/claim` lets the owner raise one claim (10 to 1000 characters) while the warranty is running and no claim exists; it sets `claim_status` to `claimed`, emails the customer (and their organisation's administrator and technical contacts) and the support address, and writes an audit row. Inside an organisation only the administrator and technical contact may do it (`service:write`). After that, staff continue through the existing claim workflow; the customer's text appears in the staff warranty dialog next to the internal note, which customers never see. A repeat problem after a closed claim goes through a support request. Portal: "Raise a claim" button in the Warranty & AMC tab. Tests: `test/warranty-claims.test.js`.

## A11. Storefront links to product pages

In `assets/store/store.js`: the product name on every card is now a real link to `/products/<sku>` (crawlable; a plain click still opens the details dialog, ctrl/cmd/shift/middle-click opens the page), and the details dialog has a "Full page" button. All 67 storefront SKUs have a live product page (tested), so the links cannot 404. Tests: `test/storefront-product-links.test.js`. Known data issue, not changed here: some embedded price-basis text is cut off ("tax inclusion NOT sta"); it comes from the source data and needs the owner to correct it.

## A12. Fix: messages inside dialogs (AMC / warranty "Create does nothing")

A modal `<dialog>` is drawn in the browser's top layer, above the fixed toast. Every message raised while a dialog was open (validation, or a server refusal such as "A free first-year AMC must be linked to an order") was therefore invisible, so Create appeared to do nothing. `toast()` in `admin/admin.js` and `account/account.js` now shows the message at the top of the open dialog (role=alert, neutral style) and the toast is used otherwise. No server or policy change; the free-first-year rules are unchanged. Test: `test/service-create-ui.test.js` (fails on the old behaviour). The storefront has its own toast; its details dialog is not changed here.

## A13. Staff view of customer organisations

Read-only `GET /api/v1/admin/organisations` (permission `customer:read`) and an "Organisations" tab in the admin console (`admin/orgs.js`): each organisation, its creator, members with role / how they joined / active or removed, and pending invitations. No tokens or credentials are returned. Staff cannot edit organisations here; customers manage their own team. Tests: `test/admin-organisations.test.js`, `test/admin-organisations-ui.test.js`. Not done: merging existing separate accounts into an organisation.

## A14. Repair: file kinds after the solution engine (migration 029)

Migration 027 replaced the `files.kind` rule with `datasheet, po, ticket, requirement`, which dropped `agreement` and `signed_agreement` (e-sign). E-sign uploads then failed, and 027 would fail on a database that already holds agreement files. additive migration 029 restores the full set on databases where the old 027 already ran. Verified: `test/esign.test.js` (12 pass), a fresh-database migrate run, and the solution-engine suite.

## A15. Customer email preferences (migration 030)

Customers can switch off two optional categories on the Profile tab: **progress updates** (RFQ status, dispatch/delivery, support and warranty updates) and **reminders** (quotation, AMC and warranty expiry). Always sent regardless: request receipts, quotations, order confirmation, payment receipts, account security, verification, password reset and organisation invitations. Default is everything on (no row), so existing behaviour is unchanged. The choice is per person, so organisation members who receive a copy keep their own setting. `GET/PUT /api/v1/me/email-preferences` (customers only), table `email_preferences`, `queueMail(..., cat)` in `src/notify.js`. Tests: `test/email-preferences.test.js`, `test/email-preferences-ui.test.js`. Not done: one-click unsubscribe links inside emails (the outbox sender has no signed-link support), and no marketing email exists to unsubscribe from.

## A16. CSV export of reports

`GET /api/v1/admin/reports?format=csv&from=&to=` (permission `report:read`) returns the same report as the screen as a UTF-8 CSV download (summary, orders by status, GST totals, product and supplier performance). It is built from the same payload as the JSON, so purchase totals and margin appear only for roles with `margin:read`. Amounts are in rupees with two decimals; cells beginning with `= + - @` are quoted with a leading apostrophe to prevent spreadsheet formula injection; each export is written to the audit log (`report.export`). A "Download CSV" button sits next to Show on the Reports tab. JSON output is unchanged. Tests: `test/report-csv.test.js`. Not done: CSV for other lists (orders, invoices, customers).

## A17. CSV download of the orders register

`GET /api/v1/admin/orders?format=csv` (permission `order:read`) returns the Orders & invoices register as a UTF-8 CSV (order, date, customer organisation, status, payment, total incl. GST in rupees, invoice number, PO number, carrier, tracking, expected dispatch and delivery). It carries only the fields the screen already shows (no supplier cost or margin), neutralises cells that begin with `= + - @`, is not cached, and is audited (`orders.export`). A "Download CSV" button sits beside the Orders & invoices heading. The list is the same 200 most recent orders as the screen; JSON output is unchanged. Test: `test/orders-csv.test.js`. Not done: a date-range filter or an invoice-level (line, GST) register; GST totals by period are in the Reports CSV.

## A18. Storefront shows staff-maintained price, availability and warranty (live overlay)

`assets/store/store-live.js` (served and build-stamped like the other store assets) reads `GET /api/v1/catalogue` after the page loads and, for products matched by SKU, applies the indicative list price (or "quote only" when the price is empty), availability and warranty maintained in the admin Products tab, then redraws the list. Names, sections and specifications still come from the embedded copy. When a price differs from the embedded one, the price-basis line reads "Indicative list price maintained by Sri Ranga Tech Solutions; the confirmed price is stated on your quotation." If the request fails or returns nothing, the embedded catalogue is used unchanged. Tests: `test/storefront-live-catalogue.test.js` (mutation-checked). Products withdrawn (made inactive) in admin are no longer listed: the public `GET /api/v1/catalogue-withdrawn` returns the withdrawn SKUs only, the storefront removes them, redraws the featured cards and refreshes the category counts; saved baskets can still resolve them by id, and product pages for them already return 404. Not done: new products added in admin do not appear on the storefront; the embedded copy and its truncated price-basis text remain the owner's to correct.

## A19. In-portal notifications (migration 033)

A "Notifications" tab (group Overview) lists the latest 50 business notifications emailed to the signed-in customer: request, order, payment, support and warranty updates, receipts and reminders. `GET /api/v1/me/notifications` and `POST /api/v1/me/notifications/read` (`{ids}` or `{all:true}`), customers only. Only mail queued by `src/notify.js` is marked `outbox.inbox = true`; verification, password-reset and invitation mail (written elsewhere, carrying one-time links) is never shown, and mail sent before migration 033 stays hidden. Each person sees only rows addressed to their own email, so organisation members see their own copies; read state is per row. Opening the tab marks what it shows as read; "Mark all as read" is offered. Email preferences (A15) still decide whether an optional email is sent at all, and therefore whether it appears here. Tests: `test/notification-inbox.test.js` (mutation-checked) and `test/notification-inbox-ui.test.js`. The tab shows an unread count (saffron pill, with an accessible name "Notifications, N unread"), loaded with the page and refreshed after other tab clicks. Not done: staff-side notifications; the badge was checked in jsdom and by the contrast tests, not by eye in a browser.

## A20. Fix: customer portal tab race and lost unread badge

Two small robustness fixes in the customer portal. (1) `go()` in `account/account.js` now draws screens one after another (as the admin console already did): a slow earlier screen, typically the home screen still loading, can no longer overwrite the tab the customer clicked meanwhile; a tab clicked past before it started is skipped. (2) The Notifications unread badge (A19) is re-applied whenever another script rebuilds or reorders the tab bar (`trust.js` rebuilds it if `/me` returned first), so it is not lost. Tests: `test/account-nav-race.test.js` (fails without the fix), and the rebuild case in `test/notification-inbox-ui.test.js` (mutation-checked). These were the cause of an intermittent timeout in `test/payments.test.js` (2 of 30 runs before; 0 of 65 after). `test/enhancements.test.js` hung once in the full suite earlier and passed 20 of 20 runs here, so its cause is not confirmed.

## A21. Website emails in the owner's template; quote requests also emailed over SMTP

(1) Every email the site sends (account, quotation, order, payment, warranty, AMC, support, security) now uses the layout of the owner's pasted email template: green header with the logo, name, tagline and gold rule, a maroon serif heading with a gold underline, a cream and white "Details" table, a "Next step" box for the button, and a green footer with the products banner, address, GSTIN and contact. The logo and banner are inline (cid) attachments (`assets/email-logo.png`, `assets/email-products.png`); wording of each notification is unchanged. (2) The storefront's quote and free-audit forms still post to Formspree, and now also post to `POST /api/v1/public/enquiry` (`src/routes/enquiry.js`), which queues an email to `SUPPORT_EMAIL` (default nithin@sri-ranga.com) in the outbox with the visitor as Reply-To (migration 037). It is delivered by the existing mail sender (`npm run mail`, needs `SMTP_URL`), so that process must be running. The endpoint is anonymous: strict fields and lengths, a rate limit, a honeypot, and it only ever emails our own mailbox, never the address typed in. The visitor sees success if either route works. Not done: a confirmation email to the visitor (would let anonymous visitors trigger email to any address).

## A22. New quote requests are announced to the business mailbox; email signature

A request submitted from a signed-in account (`POST /rfqs`, and a request created from a solution) only queued the customer's receipt; nobody on the team was told. `rfqReceived` (`src/notify.js`) now also queues one notice (deduped per request, not a customer inbox item) to `SUPPORT_EMAIL`, the same mailbox that already gets new-ticket and warranty-claim notices, with the reference, customer, phone, organisation, GSTIN, delivery place, installation choice, notes and items, and a link to the admin console. Staff-only; the customer's wording is unchanged. Also, the closing block of every site email is now the owner's Gmail signature (Nithin P, logo, contact lines, services, address, free-audit link); the green footer keeps the products banner and the legal name and tax identifiers. Note: the Formspree route is only used by the storefront's own "Email this as an enquiry" and audit forms, not by requests made from an account.

## A23. Products added in the admin console appear on the storefront

`assets/store/store-live.js` now also adds active products (kind product) that the embedded catalogue does not contain, using only the fields the server returns (name, section, brand, model, description, HSN/SAC, GST, indicative price or "quote only", availability, warranty). They are registered with the basket and compare lists, so Add to quote, Details and search work like any other card; a missing brand shows "Other". Withdrawn products are not returned by the API, so they are not listed. If the API is unavailable the embedded catalogue is unchanged. Not done: services added in the console (the storefront's services list stays static), and product pages for new SKUs are served by the existing `/products/<sku>` route.

## A24. Network assessment workflow (master prompt section 16; December 2026)

Customer portal tab "Network assessment" (`account/assess.js`; API `POST/GET /me/assessments`, `GET /me/assessments/:id` in `src/routes/assessment.js`; migration 039 with down script; numbers `SRTS-NA-<year>-<5 digits>`). The customer enters organisation, users, locations, floors, current internet, router/firewall and switches, Wi-Fi problems, outages, security concerns, CCTV, server needs, budget range and preferred date. `src/assessment.js` (pure, deterministic rules) then builds a preliminary summary with six labelled parts: what the customer told us (verbatim, unanswered fields omitted), assumptions, recommendations, a planning estimate of equipment (access points, 24-port switches, firewall class, extra-site firewalls, NVR and cameras when asked), the customer's own budget range, and what needs a site survey. It states no survey result and prices nothing. "Start a quote from this assessment" puts a short estimate into the quote form's notes (the existing planning-estimate mechanism) and opens it; the customer picks the products, and nothing is ordered automatically. Owner-only records (another customer or staff gets 404/403); audited as `assessment.create`. A new assessment also queues one email (deduped) to `SUPPORT_EMAIL` with the answers and the planning estimates, Reply-To the customer. Tests: `test/assessment.test.js`, `test/assessment-ui.test.js`.
- Staff view: read-only admin tab "Assessments" (`admin/assessments.js`, `GET /admin/assessments`, permission `customer:read`: sales, quotation, support and auditor roles) shows each assessment with the customer's email, answers, recommendations, estimates and survey items.
- Not done: organisation-wide sharing (records belong to the person who made them), edit or delete, and the equipment rules are first-version rules of thumb (see the assumptions text) that the owner should review.

## A25. Supplier price history (master prompt section 8; December 2026)

Staff-only "Supplier prices" tab (`admin/pricehistory.js`) and `GET /admin/procurement-price-history` (`src/routes/pricehistory.js`; permission `procurement:read`: super admin, order manager, finance manager, auditor). It groups the purchase costs already recorded on procurement rows by supplier and supplier SKU and shows the latest cost, the change from the previous record, lowest and highest, and the last 20 records (date, cost, PO reference, status). Cancelled rows and rows without a cost or supplier SKU are left out; optional filters `vendor_id` and `q` (supplier SKU contains). Read-only, no new table, nothing customer-facing. Not done: charting, alerts on large increases, a link from a purchase order to our own SKU.

## B. Gaps against the master prompt (nothing below exists in the code today)

- Organisations: first version done (A7), staff view (A13), notifications to all relevant contacts (A9) and per-person email choices (A15). Remaining: moving an existing separate account into an organisation.
- Warranty/AMC: records, reminders (A5), customer-raised claims (A10), claim timeline and reopening a resolved claim (merged after A10; see the roadmap). Remaining: claim photos. Warranty and AMC records are still created by staff only.
- Procurement: per-order tracking (migration 020), supplier on-time dispatch from recorded actual dates and Overview tiles for procurement readers (merged after A8; see the roadmap). Supplier purchase-order PDFs already exist (`GET /admin/procurement/:id/po.pdf`). Supplier price history done (A25). Remaining: receipt against stock.
- Reports: sales, gross margin, RFQ conversion, outstanding payments, fulfilment, GST totals, product and supplier performance (A8), AMC due in 60 days, CSV download of reports (A16) and of the orders register (A17). Remaining: saved report definitions and scheduled delivery; an invoice-level (line and GST) register.
- Margin calculator exists (internal, finance only). Costs are entered excluding GST; input tax credit is not modelled.
- SMB network assessment workflow: first version done (A24). Staff view done. Remaining: organisation sharing, edit/delete.
- Notifications: an in-portal inbox exists (A19, with an unread count on the tab). AMC reminders by email exist (A5); email choices exist (A15).
- SEO assets: added on the SEO branch, injected at serve time from `PUBLIC_URL`: canonical URLs, Open Graph and Twitter card tags, Organization/WebSite structured data (name, address and phone that are already in the footer; no ratings, reviews or prices), `sitemap.xml` (storefront and six policy pages), `robots.txt` with a Sitemap line. Limit: the storefront is a single page with `#` routes, so individual products have no crawlable URL of their own; fixing that needs server-rendered product pages (a separate, larger change).

- Solution engineering platform (branch `feature/solution-engine`): lead register, requirements, MECE classification, problem-resolution matrix, CRS approval, survey, BOM, technical review, customer approval, RFQ conversion, framework administration. See `docs/SOLUTION_ENGINE.md`.

## C. Content that conflicts with the master prompt

1. **Resolved 2026-11-25.** The owner's policy: only customers who opt for end-to-end supply, installation, configuration, security and support qualify for the free first-year AMC. Wording updated in the storefront hero chip and homepage card, the `SV-AMC-005` catalogue record (HTML fallback and `db/catalogue.json`), the quotation PDF inclusions, and `legal/pricing.html` / `legal/terms.html`. The legal wording should still go through legal review. An existing database keeps the old record text until `npm run seed` is run by the operator (not run against production from here).
2. Prices are vendor-store list prices with tax inclusion unstated; they should be labelled *indicative* until confirmed.
3. **Resolved.** The 22 legal placeholders were filled by the owner (terms, privacy, refund-cancellation, shipping and pricing pages). `npm run check:legal -- --strict` reports none. Settled 2026-12-08: the site-visit cancellation charge in `legal/refund-cancellation.html` is ₹500 for paid or chargeable visits cancelled less than 24 hours before the appointment; the free network audit has no fee. The Drive drafts (SRTS-DOC-023 warranty and support, SRTS-DOC-025 cancellation and refund) still carry blank business decisions and were not copied into the site.

## Storefront catalogue from the database (December 2026)

The storefront page still ships an embedded copy of the catalogue so it paints instantly and keeps working if the API is down. `assets/store/store-live.js` now treats the database (`GET /api/v1/catalogue`) as the source of truth once it answers: it refreshes each product's name, brand, model, section, description, HSN and GST rate as well as price, availability and warranty; it **adds products staff created in the admin console** after the page was built (with their own section chip and footer link, via `drawNav()` in `store.js`); and it hides withdrawn products as before. If the request fails nothing changes, and a field the database leaves empty keeps its embedded value. Services keep their embedded text because their billing unit is not stored in the database. Product pages (`/products/:sku`) were already database-driven.

- Not done: services from the database (needs a billing-unit column), specification tables for staff-added products (the embedded copy has none either).
- Checked in a real browser with stubbed API responses: offline fallback identical (67 products, 6 chips, no errors); with live data a rename is shown, a new product raises the count to 68, its new section gets a chip and filters to it. Tests: `test/storefront-live-catalogue.test.js`.

## GSTR-1 working papers (December 2026)

`GET /api/v1/admin/reports/gstr1?month=YYYY-MM&format=csv|pdf` (permission `report:read`; audited as `report.export`). For one calendar month (India dates) it builds, from **issued tax invoices and credit notes only**, the figures an accountant keys or uploads for GSTR-1, in the return's own table order: 4A/4B B2B, 5 B2C large (inter-state, unregistered, invoice value above ₹2,50,000), 7 B2C small by place of supply and rate (credit notes against these sales deducted), 9B credit notes to registered and (large) unregistered buyers, 12 HSN/SAC summary (credit notes deducted; services get UQC NA), 13 documents issued. The CSV carries every table with a summary on top; the PDF is a branded summary in the invoice style. Code: `src/gstr1.js` (pure builder, unit-tested) and the route in `src/app.js`; Reports screen has a month picker and two buttons.

- It is a **working paper, not a filed return and not the portal's JSON upload file**. The seller state (29, Karnataka) and the ₹2,50,000 limit are constants at the top of `src/gstr1.js`; the accountant should confirm them against the current rules.
- Not done: portal JSON upload format, GSTR-3B totals, cancelled-document counts (invoices are immutable here, so cancelled is reported as 0), debit notes (none are issued), exports and nil-rated/exempt supply tables (table 8), which this business does not currently issue.
- Tests: `test/gstr1.test.js` (offline), `test/gstr1-export.test.js` (server).

## GST sales register (December 2026)

`GET /api/v1/admin/reports/gst-register?from=&to=` (permission `report:read`, same date rules as the report: India time, at most 366 days) downloads a UTF-8 CSV for the accountant: one row per issued invoice or credit note and GST rate, with customer, customer GSTIN (or Unregistered), place of supply, taxable value, CGST, SGST, IGST and total, then totals for invoices and for credit notes. Credit notes are separate rows and are not netted. It is not a GST return and is not in a government upload format. Each download is audited (`report.export`). Button: Reports tab, "GST register (CSV)".

### A12. Minimum order quantity (December 2026)
Migration 038 (with down script) adds `products.min_order_qty` (1 to 10000, default 1 = no minimum; nothing changes until staff set a value). Catalogue editors (`product:write`) set it in the admin Products table ("Min qty"). A customer request (`POST /api/v1/rfqs`) is refused with `400 below_min_qty` and `detail: [{sku, min_order_qty}]` when the quantity for a product (repeated lines added together) is below its minimum; staff quotes are not restricted. The public catalogue returns `min_order_qty` and product pages say "Minimum order: N units" when it is above 1. Not done: the single-page storefront does not yet show the minimum or stop the basket (its catalogue is embedded). Test: `test/min-order-qty.test.js`.
