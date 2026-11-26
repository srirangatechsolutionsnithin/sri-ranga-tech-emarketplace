# Implementation Plan

Status legend: DONE = built and tested in this repo; BUILT-UNTESTED = written but could not be executed here; BLOCKED = needs external approval or credentials.

## Principles
1. Additive only. Existing tables, routes, UI and tests are not changed in behaviour. The only edits to existing files are: mount points in `src/app.js`, new env keys in `src/config.js`, new permission strings in `src/security.js`, a production guard on `migrate({reset})`, and docs/CI entries.
2. No invented provider contracts. Each provider sits behind an adapter interface. Until the approved API specification and credentials are supplied the real adapter reports `provider_not_configured`, the feature returns `PENDING/REQUIRES_MANUAL_REVIEW`, never `VERIFIED`. A mock provider implements the same interface for tests only and cannot be selected when `NODE_ENV=production`.
3. Government identifiers are masked in logs; full payloads are never stored.

## Phases
| Phase | Scope | Deliverables |
|---|---|---|
| 1 | Audit | This folder's audit docs |
| 2 | Baseline security | request id middleware, redaction, production guard on reset, security events for denials/lockout/logout, AES-256-GCM helper |
| 3 | Logging and 4-hour export | migration 007 (`audit_events` hash chain, append-only triggers, mirror of legacy `audit_log`, `log_export_requests`), structured logger, export with manifest, SLA tracking and alert script, admin API, SOP |
| 4 | GST | migration 008, `src/integrations/gst/`, `POST /api/v1/verification/gst`, status model, manual review queue |
| 5 | DigiLocker login | OAuth2 code + PKCE + state/nonce transaction store, callback validation, account linking rules |
| 6 | DigiLocker documents and consent | consent records per purpose, document request and metadata-only storage |
| 7 | eSign | agreements, SHA-256, ESP adapter, callback verification, idempotency, signed document verification hook |
| 8 | Admin monitoring | read-only admin endpoints and a "Compliance" view in the existing admin console, same design system |
| 9 | Tests and docs | node:test suites, integration test report, DPDP/consent/retention docs |
| 10 | Sandbox and readiness | checklist of external approvals |

## New modules
`src/logging/{context,redact,logger,audit,export,sla}.js`, `src/integrations/{http,status}.js`, `src/integrations/gst/*`, `src/integrations/digilocker/*`, `src/integrations/esign/*`, `src/routes/*.js`.

## Database (all additive, with matching `migrations/down/NNN_*.down.sql`, which the runner ignores)
007 audit_events, log_export_requests; 008 integration_transactions, business_verifications; 009 consent_records, digilocker_transactions, digital_documents; 010 agreements, esign_requests, signed_documents.

## Required external approvals
See `docs/compliance/REGULATORY_REQUIREMENTS.md` (API Setu subscription per API, DigiLocker requester onboarding, ASP onboarding with an ESP, CERT-In POC).

## Testing strategy
`node:test`. Pure logic and provider adapters use injected `fetch`. SQL (migrations, triggers, hash chain, immutability) is tested against a real PostgreSQL 16 started from the local binaries. No live government calls in CI. Tests that need `express`/`pg`/`argon2` run in CI where `npm ci` works; here they are reported as not run.

## Deployment
New env keys are optional and default to "disabled". Migrations run through the existing `scripts/migrate.js`. See `docs/deployment/PRODUCTION_DEPLOYMENT_CHECKLIST.md`.

## Update: user interface and decision gates (2026-11-17)
Portal and admin screens, a decisions checklist (`GET /api/v1/admin/compliance/decisions`), agreement upload by raw PDF, a reviewer route for unverified signed copies, and an eSign agreement-type gate were added. See docs/integrations/UI_GUIDE.md.

## Update: v0.9 hardening merged (2026-11-18)
The v0.9 hardening release (MFA backup codes, TOTP replay protection, idle timeouts, `__Host-sid` cookie in production, password change, data export and erasure request, live refresh, lint, ZAP workflow) was merged on top of this work. Interactions handled: its migration was renumbered 007 -> 011 (007 is the audit chain); the DigiLocker login session uses the same cookie name helper; log redaction drops backup codes; the data export also includes consents, GST checks, DigiLocker metadata and agreements; the four intentionally public integration routes were added to the security test's public list.
