# Security Review (Phase 1 baseline)

Date: 2026-11-25, source `552dd56`. This is a baseline, not a penetration test. It builds on `docs/security/SECURITY_GAP_ASSESSMENT.md` (16 findings, G-01..G-16), which remains the detailed register; this file records what was **re-checked or newly observed** and what was **not** checked.

## 1. What was actually run in this session

| Check | Result |
|---|---|
| `npm audit --audit-level=low` | 0 vulnerabilities |
| `npm run lint` (eslint + security plugin) | 0 errors, 69 warnings (the two shown were `security/detect-non-literal-fs-filename`; the full list was not triaged) |
| `npm run check` (required files present) | pass, 86 files (now includes the two new `subnav.js` files) |
| `npm run check:legal` | pages present with links; no unresolved placeholders |
| Tests: storefront, auth-ui-wiring, enhancements, account, admin | 26 of 26 pass against a throw-away local Postgres 16 database |
| Full `npm test` | **Not completed.** The run hit the 10-minute limit; the sandbox blocks Docker registries, which at least one suite appears to need. The remaining suites (api, payments, security, uploads, documents, ...) were not run here. Run them in CI before merging |

No production system, credential or data was touched. The throw-away database lived only in the sandbox.

## 2. Observations on the current code

| ID | Sev | Observation | Evidence | Action |
|---|---|---|---|---|
| S-01 | Info | Admin CSP is strict (`script-src 'self'`, no inline style). The new sub-navigation was built to fit it: external script, class-only styling | `src/app.js` admin mount | Keep this rule for all admin work |
| S-02 | Low | Customer portal CSP allows `style-src 'unsafe-inline'` (existing G-11); storefront CSP allows `script-src 'unsafe-inline'` because the page is one inline document | `src/app.js`, `src/storefront.js` | Long term: move storefront script and CSS to files and tighten the CSP; needs regression testing |
| S-03 | Low | Storefront CSP permits `connect-src https://formspree.io`, so the "free network audit" form posts customer details to a third party | `STORE_CSP` | Confirm this is disclosed in the privacy policy; consider posting to the own API instead |
| S-04 | Medium | Public catalogue exposes only allow-listed columns, and the seed file's `pb` field is a free-text price-basis note that is not imported into the database. No purchase-cost leak found in the catalogue path | `src/app.js` catalogue query, `scripts/seed.js` | Re-verify when supplier cost fields are added (vendor tables already exist) |
| S-05 | Medium | Vendor routes and vendor-product data (`vendor_products`) have not been reviewed for what a non-admin could read | `/admin/vendors*` use `need('vendor:read|write')` | **Test added** (`test/procurement.test.js`): sweeps customer, public and uncleared-staff responses for supplier names, SKUs, PO references, costs and any supplier/cost key; verified to fail on a planted leak. Vendor routes themselves still not reviewed route by route. `test/margin-reports.test.js` also asserts that order managers and auditors receive reports with no margin or cost keys (verified to fail when margin is exposed) |
| S-06 | Medium | Payment event payloads stored in full (G-07); reconciliation and delayed/duplicate event handling not exercised in this session | `payment_events` | Run `test/payments.test.js` in CI; add a redaction policy |
| S-07 | Info | Document download routes return 404 for foreign ids per the earlier audit. IDOR was **not** re-tested here | `test/api.test.js`, `test/account.test.js` exist | Add explicit cross-customer tests for quotations, invoices, credit notes and files, as the master prompt requires |
| S-08 | Info | **Resolved on the SEO branch.** `robots.txt` (already on main) now names the sitemap; `sitemap.xml` added; private areas (`/api`, `/admin`, `/account`) also send `X-Robots-Tag: noindex, nofollow`. robots.txt is a crawler hint, not an access control | `src/seo.js`, `src/storefront.js`, `test/seo.test.js` | Confirm in production that `/robots.txt` and `/sitemap.xml` reach the Node app (see roadmap note) |
| S-09 | Low | Container start-up runs `scripts/migrate.js` automatically. Forward migrations are additive, but any future destructive migration would run on deploy | `Dockerfile` CMD | Keep migrations additive; require a backup step in the deploy checklist |

## 3. Carried over from the earlier register (still open unless marked)

G-01 audit trail integrity and G-02/G-03 logging and export: addressed by migration 007 and `src/logging/*` per the later audit reports (not re-verified here). G-08 (reset guard) is now in place: `scripts/migrate.js` throws when `NODE_ENV=production`. G-05 plaintext TOTP secrets, G-09 lockout DoS, G-10 session life, G-12 proxy hops, G-14/G-15 dependency and infrastructure assessment: see the register for status; G-14 is now answered (0 known vulnerabilities today).

### Warranty / AMC (Phase 6)

Customer responses for `/warranties`, `/amc`, `/amc/:id` select columns explicitly and are tested for internal notes, claim notes, staff emails and id keys (`test/warranty-amc.test.js`). Another customer's AMC returns 404. Staff writes need `service:write`. The free-AMC policy is also a database CHECK, tested by inserting non-qualifying rows directly.

## 4. Not assessed

Production server and nginx configuration, TLS settings, Cloudflare, backups and restore tests, SMTP provider settings, DNS, secrets storage, and any live-provider integration (GST, DigiLocker, eSign). No dynamic scan (ZAP, etc.) was run in this session.

## 5. Recommended next security steps (in order)

1. Run the full test suite (`npm test`) locally on the branch before pushing; CI was removed because pushes are manual, so this is now a manual step.
2. Done: IDOR tests for customer-owned documents (`test/organisations.test.js`, `test/idor-per-person.test.js`).
3. Add a test asserting that no supplier cost or margin field appears in any non-staff response (S-04, S-05).
4. Formspree stays for now (owner decision); when its official replacement is chosen, update the privacy policy (S-03).
5. Add `robots.txt` and keep private pages out of indexes (S-08).

## Organisation access and IDOR (organisations phase)

- Every customer route that returns a quotation, invoice, credit note, order, ticket, file, warranty or AMC filters by `user_id = ANY(<ids the caller may read>)`; an unauthorised ID returns the same 404 as a missing one. `test/organisations.test.js` exercises each of those by ID from another organisation, an individual and a different role in the same organisation.
- Verified by test: purchaser cannot read invoices, accounts cannot read RFQs, technical cannot read quotations or invoices, non-administrators cannot manage the team, another organisation's administrator cannot change or remove members or cancel invitations, removal revokes sessions at once.
- Not covered: IDOR checks on GST verification, DigiLocker, eSign and credit routes (still strictly per person, so stricter than organisation scope, but not re-tested here).

## Per-person routes: cross-customer isolation tests (December 2026)

`test/idor-per-person.test.js` checks over HTTP, with two real customer accounts, that customer B asking for customer A's record receives exactly the answer given for an id that does not exist (same status and body), that A's rows never appear in B's lists, and that B's attempts change nothing of A's. Covered: GST verification list and confirm, DigiLocker transaction lookup, agreements list / document / sign, e-sign request lookup and cancel, ticket files (`/files/:id`), ticket reply, basket, and the personal data export. The owner's own access is asserted too. Mutation-checked: removing the owner check in `/files/:id`, or the `user_id` condition in the e-sign request lookup, makes the test fail. Result: no leak found; no application code changed. Not covered here: the DigiLocker login/link/document start flows (they need the provider redirect), and credit and invoice PDFs (already covered in `test/credit.test.js` and `test/organisations.test.js`).
