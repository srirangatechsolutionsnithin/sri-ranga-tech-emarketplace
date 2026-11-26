# DPDP Act 2023 mapping and consent design (engineering view; not legal advice)

| Principle | Implementation | Gap / action |
|---|---|---|
| Consent, specific and unbundled | `consent_records`, one purpose per record: digilocker_authentication, digilocker_document_retrieval, personal_data_processing, esign, marketing; granted, declined, withdrawn; notice version and hash stored | Notice wording is a **draft pending legal review**; add language versions as required |
| Withdrawal as easy as giving | `POST /consents/:purpose/withdraw`; DigiLocker withdrawal revokes the link | Add UI in portal |
| Purpose limitation | Each integration checks its own purpose before acting | none |
| Data minimisation | DigiLocker: metadata and hash only; HMAC subject; GSTIN masked in logs | none |
| Security safeguards | See SECURITY_IMPLEMENTATION.md | pen-test pending |
| Retention | RETENTION_POLICY.md | purge procedure pending |
| Breach intimation | INCIDENT_RESPONSE_PLAN.md | Board/person notification process to be confirmed by counsel |
| Grievance, access, correction | not built in this change | Product/legal decision |

Commencement dates and rules (Rules 2025) should be confirmed by counsel; this repository does not claim DPDP compliance.

## Dates and roles from the company's India Compliance Register (SRTS-MAN-02 v01, 9 Nov 2026 research)
* DPDP Rules 2025 were notified 13 Nov 2025 (G.S.R. 846(E)). As reported: Rule 4 (consent managers) after one year (about 13-14 Nov 2026); the operative duties (Rules 3, 5 to 16, 22, 23) after 18 months (about 13-14 May 2027). The register itself says the exact dates must be confirmed in the Gazette and by the advocate.
* SRTS is a data fiduciary for its own leads, customers, staff and referrers, and generally a processor when it works in a customer's systems. This application handles the first role. Customer-side processing is covered by the DPA (SRTS-AGR-16), not by this code.
* The register's to-do list before May 2027 includes a privacy notice on the website form and a breach procedure in SRTS-FRM-17. The consent screens in the portal are the application-side part; the website form notice is separate.
