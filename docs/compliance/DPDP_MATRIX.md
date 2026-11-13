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
