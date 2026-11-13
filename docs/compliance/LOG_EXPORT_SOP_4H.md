# SOP: authority log request, 4-hour target

The system measures received -> delivered against a 4-hour deadline (`LOG_EXPORT_SLA_HOURS`). Alerts fire at `LOG_EXPORT_ALERT_MINUTES` before the deadline and on breach (audit event, log line, outbox email to the support address). Run `node scripts/log-sla-check.js` every 5 minutes.

1. **Receive.** Verify the request is genuine and the authority is entitled (legal basis). Staff with `audit:export`: `POST /admin/log-requests` with reference, authority, legal basis and scope (time range plus optional category, user, request id, correlation id, provider, provider reference). Clock starts.
2. **Authorise** (`/authorize`). With `LOG_EXPORT_REQUIRE_SECOND_APPROVER=true` a different person must approve.
3. **Collect** (`/collect`). Keyset-paged read of the registered sources; chain verification runs; unavailable sources are recorded as declared gaps.
4. **Review** (`/review`). Check scope against the order. Reject (`/reject`, reason required) if it is too broad or unlawful.
5. **Generate** (`/generate`). Encrypted files, manifest with plaintext and stored SHA-256, incident summary. An integrity gate re-hashes files against the manifest.
6. **Deliver** (`/deliver`) through the channel the authority specified. Share the key out of band. Recipient decrypts with `scripts/log-export-decrypt.js`.
7. **Report**: `GET /admin/log-requests` shows each request's timeline and SLA result.

Each step is a guarded state change with its own timestamp and an audit event. Exports are not stored in git (`data/log-exports/` is ignored). External logs (nginx, PostgreSQL, platform stdout) are outside the application and must be added manually; the manifest lists them as gaps.
