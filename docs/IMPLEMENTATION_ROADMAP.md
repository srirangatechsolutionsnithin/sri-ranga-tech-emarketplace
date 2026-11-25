# Implementation Roadmap

Derived from the master engineering prompt (7 phases) and the discovery in `PROJECT_ARCHITECTURE.md`, `FEATURE_INVENTORY.md` and `SECURITY_REVIEW.md`. Each phase is meant to ship as its own small, reviewable, reversible change set. State on 2026-11-25:

| Phase | Scope (master prompt section 25) | State |
|---|---|---|
| 1 | Discovery and safety | **Done** (these four docs). Existing functionality baseline: 26 page-related tests pass; full suite to be run in CI |
| 2 | Visual modernisation | **Started**: sub-navigation row on storefront, account and admin (done, browser-verified). Everything else open |
| 3 | Legal and trust | Blocked on owner decisions (22 placeholders, AMC wording, shipping coverage) |
| 4 | RFQ and quotation workflows | Not started |
| 5 | Operations and finance | Not started |
| 6 | Customer service (warranty, AMC) | Not started |
| 7 | Security, performance, QA | Baseline recorded; tests to add listed in `SECURITY_REVIEW.md` section 5 |

## Phase 2 - remaining work (no backend change)

1. **Consolidate tokens**: move the duplicated `:root` token block into one shared stylesheet served from `'self'`, used by `account.css`, `admin.css` and (later) the storefront. Pure refactor; compare screenshots before and after.
2. Extend the existing tokens with the master prompt's "holographic" language only through additive variables (fine grid, thin technical borders, restrained glow) built from the existing saffron/cream/green palette. No new palette, no font change. Respect `prefers-reduced-motion`; no continuous background animation.
3. Apply to: homepage (four clear paths: browse products, request quotation, plan a network, request support), catalogue cards, product detail, quote basket, account screens, admin screens, planning tools, legal pages.
4. Use only real data on the homepage: no invented statistics, testimonials or partner badges.
5. Accessibility pass: visible focus on every control, contrast check in both themes, keyboard test of menus and dialogs.

## Phase 3 - needs the owner before any edit

- Fill or remove the 22 legal placeholders (`FEATURE_INVENTORY.md` section C).
- Decide the AMC policy wording: who qualifies for a free first year, then change the hero chip and the "Free first-year AMC with installation" record accordingly.
- Confirm shipping coverage and dispatch times; confirm the privacy policy mentions Formspree and any analytics or Cloudflare services actually in use.
- Legal review of terms, privacy and refund pages. Engineering cannot supply legal text.

## Phase 4 - design decisions to settle first

- RFQ number format (current: `rfq-<fy>` sequence; example in the brief: `SRT-RFQ-2026-00001`). Changing the format affects existing numbers; add, do not rewrite.
- RFQ and order status models: add states through an additive migration with a transition log table; keep the existing values valid.
- Quotation change notes and customer-response timestamps; verify the PDF against the required field list.
- Price classification (`indicative`, `confirmed`, `quote required`, `contact for availability`) and last-verified date on products.

## Phase 5 - preconditions

- Supplier cost data stays staff-only; first add the automated "no cost field in any customer response" test (`SECURITY_REVIEW.md` S-05).
- Payment code is **not** changed without explicit approval; review and test only.
- Margin calculator is an admin-only screen with its own permission; integer-paise arithmetic.

## Phase 6 - preconditions

- New tables for warranty and AMC (additive). Organisation and multi-contact model designed before warranty/AMC ownership is decided.

## Working rules for every phase

Inspect, propose, implement the smallest safe change, run the relevant tests, inspect in a real browser, update these docs. Migrations are additive and tested on a throw-away database. Nothing destructive touches production.

## Decisions needed from the owner (collected)

1. Legal placeholder values (22). 2. AMC eligibility policy. 3. Shipping coverage and dispatch estimates. 4. RFQ numbering format. 5. Whether to keep Formspree for the audit form. 6. Whether to approve any change in the payment flow (default: none).
