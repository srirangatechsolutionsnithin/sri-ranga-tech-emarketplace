# Authentication security

| Area | Implementation (read from code) | Status |
|---|---|---|
| Password storage | argon2id, 19 MiB, t=2, p=1, per-user salt | PARTIAL (reviewed, not benchmarked) |
| Password policy | length check and short weak-password list | PARTIAL: no breach list |
| Login | uniform error, dummy hash to equalise timing, per-IP limiter | PARTIAL |
| Lockout | 5 failures lock the account; lock is now revealed only to someone who proves the password (F-01) | PARTIAL (test written, CI only) |
| Alerting | lock writes `auth.account_locked` audit event; staff lock queues an email to support (F-03) | PARTIAL |
| Sessions | 256-bit random token, SHA-256 stored, HttpOnly + Secure + SameSite cookie, idle 2 h customers / 30 min staff, 8 h absolute, rotated on login, revoked on password change | PARTIAL |
| CSRF | per-session token required on state-changing requests | PARTIAL |
| Staff MFA | TOTP with step-reuse block, 8 hashed backup codes; secrets can now be sealed at rest (F-02) | PARTIAL until operator enables keys |
| Password reset / verification | single-use hashed tokens with expiry, generic responses | PARTIAL |
| Step-up for sensitive staff actions | password re-entry within 5 minutes for refunds and credit-note issue (F-08); password only, no second factor; order-status changes not covered | PARTIAL (tests written, CI only) |
| Account deactivation | `users.is_active`, enforced at sign-in, on every request and for reset mail (F-16) | PARTIAL (tests written, CI only) |
| Customer MFA | not offered | NOT APPLICABLE by design, recommend optional TOTP later |

Not tested here: brute-force behaviour on a live instance, session fixation, concurrent-session handling, cookie flags as seen on the wire.
