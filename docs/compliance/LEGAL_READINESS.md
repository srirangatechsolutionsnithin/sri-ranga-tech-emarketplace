# Legal readiness and consent wording (working paper)

**Status:** research summary prepared January 2027 for the proprietor. **This is not legal advice and not a legal confirmation.** No lawyer has reviewed it. Statements about the law come from public sources and must be re-checked before relying on them. Nothing here changes the DRAFT label on the consent notices; only the proprietor can approve wording (see `src/compliance/decisions.js`, item `consent-notices`).

## 1. What applies to Sri Ranga Tech Solutions (India, B2B/B2C online seller)

| Law | What it asks for | When | Where the site stands |
|---|---|---|---|
| Digital Personal Data Protection Act 2023 and DPDP Rules 2025 (notified Nov 2025) | Rule 3 notice (plain language, itemised data, specific purpose, how to withdraw consent, how to exercise rights, how to complain to the Board); Rule 6 security safeguards (encryption, access control, logs, backups; logs kept at least one year); Rule 7 breach intimation (affected people without delay, Board within 72 h); Rule 8 erasure and retention | Board provisions in force; Consent Manager provisions about Nov 2026; substantive duties about **13 May 2027** | Consent records store wording version + SHA-256; audit chain; encrypted log exports; grievance officer on legal pages. Gaps: final approved notice wording, breach runbook, retention schedule sign-off, encrypted off-site backups |
| CERT-In Directions (28 Apr 2022) | Report listed incidents within 6 h; keep ICT logs 180 days (in India); NTP clock sync; name a point of contact | In force | 180-day log retention and 4-hour export SOP exist (`LOG_EXPORT_SOP_4H.md`). Gaps: name the CERT-In contact and confirm VM/log location is in India |
| Consumer Protection (E-Commerce) Rules 2020 | Show legal name, address, contact and grievance officer; acknowledge complaints in 48 h and resolve in one month; price and seller transparency | In force | Legal pages show seller, GSTIN, address and grievance officer (Nithin P) with 48 h / one month. Keep them accurate |
| IT Act 2000 s.43A and SPDI Rules 2011 | Reasonable security practices and a privacy policy | Until DPDP substantive duties start | Privacy policy page exists |
| GST law | Tax invoices, GSTR filing | In force | GSTIN shown; GST portal integration stays disabled until provider approval |
| Aadhaar/eSign/DigiLocker provider terms | Separate approvals and agreements with each provider | Before switching on | Integrations ship disabled |

## 2. Honest final view

* The consent *mechanics* in the portal (purpose-wise, versioned, hash-stamped, withdrawable, audited) match what the DPDP Rules expect.
* The *wording* below follows Rule 3 and is reasonable to use as a starting point, but I cannot certify it. With no lawyer available, the practical safe path is:
  1. Use the wording below, keep plain language, and have the proprietor read and approve it personally.
  2. Keep DigiLocker, GST and eSign **off** until each provider has approved the business and you have their wording requirements.
  3. Book a one-time lawyer review (a few hours of a privacy/IT lawyer) before **13 May 2027** or before any real customer data beyond basic account/quote details is collected, whichever is first.
  4. Do not claim "fully DPDP compliant" anywhere on the site. "Designed to support DPDP requirements" is accurate.
* Do not invent legal values: the Data Protection Board complaint address, the CERT-In contact and any registration numbers must come from the official sites when you confirm them.

## 3. Recommended wording (proposal, not approved)

Each notice should be shown standalone, before the checkbox, with links to the Privacy Policy and the "Withdraw consent" page in Account, Trust. Replace `[...]` only with values the proprietor has confirmed.

**personal_data_processing**
"Sri Ranga Enterprises (trading as Sri Ranga Tech Solutions), Bengaluru, will use your name, email address, phone number, company name, billing/shipping address, GSTIN (if given) and the details of your quotes, orders, support tickets and site assessments to create and run your account, prepare quotes, deliver and support the products and services you request, issue invoices and meet legal obligations. You can withdraw this consent at any time in Account, Trust, as easily as you gave it; we will then stop using your data for these purposes except where the law requires us to keep it, and will erase the rest. You can also ask to access, correct or erase your data, or nominate someone to act for you, by writing to our Grievance Officer, Nithin P, nithin@sri-ranga.com, +91 81477 19129. If unresolved you may complain to the Data Protection Board of India [confirm current complaint method]."

**marketing**
"We would like to email or message you about offers, product updates and news about networking and security products. This is optional and is not needed to use your account. We use your name and contact details only for this. Withdraw any time in Account, Trust or with the unsubscribe link; it takes one click. Rights and complaints: as above."

**digilocker_authentication**
"To verify your identity we will send you to DigiLocker (operated by the Government of India). We receive only [the verified name and the identifier DigiLocker returns; confirm against the provider's current scope] and use it only to verify your identity for this account. We do not receive your DigiLocker password. Withdraw in Account, Trust; rights and complaints: as above."

**digilocker_document_retrieval**
"With your permission, we will fetch the specific document(s) you choose from DigiLocker [list document types, e.g. PAN, GST certificate] for [purpose, e.g. business verification for credit terms]. We keep them only as long as needed for that purpose and the law, then erase them. Withdraw in Account, Trust; rights and complaints: as above."

**esign**
"You agree to sign the named document electronically using an eSign provider [name once contracted]. The provider will process [identity data as per provider terms] to create your signature; we keep the signed document and signing record for [retention period confirmed by the proprietor]. Withdraw before signing in Account, Trust; rights and complaints: as above."

Rule 3 checklist for any final text: plain language; standalone (not buried in terms); itemised data; specific purpose (not "to improve services"); how to withdraw, exercise rights and complain; link to the service.

## 4. To move from DRAFT to approved (proprietor's act)

1. Proprietor edits/approves the text above; fill every `[...]`.
2. Change `src/compliance/notices.js` text and `version` (for example `1.0`), remove the "DRAFT - pending legal review." prefix, and update the tests that assert the DRAFT label. Old consents keep their recorded version and hash, so history stays valid.
3. Mark `consent-notices` as decided in `src/compliance/decisions.js`.
4. Users whose consent was recorded on `0-draft` are asked to re-consent to the new version.

This has deliberately **not** been done in code yet, because it is the approval step only the proprietor can take.

## 5. Other open items (owner: proprietor)

* Name the CERT-In point of contact and register it with CERT-In if required for your category.
* Write a one-page breach runbook: who decides, 6 h CERT-In report, 72 h Board report, notify affected customers.
* Confirm retention periods (`RETENTION_POLICY.md`) and log location in India.
* Encrypt and copy backups off the VM (`docs/testing/BACKUP_SETUP.md`), which also supports DPDP Rule 6.
* Razorpay/payments: get the provider's onboarding and their merchant terms before enabling.

## 6. Sources

DPDP Rules 2025 (MeitY, notified 13–14 Nov 2025); DPDP Act 2023; CERT-In Directions of 28 Apr 2022 and FAQs; Consumer Protection (E-Commerce) Rules 2020; IT Act 2000 s.43A and SPDI Rules 2011. Confirm current text on meity.gov.in, cert-in.org.in and the Gazette.
