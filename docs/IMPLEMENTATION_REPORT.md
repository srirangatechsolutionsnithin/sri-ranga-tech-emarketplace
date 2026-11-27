# Sri Ranga Tech Emarket: integration and consistency pass

Status legend: **Tested** (automated test passes) / **Implemented, not verified in a real browser** / **Not implemented**.

## Root causes found (Phase 1)
| # | Defect | Root cause | Fix |
|---|---|---|---|
| 1 | Storefront request never reached My Requests or Admin | The storefront quote form posted to Formspree (`formspree.io/f/xppqjgya`), never to `POST /api/v1/rfqs`. No RFQ row, number or tracking existed for it. | Account is now the primary route ("Continue in my account to submit"). The Formspree form stays, honestly labelled "Email this as an enquiry". |
| 2 | Items vanished between shop and account | Account `prefill()` swallowed every error, silently dropped retired SKUs and ran once. `sr_cart` was never cleared or written back. | Canonical basket (`account/basket.js`), server copy (`user_baskets`), visible notice for unavailable items, write-back on every change, cross-tab sync. |
| 3 | Shop deleted SKUs it did not know | Storefront load filtered `sr_cart` to its embedded list, and capped quantity at 999 (account allows 10,000). | Unknown SKUs are preserved (`cartExtra`); cap aligned to 10,000. |
| 4 | Account search could show stale/empty results on failure | `search()` had no error handling on the debounce path. | Loading, empty and error states are distinct; retry button; Products/Services filter. |
| 5 | Corner brackets | "SRTS tech layer" drew L-shaped ticks on all four corners of `.card/.stat/.panel/.tile` in all three UIs. | Removed from storefront, `account.css`, `admin.css`. |
| 6 | Inconsistent brand name | `eMarket` / `eMarketplace` / `Sri Ranga eMarket` in titles, headers, verification email, legal pages. | Normalised to **Sri Ranga Tech Emarket**. Legal entity names untouched. |
| 7 | Planning Tools layout | CSS-columns masonry with 4/4/6/4/5-field cards left uneven columns. | Grid grouped by form size (net, wifi, srv, then cctv, fw, next-step card), audit full width, empty result boxes collapse, 3/2/1 columns. |

The catalogue search API itself was healthy (exact SKU, partial SKU, brand, model, service all return correct rows on a seeded database). All 89 storefront SKUs exist in the catalogue. If the live site shows "no results", check that `npm run seed` has been run against that database.

## Files
**New:** `migrations/018_user_baskets.sql`, `migrations/down/018_user_baskets.down.sql`, `account/basket.js`, `test/basket.test.js`, `test/basket-client.test.js`, `test/account-basket-ui.test.js`, `test/storefront-ui.test.js`, `test/ui-consistency.test.js`, `docs/IMPLEMENTATION_REPORT.md`.
**Modified:** `src/app.js` (GET/PUT `/api/v1/basket`, email subject), `account/account.js`, `account/index.html`, `account/account.css`, `admin/index.html`, `admin/admin.css`, `sri-ranga-emarket.html`, `legal/*.html` (6), `README.md`, `scripts/check-files.js`.

## Verification
`npm run check` 98 files OK. `npm run lint` 0 errors (70 pre-existing warnings). `npm run check:legal` OK. `npm test` with PostgreSQL 16 and `psql`: **205 pass / 0 fail / 0 skipped** (baseline was 138 pass, 39 skipped because `psql` was missing). One existing test (`account: live refresh waits while a glass dropdown is focused...`) failed once in one full run and passed on rerun and in isolation: a timing flake, not caused by this change, but worth watching.

Tested: basket API auth, CSRF and validation; retired and unknown SKUs reported; private baskets; basket -> RFQ -> DB rows -> customer list -> admin list; account UI in jsdom (persistence, merge, notice, search error vs empty, success only with RFQ number, double-click guard, failure keeps basket, cross-tab); storefront in jsdom (no script errors, unknown-SKU preservation, planning -> notes); brand name; no corner-bracket CSS; palette and fonts still present.

## Update 2: search results and the live "no results" report
- **Root cause of "No products or services match..." on emarket.sri-ranga.com:** the account correctly received an empty list from `/api/v1/catalogue`, and the basket check reported `SRTS-AP-UBI-001` as `unknown_sku`. That SKU is in `db/catalogue.json` but not in the live `products` table, so the live catalogue was never seeded (or was seeded from an older file). The code path was healthy on a seeded database.
- **Fix for the live data:** run `npm run seed:missing` on the live database (Docker: `docker compose ... exec api node scripts/seed.js --missing`). It inserts absent SKUs and does **not** touch existing rows, so admin-edited prices and availability are kept. Do not use plain `npm run seed` on live data: it overwrites price and availability. The server now logs a warning at startup if the catalogue is empty.
- **Search is now partial-match:** every typed word may match anywhere in SKU, name, brand, model, section or description (`swit`, `ubiq pro`, `24 port poe`, `cis-017`). Ranking: exact SKU, SKU prefix, exact model, name prefix, model prefix, then similarity. A typo fallback (`swtich`) runs only when nothing else matched. `%`, `_` and quotes are treated as plain text. Account shows 12 results, a clear message if the catalogue is empty, and a "Show all items" button after a no-match.
- Tests added: `test/catalogue-search.test.js` (7), two more UI tests. Suite: 214 pass / 0 fail / 0 skipped. Lint: 0 errors (79 warnings, up from 70, all `security/*` heuristics on the new code).

## Update 3: visual workspace pass, verified in a real browser
A headless Chromium run against the real server and a PostgreSQL database covered: storefront (add 2 products + 1 service) -> hand-off to My Account -> sign in -> all 3 items present -> quantity change, removal, partial search (`swit` returned 12 results), add -> delivery details -> submit. Result: RFQ number returned, RFQ and item rows (SKU, quantity, installation, delivery) in the database, request listed under My requests, `sr_cart` cleared only after the server confirmed, and the Pending RFQs count in the admin Overview rose. No console errors except the expected 401 from the pre-login session check. Screenshots were reviewed at 1440, 820 and 390 px.

Defects found only by looking at the screens, and fixed:
| Screen | Problem | Fix |
|---|---|---|
| Request a quote | 12 browse results pushed "Your list" below the fold | Two-panel workspace: search left, sticky list (live item count, delivery details, Send) right; results scroll inside their own box; stacked on phones |
| Request a quote (phone) | Item names wrapped one word per line | List rows reflow: name on its own line, quantity and Remove below (`.sel-table`) |
| Account header (phone) | Brand truncated to "My Ac..." | Smaller logo, brand no longer shrinks |
| Planning Tools | Audit form left "Users" alone on row 2; tablet cards left a gap | Audit is a 3x2 grid (2 cols tablet, 1 phone); tablet card order srv/fw, cctv/next |
| Account dashboard | Four counts only | Real data: saved list, quotations awaiting decision, recent requests, open support tickets, quick actions |
| Admin Overview | Seven tiles wrapped 6 + 1 | Tile width sized so all seven fit one row on wide screens |

Files changed in this update: `account/account.js`, `account/account.css`, `admin/admin.js`, `admin/admin.css`, `sri-ranga-emarket.html`, `test/account-basket-ui.test.js`, `test/ui-consistency.test.js`, `docs/IMPLEMENTATION_REPORT.md`. No backend, migration or API change.

**Test status after Update 3:** every test file except `test/enhancements.test.js` passes in a single run (211 of 211). `test/enhancements.test.js` (6 tests) passes when it completes, but in this sandbox it **intermittently hangs without producing a result** (about 1 run in 3 to 1 in 2). The same hang occurs on the original uploaded code and on the previous delivery, so it is pre-existing and not caused by these changes. Likely a timing or teardown issue in that file's live-refresh tests (it can also fail one or two of its tests under load before hanging); not investigated further. If CI shows it, rerun that file; do not treat it as a regression without checking against the original code.

Still not visually reviewed: dark theme, account tabs other than Home and Request a quote, admin tabs other than Overview, product detail and catalogue pages, the storefront quote-basket page. The deeper futuristic restyle (new hero, shared token file) is not implemented: the existing shared glass system looks coherent on screen, and changes there should be driven by review of those pages.

## Not done / not verified
- **No screenshots or real-browser checks** (no browser available here). The responsive layout at the six target viewports and the new Planning Tools grid are **implemented, not visually verified**.
- **Full futuristic visual redesign** (new hero, homepage, account dashboard, admin redesign, shared design-token file) is **not implemented**. The repo already has a shared glass design system; restyling it blind risked regressions.
- Storefront search and product list still read the embedded catalogue, not `/api/v1/catalogue` (SKU parity is now test-guarded).
- Account "Request a quote" is not yet a two-panel procurement workspace; Planning results are carried as editable notes, not as auto-selected products (deliberate: no invented mappings).
- Real Razorpay, SMTP, GST, DigiLocker and eSign flows were not exercised (need credentials).
- Docs under `docs/` still contain older "eMarketplace" wording.

## Deploy
1. Back up the database. 2. Deploy code. 3. `npm run migrate` (applies 018, additive). 4. Restart. 5. Confirm `npm run seed` has populated the catalogue on that database.

## Rollback
Deploy the previous code, then run `migrations/down/018_user_baskets.down.sql` (drops only saved baskets; customers' browser `sr_cart` is unaffected). Nothing else in the schema changed.
