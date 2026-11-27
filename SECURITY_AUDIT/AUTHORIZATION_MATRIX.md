# Authorization matrix

Source of truth: `PERMS` in `src/security.js` and the `need(...)` guard on each route (`ATTACK_SURFACE.md`). Deny by default: a role that is not listed, or a permission that is not granted, gets 403; an object the caller does not own gets an indistinguishable 404.

| Permission | super_admin | product_manager | sales_manager | quotation_manager | order_manager | support_engineer | finance_manager | auditor |
|---|---|---|---|---|---|---|---|---|
| `agreement:read` | ✔ |  |  |  |  |  |  | ✔ |
| `audit:read` | ✔ |  |  |  |  |  |  | ✔ |
| `compliance:read` | ✔ |  |  |  |  |  |  | ✔ |
| `credit_note:read` | ✔ |  |  |  | ✔ |  | ✔ | ✔ |
| `credit_note:write` | ✔ |  |  |  |  |  | ✔ |  |
| `customer:read` | ✔ |  | ✔ | ✔ |  | ✔ |  | ✔ |
| `invoice:read` | ✔ |  |  |  | ✔ |  | ✔ | ✔ |
| `invoice:write` | ✔ |  |  |  |  |  | ✔ |  |
| `order:read` | ✔ |  |  |  | ✔ |  | ✔ | ✔ |
| `order:write` | ✔ |  |  |  | ✔ |  |  |  |
| `payment:read` | ✔ |  |  |  |  |  | ✔ |  |
| `product:read` | ✔ | ✔ | ✔ | ✔ |  | ✔ |  | ✔ |
| `product:write` | ✔ | ✔ |  |  |  |  |  |  |
| `quotation:read` | ✔ |  | ✔ | ✔ | ✔ |  | ✔ | ✔ |
| `quotation:write` | ✔ |  |  | ✔ |  |  |  |  |
| `refund:write` | ✔ |  |  |  |  |  | ✔ |  |
| `rfq:read` | ✔ |  | ✔ | ✔ |  | ✔ |  | ✔ |
| `ticket:read` | ✔ |  | ✔ |  |  | ✔ |  | ✔ |
| `ticket:write` | ✔ |  |  |  |  | ✔ |  |  |
| `vendor:read` | ✔ | ✔ | ✔ |  |  |  |  | ✔ |
| `vendor:write` | ✔ | ✔ |  |  |  |  |  |  |
| `verification:read` | ✔ |  | ✔ |  |  |  |  | ✔ |
| `verification:write` | ✔ |  | ✔ |  |  |  |  |  |

`super_admin` holds `*` (everything). There is no `ADMIN`/`STAFF`/`CUSTOMER_READ_ONLY` role in the current code: the master prompt's example roles map to the eight staff roles above plus `customer`. A read-only customer role and organisation-level sub-accounts are **not implemented** (each customer is one user; see `THREAT_MODEL.md`).

## Customer scope (role `customer`, no permissions)

A customer reaches only objects whose `user_id` (or `owner_id`) equals the session user, resolved server-side from the session row, never from the request. Verified by reading these handlers (not by a live test in this session):

| Object | Rule in code |
|---|---|
| RFQ | `rfqFull(... AND user_id=$2)` unless staff has `rfq:read` |
| Quotation (+ PDF) | `quoteFull(id, userId)` hides drafts and other users' quotations |
| Order / pay / PO upload | `ownOrder(id, userId)` |
| Invoice (+ PDF), credit note | `invFull(id, userId)`, `ownCn(id, user)` |
| File download | owner, or staff with the permission matching the file kind (`po`→`order:read`, `datasheet`→`product:read`, `ticket`→`ticket:read`) |
| Ticket and ticket message file | `ticketAccess`; a message may reference only a file that is attached to that ticket **and** owned by the author |
| Data export / erasure request | session user only |

## Not verified here

Cross-customer tests for every document type (quotation, order, invoice, credit note, file, ticket) are listed as open in `docs/SECURITY_REVIEW.md` (S-07). The integration suites that contain such tests run in CI; they could not be run in the audit sandbox (see `SECURITY_TEST_RESULTS.md`).

## Addendum: new object-level and role checks (27 Nov 2026)

- **Orders:** `GET /orders/:id` returns 404 to a customer who does not own the order; staff need `order:read`. Status and tracking changes need `order:write`. The history table is append-only (database trigger).
- **RFQ status:** `quotation:write`; the quotation list for an RFQ needs `quotation:read`.
- **Basket:** every query is keyed by `req.user.id`; there is no id in the path to tamper with.
- **Sensitive finance actions:** credit-note issue and refund also need a fresh password confirmation (`stepUp`).
- **Deactivated accounts** are rejected at sign-in and by the session lookup (`users.is_active`).

Not tested live: cross-customer access to `/orders/:id`, `/basket` and the new admin routes with each staff role. They stay on the list of staging checks in `SECURITY_TEST_RESULTS.md` §5.

## Addendum: margin and reports (27 Nov 2026)

`margin:read` (finance_manager, super_admin) is required for the margin calculator, per-order margin and the margin block of the reports. `report:read` (also order_manager and auditor) returns sales, order-status, RFQ conversion, outstanding and GST totals without cost or margin. Purchase costs come from `order_procurement` (`procurement:read`: order_manager, finance_manager, auditor; `procurement:write`: order_manager).
