// Evidence sources included in a log export besides audit_events. Columns are listed explicitly so sensitive columns
// (encrypted verifiers, tokens) can never leak through "SELECT *". `category` ties a source to the export category filter.
export const SOURCES = [
  { name: 'integration_transactions', table: 'integration_transactions', category: 'api_integration', time: 'created_at', order: 'created_at, id', user: 'user_id', provider: 'provider', providerRef: 'provider_ref', correlation: 'correlation_id', request: 'request_id',
    cols: ['id', 'provider', 'kind', 'user_id', 'status', 'provider_ref', 'http_status', 'duration_ms', 'attempts', 'error_code', 'correlation_id', 'request_id', 'created_at', 'updated_at'] },
  { name: 'gst_verifications', table: 'business_verifications', category: 'gst_verification', time: 'created_at', order: 'created_at, id', user: 'user_id', provider: 'provider', providerRef: 'provider_ref', correlation: 'correlation_id',
    cols: ['id', 'user_id', "regexp_replace(gstin, '^(..).{10}(...)$', '\\1**********\\2') AS gstin_masked", 'registration_status', 'verification_status', 'name_match', 'provider', 'provider_ref', 'api_version', 'failure_code', 'verified_at', 'last_verified_at', 'user_confirmed_at', 'reviewed_by', 'reviewed_at', 'correlation_id', 'created_at', 'updated_at'] },
  { name: 'digilocker_transactions', table: 'digilocker_transactions', category: 'digilocker', time: 'created_at', order: 'created_at, id', user: 'user_id', providerRef: 'provider_ref', correlation: 'correlation_id',
    cols: ['id', 'user_id', 'purpose', 'status', 'expires_at', 'consumed_at', 'provider_ref', 'error_code', 'correlation_id', 'created_at', 'updated_at'] },
  { name: 'digital_documents', table: 'digital_documents', category: 'digilocker', time: 'created_at', order: 'created_at, id', user: 'user_id', providerRef: 'provider_ref', correlation: 'correlation_id',
    cols: ['id', 'user_id', 'business_verification_id', 'doc_type', 'issuer_id', 'status', 'doc_sha256', 'provider_ref', 'failure_code', 'retrieved_at', 'retention_until', 'correlation_id', 'created_at'] },
  { name: 'consent_records', table: 'consent_records', category: 'digilocker', time: 'created_at', order: 'created_at, id', user: 'user_id', correlation: 'correlation_id',
    cols: ['id', 'user_id', 'purpose', 'status', 'notice_version', 'notice_sha256', 'request_id', 'correlation_id', 'created_at'] },
  { name: 'esign_requests', table: 'esign_requests', category: 'esign', time: 'created_at', order: 'created_at, id', user: 'user_id', provider: 'provider', providerRef: 'provider_ref', correlation: 'correlation_id',
    cols: ['id', 'agreement_id', 'user_id', 'provider', 'status', 'provider_ref', 'document_sha256', 'consent_id', 'expires_at', 'initiated_at', 'completed_at', 'error_code', 'correlation_id', 'created_at', 'updated_at'] },
  { name: 'esign_callbacks', table: 'esign_callbacks', category: 'esign', time: 'received_at', order: 'received_at, id', provider: 'provider', providerRef: 'event_id',
    cols: ['id', 'esign_request_id', 'provider', 'event_id', 'valid', 'outcome', 'received_at'] },
  { name: 'signed_documents', table: 'signed_documents', category: 'esign', time: 'created_at', order: 'created_at, id',
    cols: ['id', 'esign_request_id', 'file_id', 'sha256', 'verification_status', 'signature_checked', 'certificate_serial', 'signed_at', 'verified_at', 'created_at'] },
];
// Evidence that lives outside the database. Always declared in the manifest so nobody assumes it was included.
export const EXTERNAL_SOURCES = [
  { name: 'application_stdout', note: 'Structured JSON application logs go to stdout and are retained by the platform log driver / log shipper. Collect them with the platform procedure in LOG_EXPORT_PROCEDURE.md and add them to the package.' },
  { name: 'nginx_access_error_logs', note: 'Web server logs are on the host (/var/log/nginx). Collect per LOG_EXPORT_PROCEDURE.md.' },
  { name: 'postgres_server_logs', note: 'Database server logs are on the database host. Collect per LOG_EXPORT_PROCEDURE.md.' },
];
