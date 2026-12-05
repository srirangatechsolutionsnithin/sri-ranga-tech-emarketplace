# Solution engineering platform

Implements the master implementation prompt using SRTS-FWK-01 (framework) and SRTS-MAN-01 (manual). The framework is **data**, versioned in the database; no taxonomy, resolution, keyword or product mapping is hardcoded in the front end.

## Workflow and gates

Lead (SRE_LED_) → qualified → requirement (SRE_REQ_, customer or internal channel) → discovery (facts tagged by source, progressive questions, clarifications) → explainable MECE classification (machine proposal kept untouched, human decision recorded) → root cause (suspected vs confirmed, evidence needed) → **Customer Requirement Specification, versioned, customer approves = gate 1** → site survey (written authority, review by a second person, customer confirms) → evidence-based design and BOM → technical review (self-review needs a compensating control and 24 h) → customer approves the proposal → **gate 2** → one RFQ into the existing quotation flow (never twice).

Customer approval is only ever given by the customer (online) or recorded by staff with approver name, role and signed evidence. Every decision is an append-only `approval_records` row.

## What is enforced where

| Rule | Where |
|---|---|
| Lead qualified before discovery; no design before gate 1; RFQ only after technical and customer approval | `handlers-staff.js` |
| Approvals, classification machine output, decided CRS, reports, approved solutions and BOM lines are immutable | migration 027 triggers |
| Published framework versions are frozen; one published version | migration 027 |
| Partner/certified brand status needs evidence, date and verifier | DB CHECK + `handlers-framework.js` |
| Hard compatibility constraints reject a product regardless of score | `engine.js` |
| Customer view omits scores, flags, RCA, prices, margins | `handlers-customer.js`, `documents.js` |
| Unproven hardware stays optional until a cause is confirmed with evidence | `engine.js` (`evidence` mode) |

## Known limits (stated honestly)

- Framework v1 is seeded as **draft / proposed**: the source is a draft awaiting proprietor review. Keywords, the class-to-resolution mapping and survey triggers are proposed design decisions. Publishing needs a super administrator.
- The catalogue has no structured specifications. Specs derived from product names are flagged unverified and need a datasheet check before a line is verified.
- Several categories have no catalogue product (UTM, UPS, NAS, NVR, rack items, EDR, e-mail security). They appear as catalogue gaps, sourced separately, never in an RFQ.
- Classification is deterministic and rule based. There is no model call.
- Vendor authorisations are not claimed; all brands are `sourced_via_distributor` or open source.
- No PDF export yet; documents are structured records shown in the workspace.
