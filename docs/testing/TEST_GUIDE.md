# Test guide: how to verify every feature

Two layers. **Automated** tests (`test/*.test.js`) prove rules and API behaviour. **Manual** checks prove what a browser, a phone, Word or a real provider must show. Run the automated layer first; do the manual layer on a staging copy before go-live.

## 1. Run the automated suite

| What | Command | Expect |
|---|---|---|
| Whole suite on a throwaway PostgreSQL 16 (needs Docker) | `bash scripts/test-in-docker.sh` | `# fail 0`; nothing skipped for "psql not available" |
| File-presence guard (also runs before `npm test`) | `npm run check` | exits 0 |
| Legal pages guard | `npm run check:legal` | exits 0 |
| Shared UI base in sync | `node scripts/sync-ui-base.js --check` | "in sync" |
| One file | `node --test test/<file>.test.js` (DB tests need `DATABASE_URL`) | `# fail 0` |
| Lint | `npm run lint` | no errors |

Find failures in a pasted log with `grep -n "^not ok" output.txt`. Never update a test's expected value to make it pass without understanding why it changed.

Coverage guards that fail the build when something new is added without a test: `test/security.test.js` (every route is either on the public list or refuses anonymous callers), `test/storefront-csp.test.js` and `test/storefront-build.test.js` (every asset is allow-listed), `scripts/check-files.js` (required files exist), `test/ui-*.test.js` (design tokens, contrast, density), `test/a11y-perf-guards.test.js` (size budgets).

## 2. Feature map: automated coverage and manual check

Sign in as a **customer**, a **sales_manager**, an **order_manager**, a **finance_manager** and a **super_admin** to cover every role.

### Storefront (public)
| Feature | Automated | Manual check |
|---|---|---|
| Catalogue, search, live price/availability overlay | storefront, storefront-db-catalogue, storefront-live-catalogue, catalogue-search, catalogue-2026-12 | Search a SKU and a brand; staff-edited price shows on the card |
| Product pages and SEO | product-pages, product-page-routing, seo, product-specifications | Open a product URL directly; view source for title, canonical, JSON-LD |
| Images, brand logos, fonts | product-images, storefront-brand-rail, design-tokens-sync | Cards show images; brand rail scrolls; no request to fonts.googleapis.com |
| Loader and first-load delay | boot-loader, storefront-csp | Hard reload: gold logo loader shows about 1.8 s, then the page; with "reduce motion" about 0.6 s |
| Layout, rails, density, themes | storefront-ui, storefront-responsive-rails, ui-density, ui-contrast, mobile-ux | Check 360 px, 768 px and 1440 px widths, light and dark |
| Quote request and enquiry | enquiry, website-enquiry, storefront-enquiry-ui, rfq-staff-notice | Submit the form; business mailbox and staff bell get it |
| Solution planner (wizard, diagrams, snap, labels) | storefront-solution-wizard, storefront-solution-render, storefront-solution-snap, storefront-solution-labels, solution-engine | Run the wizard end to end; drag, snap and label; reload keeps the draft |
| Planner exports (PDF and Word) | storefront-solutions | Export both. Header logo present, sections in order, diagrams legible, page numbers. **Open the .docx in Microsoft Word** (not only LibreOffice) |
| Legal pages, robots, sitemap | security, seo, `npm run check:legal` | `/legal/*`, `/robots.txt`, `/sitemap.xml` load |

### Customer account
| Feature | Automated | Manual check |
|---|---|---|
| Register, verify email, login, MFA, lockout, password policy | account, auth-integration, auth-limiters, auth-ui-wiring, password-policy, step-up | Register, verify by email link, wrong password 5 times, reset |
| Basket, RFQ, quotations, orders | basket, basket-client, account-basket-ui, quotation-revision, rfq-status, order-tracking, min-order-qty | Basket to RFQ; accept a quotation; order shows tracking |
| Payments (manual UPI/bank, gateway webhook) | manual-payments, payments | Upload proof; staff approves; status updates |
| Invoices, credit notes, PDFs | credit, gst, documents | Download invoice and credit-note PDFs; totals and GST lines match the order |
| Tickets and SLA | ticket-workflow, ticket-sla, ticket-category | Raise a ticket with a file; reply; SLA clock shows |
| Warranty, AMC, claim photos | warranty-amc, warranty-claims, customer-warranty-amc(-ui) | Register a warranty; raise a claim with photos; reopen |
| Organisations and team | organisations, org-join-existing, org-notifications, assessment-org-sharing | Invite a colleague; both see shared records |
| Network assessments | assessment, assessment-ui | Complete and submit; staff sees it |
| Notifications and email preferences | notification-inbox(-ui), notifications, email-preferences(-ui) | Bell badge; opening a notification lands on the right tab; opt-out works |
| Customer two-step sign-in (authenticator setup, QR, recovery codes, disable) | customer-workspace-security, customer-mfa-hardening, mfa-qr, mfa-secret, portal-mfa-scroll | Enrol with a real authenticator app by QR and by typed key; sign out and in with a code; use one recovery code once; disable |
| Saved planner projects and account workspace (sync across devices) | customer-workspace-security, customer-workspace-ui | Save a project version on one device, open it on another; a second customer cannot see it |
| Consent, GST check, DigiLocker, e-sign | compliance-api, gst-verification, digilocker, esign, idor-per-person | Grant and withdraw consent per purpose; another customer's records are never visible |
| Record references (copy full ID) | account-record-reference, record-reference-copy, record-ui-refinements | Click an ID, copy, paste; page-size selector works |
| Layout and navigation | account-layout-guards, account-nav-race, mobile-nav, mobile-record-layout | Tabs on a phone; no horizontal scroll |

### Admin console
| Feature | Automated | Manual check |
|---|---|---|
| Roles and permissions | admin, security, step-up-integration, localdb-roles | Each role sees only its menus; forbidden actions return 403 |
| Customers, organisations | customers, admin-organisations(-ui) | Search, open a customer, view organisation |
| Vendors, products, price history, stock, GRN | vendors, supplier-price-history, stock-levels, stock-committed, goods-receipts, price-classification | Add a product (appears on storefront); record a receipt; stock moves |
| Procurement, margins, reports, schedules | procurement, margin, margin-reports, performance-reports, report-csv, report-email-csv, report-schedules, report-schedule-names | Export a report CSV; send a schedule manually; email arrives with the named attachment |
| GST registers and GSTR-1 | gst, gst-register-lines, gstr1, gstr1-export | Export for a month; totals match the invoices |
| Payments, refunds, verifications | manual-payments, gst-verification | Approve and reject; refund completes |
| Service desk: tickets, warranty verify, AMC visits | ticket-workflow, warranty-claims, warranty-amc | Assign and close a ticket; verify a warranty |
| Solution engineering (lead gate, spec, survey, review, customer approval, RFQ) | solution-api, solution-survey-sod, compliance-api | Follow one requirement from lead to RFQ; a second approver is required where the UI says so |
| Audit, compliance summary, log exports | compliance-api, logexport, logging, security-alerts, retention | Search audit events; verify chain; a log export needs the four steps in order |
| Photo approval queue and worker | asset-admin(-ui), assets-requests, assets-worker, assets-cdn, assets-drive-transfer, assets-avif, imgclean | Nothing is published until approved; a replacement that is rejected stays in the uploads list |
| Layout | admin-nav-order, ui-app-layer | Sub-navigation, bells and tables at three widths |

### Platform and operations
| Area | Automated | Manual check |
|---|---|---|
| Security headers, CSP, CSRF, rate limits, IDOR | security, storefront-csp, nginx-cdn-csp, http-client, idor-per-person, mfa-secret | Response headers on `/`, `/account/`, `/admin/`; no inline-script violations in the console |
| Database resilience, migrations | db-resilience, localdb-roles | `npm run migrate` on a copy of production data succeeds; re-running is a no-op |
| Backups and restore | backup-coordination, linux-backup-health, backup-remote | **Restore a backup into a scratch database and log in.** A backup that was never restored is not a backup |
| Deployment scripts | installer-scripts, linux-product-images, check-files | Deploy to staging with `docs/DEPLOY.md`; rollback once |
| Email | mail-template, notifications | Send a test message; check rendering on a phone |

## 3. Things no automated test can confirm (do before go-live)

1. **Legal wording.** DPDP consent notices in `src/compliance/notices.js` are marked `DRAFT - pending legal review`. Counsel must supply the final text and version before launch.
2. **Real providers.** GST, DigiLocker, e-sign and payment gateway are tested against mocks. Run one real transaction per provider in sandbox mode, then production.
3. **Secrets and keys.** Production `.env` set (DB URL, webhook secret, MFA and data keys, log-export key, SMTP). None committed.
4. **Microsoft Word and real phones.** Open a planner export in Word; check the storefront and account on an actual phone.
5. **Restore drill and monitoring.** Restore a backup; confirm alerts reach a person.
6. **Approvals that are not the code's to give.** Production cutover, IAM changes, and any billable infrastructure need explicit owner sign-off.

## 4. When you add a feature

Add its route to an API test, its asset to the allow-lists, its page to `scripts/check-files.js`, and a row to the tables above. The guards in section 1 will fail the build if a route or asset is left out.

## 5. Reading a test run

`bash scripts/test-in-docker.sh > run.txt 2>&1`, then `grep -n "^not ok" run.txt` lists every failure; `grep -E "^# (pass|fail)" run.txt` gives the totals. Paste the whole `run.txt`, not a partial copy: a truncated log hides later failures. After go-live, use `docs/testing/PRODUCTION_CHECKS.md`.
