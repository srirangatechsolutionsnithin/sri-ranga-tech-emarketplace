# Regulatory Requirements Register

This is an engineering register, **not legal advice**. Dates and clauses were written from the model's knowledge (cutoff June 2026) and were **not re-verified against the official gazette text in this session** (no web access was used). Each row must be confirmed by Sri Ranga's counsel / CA before relying on it.

| Source | Requirement relevant to this project | How the design addresses it | To confirm |
|---|---|---|---|
| CERT-In Directions, 28 Apr 2022 (s.70B(6) IT Act) | Report specified cyber incidents to CERT-In within 6 hours of noticing; keep ICT system logs for a rolling 180 days **within India**; sync clocks to NTP (NIC/NPL or equivalents); designate a Point of Contact | Hash-chained `audit_events`, UTC timestamps, retention setting default 180 days with legal-hold override, in-India storage requirement in deployment checklist, incident plan with 6-hour clock, POC field in SOP | Whether Sri Ranga is a covered entity for each clause; hosting region of the DB and log store; NTP source |
| Digital Personal Data Protection Act, 2023 | Notice, purpose-limited consent, withdrawal, data principal rights, breach notice to Board and principals, retention limits, children's data | Separate consent records per purpose, withdrawal endpoint, retention matrix, redaction | Which provisions are in force today versus on a later commencement date |
| DPDP Rules, 2025 | Operational detail (notice content, consent managers, breach intimation, security safeguards, phased commencement) | Mapped in `DPDP_COMPLIANCE_MATRIX.md` with an "in force?" column left for counsel | **Exact commencement dates per provision** |
| IT Act 2000 s.43A / SPDI Rules 2011 | Reasonable security practices for sensitive personal data | Encryption at rest helper, access control, audit | Superseded or retained alongside DPDP |
| GST law (CGST Act, GSTIN structure) | GSTIN is 15 characters; registration status is held by GSTN | Format check exists; status only from an approved provider | Which channel Sri Ranga may legally use to query GSTN |
| IT Act 2000 s.3A and Second Schedule; CCA eSign guidelines | Electronic signature via licensed ESP, ASP onboarding agreement with an ESP, audit of ASP | Adapter only; no own signing; callback verification; documents private | ASP onboarding, ESP contract, whether Aadhaar-OTP or other eKYC mode, ASP audit requirement |
| API Setu terms | Publisher approval per API, purpose limitation, consumer registration is not blanket access | Each module ships disabled, "awaiting approval" until credentials supplied | Per-API approval status for GST, DigiLocker requester, others |
| DigiLocker partner policy | Requester/partner onboarding, consent-based access, no storage beyond permitted purpose | Consent records, minimal metadata, token revocation | Requester approval, whether MeriPehchaan is the login route |

## Items that cannot be satisfied by code alone
1. API Setu / publisher subscription approvals for each API.
2. DigiLocker requester or partner onboarding.
3. ASP onboarding with an eSign Service Provider and any required ASP audit.
4. A named security Point of Contact and registered CERT-In reporting channel.
5. Counsel-approved privacy notice, consent text and retention schedule.
6. Production hosting inside India for logs and (as advised) personal data.
