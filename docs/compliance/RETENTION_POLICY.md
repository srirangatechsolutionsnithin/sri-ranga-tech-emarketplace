# Retention policy and matrix

| Data | Retention | Basis / note |
|---|---|---|
| `audit_events` (ICT / security logs) | at least 180 days rolling, in India (`LOG_RETENTION_DAYS`, minimum 180 enforced in production) | CERT-In 2022 directions |
| Integration transactions | with the audit chain | troubleshooting and evidence |
| Consent records | life of the relationship plus the period counsel advises | insert-only evidence |
| DigiLocker document metadata | `retention_until` = 180 days from retrieval; content not stored | data minimisation |
| GST verification result | while the customer account is active | business need |
| Agreements and signed PDFs | per contract and tax law; counsel to confirm | legal records |
| Log export bundles | until delivery is confirmed, then per counsel; encrypted at rest | evidence handling |

**No automatic deletion job exists yet.** Audit events are append-only by design; purging after the retention period needs a reviewed, audited procedure and is intentionally not automated. Data-principal erasure requests must be assessed against these legal-retention duties.
