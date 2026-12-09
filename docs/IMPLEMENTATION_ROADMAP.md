# Implementation Roadmap

Derived from the master engineering prompt (7 phases) and the discovery in `PROJECT_ARCHITECTURE.md`, `FEATURE_INVENTORY.md` and `SECURITY_REVIEW.md`. Each phase is meant to ship as its own small, reviewable, reversible change set. State on 2026-11-25:

| Phase | Scope (master prompt section 25) | State |
|---|---|---|
| 1 | Discovery and safety | **Done** (these four docs). Existing functionality baseline: 26 page-related tests pass; full suite run locally with `npm test` (CI removed, pushes are manual) |
| 2 | Visual modernisation | **Started**: sub-navigation row on storefront, account and admin; homepage "Start here" section with the four paths; a static "tech layer" (corner brackets on cards/tiles/panels and a faint engineering grid behind the nav row), built only from the existing saffron tokens, with no running animation, hidden in forced-colours and print (all browser-verified in light and dark at 1440 and 390 px). Everything else open |
| 3 | Legal and trust | AMC eligibility wording done. Placeholders and shipping coverage are filled on the pages. Site-visit cancellation fee settled at ₹500 (2026-12-08) |
| 4 | RFQ and quotation workflows | **Started**: RFQ number format; 12-status RFQ model with an append-only history table (migration 015, down script included); staff status control in the admin RFQ dialog; customer-safe "Progress" view. Quotation revisions (migration 016, with down script): customer "Request changes" with a required note, staff "what changed" note shown to the customer, response timestamps, superseding of the requested-changes quotation. Browser-verified. Quotation PDF checked against the master prompt list and completed (issuer GSTIN and address, version, change note, model/SKU, explicit exclusions, optional notes; migration 017). Order fulfilment (migration 019, with down script): statuses ready for dispatch, in transit, installation scheduled/completed and completed; customer-visible carrier, tracking number and expected dates; append-only order status history written by a database trigger, so the payment code's own status change is recorded without being edited; staff "Track" panel and customer "Track" dialog. Browser-verified. Open: price classification, status and staff emails. Phase 5 started: internal order procurement (migration 020, with down script): supplier, supplier SKU, PO reference, purchase cost, supplier confirmation and tracking, on separate staff-only routes behind new `procurement:read/write` permissions (order manager read/write; finance manager, auditor and super admin read or all). Not joined into any order, quotation or catalogue response. Browser-verified; a test sweeps the customer, public and uncleared-staff endpoints for supplier and cost data. Margin and reports (no migration): internal margin calculator and per-order gross margin (`margin:read`: finance manager and super admin only), maths in `src/margin.js` (integer paise, BigInt rounding, margin measured excluding GST); Reports tab (`report:read`: order manager, finance manager, auditor, super admin) with sales, RFQ conversion, outstanding payments, order fulfilment and GST totals of issued documents, from real data only; margin appears only for `margin:read`. Browser-verified. Open in Phase 5: supplier purchase-order documents, product performance and supplier performance reports, AMC renewals report, ~~a procurement status tile on the dashboard~~ (done: Overview shows supplier orders open and, when any, supplier dispatches overdue, only for roles with `procurement:read`; overdue = not yet shipped and the expected dispatch date has passed) The PDF still says "Following our site audit" and "transparent market cost" in every quotation: owner to confirm that wording |
| 5 | Operations and finance | **Done (first version)**: staff-only procurement per order (suppliers, supplier SKU, PO reference, purchase cost, status, expected/actual dispatch, received date) with a no-cost-leak test; supplier purchase order PDF in the quotation/invoice style; per-order margin (`margin:read`, integer paise); reports for orders, outstanding, GST on issued documents, product and supplier performance, with CSV export; Overview tiles for open and overdue procurement. Payment code unchanged. Stock levels now show units on open orders and available stock (derived, informational). Stock is issued automatically on dispatch (never blocks it). GSTR-1 working papers: **done** (see FEATURE_INVENTORY). Not done: portal JSON upload format |
| 6 | Customer service (warranty, AMC) | **Done (first version)**: migration 021 (`warranty_records`, `amc_contracts`, `amc_devices`, `amc_visits`); staff screen "Warranty & AMC" (`admin/service.js`), customer tab (`account/service.js`); renewal list in Reports and a 30-day figure on Overview. The free first year is enforced in the API and by a database CHECK (all five services, linked to an order, at most one year, one per order). Not done: renewal reminder emails, organisation/multi-contact model, customer-raised claims. Tests: `test/warranty-amc.test.js` |
| 7 | Security, performance, QA (SEO basics done: canonical, Open Graph, structured data from real facts, sitemap, robots Sitemap line, noindex headers on private areas; **deploy check**: confirm `https://emarket.sri-ranga.com/robots.txt` and `/sitemap.xml` are answered by the Node app, because a proxy that serves `/` statically would bypass them; individual product pages exist and are listed in the sitemap when `SITEMAP_PRODUCT_PAGES=true`; asset size budgets are enforced by `test/a11y-perf-guards.test.js`; still open: a real-server audit of the account and admin consoles against seeded data, and a Lighthouse run, both of which need a machine with the dependencies installed) | Baseline recorded; tests to add listed in `SECURITY_REVIEW.md` section 5 |

## Phase 2 - remaining work (no backend change)

0. **Done**: the tech layer and the token blocks live in one source, `design/ui-base.css` (and the account/admin layer in `design/ui-app.css`), copied into the store, account and admin stylesheets by `node scripts/sync-ui-base.js`; `--check` fails on drift.
1. **Done**: the one remaining copy, the light-only tokens in `assets/store/product-page.css` (server-rendered product pages), is aligned with the shared values (its `--bg-alt` and `--line` had drifted) and guarded by `test/design-tokens-sync.test.js`. It stays a separate small file on purpose: those pages are light-only and size-budgeted.
2. Extend the existing tokens with the master prompt's "holographic" language only through additive variables (fine grid, thin technical borders, restrained glow) built from the existing saffron/cream/green palette. No new palette, no font change. Respect `prefers-reduced-motion`; no continuous background animation.
3. Apply to: homepage (four clear paths: browse products, request quotation, plan a network, request support), catalogue cards, product detail, quote basket, account screens, admin screens, planning tools, legal pages.
4. Use only real data on the homepage: no invented statistics, testimonials or partner badges.
5. Accessibility pass: visible focus on every control, contrast check in both themes, keyboard test of menus and dialogs.

## Phase 3 - needs the owner before any edit

- The 22 legal placeholders are filled. The site-visit cancellation fee is ₹500 (settled 2026-12-08).
- Confirm shipping coverage and dispatch times; confirm the privacy policy mentions Formspree and any analytics or Cloudflare services actually in use.
- Legal review of terms, privacy and refund pages. Engineering cannot supply legal text.

## Phase 4 - design decisions to settle first

- RFQ number format: **decided and done** (`SRTS-RFQ-2026-00001`, calendar year in IST, per-year counter). Older numbers are unchanged.
- RFQ and order status models: add states through an additive migration with a transition log table; keep the existing values valid.
- Quotation change notes and customer-response timestamps; verify the PDF against the required field list.
- Server-rendered product pages: **done (first version)**, see FEATURE_INVENTORY A6; needs the owner's nginx rule before they are public.
- Notifications: **done (first version)**: see FEATURE_INVENTORY A5 (migration 024, `src/notify.js`, `test/notifications.test.js`). Not done: customer preferences/unsubscribe, staff status emails, retry control.
- Price classification and last-verified date on products: **done** (migration 023; see FEATURE_INVENTORY A4). Not done: stock status and minimum order quantity fields, storefront served from the API.

## Phase 5 - preconditions

- Supplier cost data stays staff-only; first add the automated "no cost field in any customer response" test (`SECURITY_REVIEW.md` S-05).
- Payment code is **not** changed without explicit approval; review and test only.
- Margin calculator is an admin-only screen with its own permission; integer-paise arithmetic.

## Phase 6 - preconditions

- New tables for warranty and AMC (additive). Organisation and multi-contact model designed before warranty/AMC ownership is decided.

## Working rules for every phase

Inspect, propose, implement the smallest safe change, run the relevant tests, inspect in a real browser, update these docs. Migrations are additive and tested on a throw-away database. Nothing destructive touches production.

## Decisions needed from the owner (collected)

1. Dispatch estimates review. 2. Official replacement for Formspree (kept for now). 3. Whether to approve any change in the payment flow (default: none). Settled on 2026-11-25: AMC eligibility (end-to-end customers only) and RFQ format `SRTS-RFQ-2026-00001`.

## Organisations (multiple contacts)

**Done (first version)**: migration 025, `src/orgs.js`, `src/routes/orgs.js`, role scope on every customer document route, Team tab, `test/organisations.test.js` (roles, invitations, last-admin, removal, cross-organisation IDOR with a planted-bug check). Individual accounts unchanged. See FEATURE_INVENTORY A7 for what is not covered.

## Reporting

**Done**: product and supplier performance added to the reports page (FEATURE_INVENTORY A8). All nine reports in the master prompt now exist. **Supplier on-time dispatch done** (migration 032 with down script): `actual_dispatch_date` and `received_on` on procurement rows, stamped automatically (IST) when a row moves to shipped or received and correctable by staff; the supplier table in Reports and its CSV show dispatches on time out of those with both an expected and an actual date, and the average lateness of the late ones. Open: per-supplier receipt lateness against a promised delivery date (none is recorded); per-product margin needs per-line costs; CSV export of reports.

## Organisation notifications

**Done**: notices reach the record owner plus the organisation members whose role may see that record (FEATURE_INVENTORY A9).

## Customer warranty claims

**Done**: customers raise a claim from the portal (FEATURE_INVENTORY A10). **Claim timeline done** (migration 031 with down script): an append-only `warranty_claim_events` table written by a trigger on every `claim_status` change (existing claims are back-filled once); `GET /api/v1/warranties/:id/timeline` returns status, label and time only (never the actor or the internal note) and is scoped like the warranty list; "Claim history" dialog on the customer Warranty & AMC tab. Test in `test/warranty-claims.test.js` (needs the real server). **Reopen done**: `POST /api/v1/warranties/:id/reopen` (resolved claims only, warranty still running, new description required, at most twice, counted from the history table; rejected claims stay a staff matter); "Reopen claim" button on the customer tab; audit `warranty.claim_reopened`; support team is emailed. Open: attachments (photos) on a claim.

## Storefront to product page links

**Done** (FEATURE_INVENTORY A11). Open: the storefront still embeds its own catalogue data; serving it from the database API would keep storefront, product pages and quotes in one source of truth.

## Accessibility and performance guards (Phase 2 item 5, Phase 7)

**Done (first version)**: `test/a11y-perf-guards.test.js` (static, no browser): lang/viewport/title/single h1, img alt, labelled controls and named icon-only buttons, focus-visible and reduced-motion in all three stylesheets, storefront size budgets, no third-party scripts, no large inline data URIs. The test found a 265 KB base64 logo inlined in the storefront HTML; it is now `/assets/store/logo.png` (57 KB, cacheable, allow-listed in `STORE_ASSETS`). Open: contrast audit in a real browser, keyboard walk-through of menus and dialogs, `width`/`height` on the header logo to avoid layout shift, Lighthouse budgets in CI.

**Browser audit (storefront, 1440 px, light and dark)**: Tab walk of 70 stops showed a visible focus ring on every stop and none hidden; every link, button and field has an accessible name; decorative numerals and monograms are `aria-hidden`. A computed-contrast scan could only be trusted on flat backgrounds; the gradient surfaces (hero, CTA band, buttons) are covered by the token-based ratios in `test/ui-contrast.test.js`. Header logo now carries `width`/`height`. Still open: account and admin consoles audited the same way, Lighthouse budgets in CI.

**Browser audit (account and admin consoles, 1440 px)**: all 13 admin tabs and 13 customer tabs were opened with the API mocked, and each was checked for heading order, tables without header cells, images without alt, unlabelled controls, controls without an accessible name, and a visible focus ring on the first 40 Tab stops. No defects were found (a deliberately broken control injected into the page was caught, so the check works). Limit: the mocked API returns mostly empty lists, so row-level markup (for example buttons inside populated tables) is covered by the static guards in `test/a11y-perf-guards.test.js` and `test/ui-consistency.test.js`, not by this run. Still open: Lighthouse budgets in CI, and the same audit against a seeded real server.

**Phone layout fixes (bug report with 19 screenshots)**: stacked table cards were clipped because the table kept its 36rem minimum width, so the second column and the status/button were cut off and the panel scrolled sideways. Cards now fit the screen at 320-700 px as label/value rows with a full-width actions line, and never scroll sideways. Status pills and cell buttons share one height (2.25rem) and a minimum width. The account top bar is a tidy grid on phones (full-width Request a quote, then Storefront, avatar, theme, Sign out), dashboard list rows put the status and button on one even line, and the profile logo pencil is a centred dark badge. Checked with API mocks at 360, 390, 768 and 1440 px, light and dark, for 8 customer and 8 staff tabs: no document or panel overflow.
