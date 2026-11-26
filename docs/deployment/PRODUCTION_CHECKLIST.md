# Production deployment checklist

- [ ] Run `npm ci`, `npm test`, `npm audit` in CI with PostgreSQL and `psql` available (the new SQL tests need the client).
- [ ] Back up the database, then `npm run migrate` (007 to 011 are additive; 007 to 010 have reverse scripts in `migrations/down/`; 011 is the v0.9 hardening migration: TOTP replay guard, session idle timeout, MFA backup codes). Never run `migrate reset` (blocked in production).
- [ ] Generate and store in a secrets manager: `APP_DATA_KEY`, `DIGILOCKER_SUBJECT_KEY`, `LOG_EXPORT_KEY`. Back them up separately; losing `LOG_EXPORT_KEY` makes exports unreadable.
- [ ] `NODE_ENV=production`, `LOG_RETENTION_DAYS>=180`, servers on NTP, database and log storage located in India.
- [ ] Schedule `node scripts/log-sla-check.js` every 5 minutes.
- [ ] Ship stdout, nginx and PostgreSQL logs to retained storage for 180+ days; record chain head periodically.
- [ ] Enable each integration only after approval: set its `*_ALLOWED_HOSTS` and endpoints from the provider's documents; run the provider's sandbox tests manually.
- [ ] Inject a signature verifier before relying on eSign `VERIFIED`.
- [ ] Legal sign-off on consent notices and agreement templates.
- [ ] Name the CERT-In point of contact; test the 6-hour escalation path.
- [ ] Confirm CSP still allows the portal pages (no inline script was added).
- [ ] Rollback: disable by clearing provider env vars; schema stays (additive).
