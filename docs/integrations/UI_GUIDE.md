# Screens for GST, DigiLocker, eSign, consent and compliance

All screens are added in new files (`account/trust.js`, `admin/trust.js`) that load after the existing scripts, use the existing design system and light/dark theme, and obey the existing strict page rules (no inline scripts; the admin console also forbids inline styles). Existing tabs and behaviour are unchanged.

## Customer portal (`/account/`)
| Tab | What it does |
|---|---|
| Verification | GST check form, results with plain-language reasons, "this is my business" confirmation; DigiLocker link, share documents, disconnect |
| Agreements | List of agreements sent to the customer, download, review and sign through eSign, cancel a pending signing, download the signed copy once verified |
| Privacy | The five consent purposes, each with its notice text, grant, decline or withdraw. A banner says the notices are drafts |
| Sign-in page | "Sign in with DigiLocker" appears only when DigiLocker is switched on |

When a service is not configured, its section shows "not switched on yet" and the form is disabled. Nothing is faked.

## Admin console (`/admin/`)
| Tab | Roles | What it does |
|---|---|---|
| GST review | super admin, auditor (view), sales manager | Queue of verifications needing a person; approve or reject with a required note |
| Agreements & eSign | super admin | Search a customer, upload an agreement PDF, send it for signing; review signed copies that could not be verified automatically |
| Audit & log requests | super admin, auditor (search only) | Audit search, chain integrity check, authority log requests with the 4-hour clock, step buttons, encrypted file downloads |
| Compliance | super admin, auditor | Counts and state of the integrations, consents, log-request SLA, retention, and the checklist of decisions still needed |

## Decision gates built into the screens
* eSign agreement types: blocked until `ESIGN_ALLOWED_AGREEMENT_KINDS` lists approved types (advocate decision, register section 8.3).
* GST name mismatches go to staff review instead of auto-verifying (proprietorship legal name vs trade name).
* A verified GSTIN grants no privilege.
* Signed PDFs stay in manual review until a signature verifier is connected.
* Notices keep the DRAFT label until counsel approves wording.

## Testing the screens without any provider
`node` stand-in API plus a headless browser were used to check every screen loads, shows the right disabled state, applies the page security rules, and posts the expected requests. This is not a substitute for testing against the real server and the providers' sandboxes.
