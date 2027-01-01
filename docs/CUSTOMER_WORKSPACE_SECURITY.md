# Customer workspace and authenticator security

## What synchronises
- The authenticated person's saved products/services, compare shortlist, quote basket, planning handoff note and profile logo now use PostgreSQL; named project versions also use PostgreSQL. RFQs, quotations, orders, invoices, account requirements, support and warranty retain their existing server-side workflows and organisation permissions. A storefront RFQ from a signed-in customer uses the tracked RFQ endpoint; an audit request uses the tracked requirements endpoint.
- Guest lists and guest planner projects stay on that browser. Import the device list explicitly only when it belongs to the signed-in person. For older local planner projects, open the guest version, export editable JSON, sign in, import it, then save a named project. No automatic cross-account import.
- This is synchronisation of intentional account data, not browsing surveillance. Unapplied edits, unsaved projects, private reference blueprints and guest-only local draft recovery are not synchronised. Save named versions before leaving the editor. Version comparisons are read-only and revisions are immutable.
- Workspace writes use owner-scoped server queries, CSRF, account identity checks and revision numbers; a stale browser receives a conflict rather than silently overwriting the other device. Reload to retrieve the latest data. Project limits: 20 projects, 30 versions per project, 1 MiB per version, 20 MiB per account. Logo uploads accept only bounded PNG/JPEG data. Exports include the new saved data, not MFA credentials.

## Customer MFA
Profile → Security & privacy → Two-factor authentication. Re-enter the password, add the setup key manually in a TOTP authenticator (time-based, SHA-1, six digits, 30 seconds), then enter the displayed code. Save the eight one-use recovery codes securely offline. They are shown once. After enrolment, password and fresh TOTP or unused recovery code are required; the current session remains signed in and other sessions are revoked. The DigiLocker callback cannot create a password-only session for an MFA-enabled customer. Disabling requires the password and a new code or unused recovery code. Factor changes are audited and generate an email notification. Recovery codes have 80 bits of randomness and salted Argon2id hashes; existing staff recovery code format and staff MFA policy are unchanged.

Enrolment is optional for existing customers; it fails closed if encrypted TOTP storage is unavailable. The existing MFA keyring must be configured securely on the API host. **Do not replace or discard existing key IDs or values.** Keep all old keys necessary to decrypt staff/customer secrets, follow the existing key rotation procedure, and keep an independently protected recovery copy. No keys, setup codes, customer data or database dumps belong in GitHub, build logs or screenshots. If customers lose both their authenticator and recovery codes, use a documented identity-verification/support process; password reset alone must not remove MFA. TOTP is not phishing-resistant; consider passkeys/WebAuthn in a separately reviewed change.

## Staff provisioning
Do not expose a public administrator registration form or accept a privileged role from public registration. Keep the existing trusted-operator CLI (`npm run staff -- <staff-email> <role>`, in the controlled application environment with the existing protected configuration), mandatory staff MFA and least-privilege roles. Only the owner or a tightly controlled trusted operator should provision the initial super admin or a replacement. Do not send temporary passwords or setup keys through public channels. If a staff invitation workflow is added later, limit it to authorised staff, require fresh MFA, use expiring single-use server-side hashed invitation tokens bound to an approved email and role, enforce approval and audit, and never allow an invitation recipient to choose super_admin. Prefer passkeys for privileged staff in future.

## Rollout checklist
1. Review and run CI against a fresh disposable PostgreSQL instance, including `test/customer-workspace-security.test.js`. Never run the destructive test harness against production.
2. Take a verified backup (database, application data and separately protected encryption keys). Apply additive migration 049 with the existing deployment process before serving the changed API/client. If main has a newer migration, reconcile the numbering first.
3. Verify account exports, role and CSRF checks, two independent browser sessions, same-account conflicts, cross-account access refusal, old guest quote path and project import/export, admin login, password reset and DigiLocker flows.
4. Confirm HTTPS, secure cookies, API rate limits, no-store for private API responses, encrypted VM/database disks and protected encrypted backups, restricted production DB/OS access, monitoring and recovery on the actual deployment. No secrets should be included in audit fields.
5. Check paginators in all three surfaces in both themes/mobile and desktop. Preserve shipped pagination and status styles; only normalise the controls' dimensions.

This change addresses relevant OWASP Top 10:2025 access-control, authentication, cryptographic and security-logging concerns. It is not a certification or a full security audit; production hardening and complete regression testing remain required.

### Production authenticator setup (existing Linux installation)
The message that secure setup is unavailable means the running API has no configured MFA encryption keyring. This is intentional fail-closed behavior, not an incorrect password. Do **not** bypass encryption, invent a key if encrypted records exist, or paste an existing key into chat.

On a healthy installation with migration 049 already applied, with no concurrent deployment, run:
```bash
sudo bash deploy/linux/configure-customer-mfa.sh --config /etc/sri-ranga-emarket/install.conf
```
This local-only procedure checks the restricted production database through the running API before generating a cryptographically random 256-bit key. It refuses to replace a lost key or overwrite a configured ring; it prints no secret. Back up the configured keyring independently in protected storage. Apply migration 050 and recreate the API with the normal update procedure (review backups and approve the migration when prompted):
```bash
sudo bash deploy/linux/update.sh --migrate --config /etc/sri-ranga-emarket/install.conf
```
Existing staff plaintext secrets continue to work; encrypted staff/customer secrets require their original keyring. Follow the existing staff encryption/rotation procedure separately if applicable. If the helper reports an existing runtime keyring or encrypted records but no configuration on disk, restore the original keyring from protected recovery storage; do not generate a new one. Check the actual API health and verify a test customer can generate a setup key, enable MFA, use a fresh code and a recovery code. Do not use production customer accounts for automated tests.

Registration now offers optional authenticator setup after email verification. This non-secret intent follows the account across devices until setup is completed or deferred. Sign-in also offers explicit authenticator/recovery-code fields and optional enrollment after password sign-in. Returning customers with MFA enabled still require a valid second factor; no public flow can grant staff privileges. MFA management is nested under Profile → Security & privacy.
