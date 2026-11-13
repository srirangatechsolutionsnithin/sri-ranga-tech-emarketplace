# Incident response plan (draft; confirm with counsel)

CERT-In directions of 28 April 2022 require reporting listed cyber incidents within 6 hours of noticing them, keeping ICT logs for a rolling 180 days within India, and nominating a point of contact. Confirm current text with counsel before relying on this.

| Step | Target | Owner |
|---|---|---|
| Detect (alerts: chain verification failure, `high_severity_24h`, callback validation failures, circuit breaker open) | continuous | on-call |
| Triage and classify; start incident record | 1 hour | on-call |
| Report to CERT-In if the event is a reportable category | **within 6 hours of noticing** | security point of contact |
| Contain (disable provider by clearing its config; revoke sessions; rotate keys) | as needed | engineering |
| Preserve evidence: `POST /admin/log-requests` (internal reference), run `verify`, export | before any cleanup | security |
| Notify affected persons / Data Protection Board where the DPDP Act applies | per counsel | legal |
| Post-incident review | 5 working days | all |

Contact details, the CERT-In reporting channel and the named point of contact must be filled in by the company; none are asserted here.
