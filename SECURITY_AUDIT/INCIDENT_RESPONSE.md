# Incident response

Extends `docs/security/INCIDENT_RESPONSE_PLAN.md`. Roles: incident lead (owner), operator, communications.

## Severity
S1 confirmed data exposure or active compromise; S2 credible vulnerability or account-takeover attempt in progress; S3 anomaly under review.

## First 30 minutes
1. Record time, who found it, what was seen. 2. Preserve evidence: copy logs and the audit table before changing anything. 3. Contain (below). 4. Decide severity and who to inform.

## Containment actions
- **Emergency shutdown:** `docker compose -f <compose> stop app mail-worker` (database stays up), or in Cloudflare enable "Under Attack" mode or a block rule for `/`.
- **Revoke all sessions:** `UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL;` (needs owner approval; users must sign in again).
- **Rotate secrets:** `SESSION`/`CSRF` secrets, DB passwords, `MFA_ENCRYPTION_KEYS` (add a new key id first, run the encrypt script, then remove the old key), Razorpay keys and webhook secret, SMTP password. Update env file mode 600 and redeploy.
- **Disable a staff account:** set `is_active=false` and revoke its sessions.
- **Block abusive IPs:** Cloudflare firewall rule, not application code.

## Recovery
Restore from the last verified backup only if data integrity is in doubt (`BACKUP_AND_RECOVERY.md`); verify the audit-chain check afterwards; redeploy the last known good image.

## Notification
Assess legal duties under the DPDP Act 2023 and any contractual or Razorpay obligations with qualified advice; this document does not state them. Keep a timeline.

## After
Written post-incident review within 5 working days: cause, impact, fix, regression test, follow-ups.
