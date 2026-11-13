# Logging policy

* Format: one JSON object per line on stdout (`src/logging/logger.js`) with `ts`, `level`, `component`, `environment`, `request_id`, `correlation_id`.
* Audit events: stored in `audit_events` with actor, role, session reference (hash prefix), IP and user agent (IP can be turned off with `LOG_RECORD_IP=false`), target, action, outcome, provider and provider reference, error code, severity.
* Categories: application, authentication, authorization, security, api_integration, gst_verification, digilocker, document_access, esign, admin, infrastructure, deployment, business.
* Never logged: passwords, OTPs, tokens, auth codes, cookies, card data, Aadhaar numbers, full PAN, document contents, provider secrets. Redaction runs on every audit detail and log field.
* Clock: servers must run NTP-synchronised time (CERT-In direction). `at` is database time.
* Legacy `audit_log` rows are mirrored automatically into the chain.
* Not captured by the application and therefore declared as gaps in every export: nginx/ingress logs, PostgreSQL server logs, process stdout held by the platform. Operators must retain those separately for the same period.
