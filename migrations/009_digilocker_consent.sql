-- Consent evidence, DigiLocker authorization transactions, account links and document metadata. Additive.
CREATE TABLE consent_records(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('digilocker_authentication','digilocker_document_retrieval','personal_data_processing','esign','marketing')),
  status text NOT NULL CHECK (status IN ('granted','declined','withdrawn')),
  notice_version text NOT NULL, notice_sha256 text NOT NULL,   -- exactly which wording the user saw
  request_id text, correlation_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consent_records_user_purpose ON consent_records (user_id, purpose, created_at DESC);
-- Consent history is evidence: insert-only. A withdrawal is a new row.
CREATE FUNCTION consent_records_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'consent_records is insert-only'; END $$;
CREATE TRIGGER consent_records_no_change BEFORE UPDATE OR DELETE ON consent_records FOR EACH ROW EXECUTE FUNCTION consent_records_immutable();

CREATE TABLE digilocker_transactions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users ON DELETE CASCADE,             -- null for a login that is not linked yet
  purpose text NOT NULL CHECK (purpose IN ('login','link','documents')),
  doc_types text[],                                            -- documents the user consented to fetch (purpose = 'documents')
  state_hash text NOT NULL UNIQUE,                             -- only the hash of the OAuth state is stored
  nonce_hash text,
  code_verifier_enc bytea NOT NULL,                            -- PKCE verifier, AES-256-GCM encrypted
  redirect_uri text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('VERIFIED','PENDING','FAILED','REQUIRES_MANUAL_REVIEW','EXPIRED','CANCELLED')),
  expires_at timestamptz NOT NULL, consumed_at timestamptz,
  provider_ref text, error_code text, correlation_id text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX digilocker_transactions_user ON digilocker_transactions (user_id, created_at);
CREATE INDEX digilocker_transactions_open ON digilocker_transactions (expires_at) WHERE consumed_at IS NULL;

CREATE TABLE digilocker_links(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  subject_hash text NOT NULL UNIQUE,                           -- HMAC of the provider's subject id; the raw id is not stored
  linked_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
  token_enc bytea, token_expires_at timestamptz                -- stays NULL unless token retention is authorised
);
CREATE UNIQUE INDEX digilocker_links_one_active_per_user ON digilocker_links (user_id) WHERE revoked_at IS NULL;

CREATE TABLE digital_documents(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  business_verification_id uuid REFERENCES business_verifications,
  doc_type text NOT NULL, issuer_id text, issuer_name text,
  doc_sha256 text,                                             -- hash of what was retrieved; the document itself is not stored by default
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('VERIFIED','PENDING','FAILED','REQUIRES_MANUAL_REVIEW','EXPIRED','CANCELLED')),
  provider_ref text, failure_code text, correlation_id text,
  retrieved_at timestamptz, retention_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX digital_documents_user ON digital_documents (user_id, created_at);
