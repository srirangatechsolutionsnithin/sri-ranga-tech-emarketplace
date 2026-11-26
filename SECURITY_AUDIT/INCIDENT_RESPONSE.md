# Incident response

Extends `docs/security/INCIDENT_RESPONSE_PLAN.md`. Corrected on review: an earlier draft of this page named a `revoked_at` column and an `is_active` flag that do not exist in the schema; the commands below were checked against `migrations/001_init.sql`.

Roles: incident lead (owner), operator, communications.

## Severity
S1 confirmed data exposure or active compromise; S2 credible vulnerability or account-takeover attempt in progress; S3 anomaly under review.

## First 30 minutes
1. Record time, who found it, what was seen. 2. Preserve evidence: copy logs and the audit table before changing anything. 3. Contain (below). 4. Decide severity and who to inform.

## Containment actions
- **Emergency shutdown:** `docker compose -f <compose> stop app mail-worker` (database stays up), or in Cloudflare enable "Under Attack" mode or a block rule for `/`.
- **Revoke all sessions:** `UPDATE sessions SET revoked = true WHERE NOT revoked;` (needs owner approval; everyone must sign in again).
- **Rotate secrets:** `SESSION`/`CSRF` secrets, DB passwords, `MFA_ENCRYPTION_KEYS` (add a new key id first, run the encrypt script, then remove the old key), Razorpay keys and webhook secret, SMTP password. Update env file mode 600 and redeploy.
- **Disable a staff account:** the schema has no deactivation flag (finding F-16). Workaround: `UPDATE users SET locked_until = '2999-12-31' WHERE lower(email) = lower('<address>');` then `UPDATE sessions SET revoked = true WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('<address>'));`. The lock stops sign-in; the revoke ends open sessions. Check afterwards that a sign-in attempt is refused. Deleting the user also works but removes the link to audit history.
- **Block abusive IPs:** Cloudflare firewall rule, not application code.

## Recovery
Restore from the last verified backup only if data integrity is in doubt (`BACKUP_AND_RECOVERY.md`); verify the audit-chain check afterwards; redeploy the last known good image.

## Notification
Assess legal duties under the DPDP Act 2023 and any contractual or Razorpay obligations with qualified advice; this document does not state them. Keep a timeline.

## After
Written post-incident review within 5 working days: cause, impact, fix, regression test, follow-ups.
