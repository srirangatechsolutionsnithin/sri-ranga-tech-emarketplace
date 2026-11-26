-- Tamper-evident audit trail and log-export request tracking. Additive: existing audit_log is untouched and is mirrored here.
CREATE TABLE audit_events(
  id bigserial PRIMARY KEY,
  event_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  category text NOT NULL CHECK (category IN ('application','authentication','authorization','security','api_integration','gst_verification','digilocker','document_access','esign','admin','infrastructure','deployment','business')),
  event_type text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('debug','info','notice','warning','error','critical')),
  actor_id uuid, actor_role text, session_ref text, source_ip text, user_agent text,
  request_id text, correlation_id text,
  target_type text, target_id text,
  action text, outcome text NOT NULL DEFAULT 'success' CHECK (outcome IN ('success','failure','denied','pending','error')),
  provider text, provider_ref text, error_code text,
  environment text, component text,
  detail jsonb,
  prev_hash text NOT NULL,
  hash text NOT NULL
);
CREATE INDEX audit_events_at ON audit_events (at);
CREATE INDEX audit_events_category_at ON audit_events (category, at);
CREATE INDEX audit_events_actor_at ON audit_events (actor_id, at) WHERE actor_id IS NOT NULL;
CREATE INDEX audit_events_request ON audit_events (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX audit_events_correlation ON audit_events (correlation_id) WHERE correlation_id IS NOT NULL;
CREATE INDEX audit_events_provider_ref ON audit_events (provider, provider_ref) WHERE provider_ref IS NOT NULL;

-- Canonical text of an event; used for the hash chain and by audit_verify_chain().
CREATE FUNCTION audit_events_canonical(e audit_events) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT concat_ws('|', e.event_id::text, to_char(e.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), e.category, e.event_type, e.severity,
    coalesce(e.actor_id::text,''), coalesce(e.actor_role,''), coalesce(e.request_id,''), coalesce(e.correlation_id,''), coalesce(e.target_type,''), coalesce(e.target_id,''),
    coalesce(e.action,''), e.outcome, coalesce(e.provider,''), coalesce(e.provider_ref,''), coalesce(e.error_code,''), coalesce(e.detail::text,''), e.prev_hash)
$$;

CREATE FUNCTION audit_events_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(7280011);                       -- serialise chain extension
  SELECT hash INTO last_hash FROM audit_events ORDER BY id DESC LIMIT 1;
  NEW.prev_hash := coalesce(last_hash, repeat('0', 64));
  NEW.hash := encode(sha256(convert_to(audit_events_canonical(NEW), 'UTF8')), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER audit_events_chain_t BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION audit_events_chain();

CREATE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit_events is append-only'; END $$;
CREATE TRIGGER audit_events_no_change BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION audit_events_append_only();

-- Returns the first id whose stored hash or link is wrong, or NULL when the chain is intact.
CREATE FUNCTION audit_verify_chain(from_id bigint DEFAULT 0, to_id bigint DEFAULT 9223372036854775807) RETURNS TABLE(checked bigint, first_bad_id bigint) LANGUAGE plpgsql STABLE AS $$
DECLARE r audit_events; prev text; n bigint := 0; bad bigint;
BEGIN
  SELECT hash INTO prev FROM audit_events WHERE id < from_id ORDER BY id DESC LIMIT 1;
  prev := coalesce(prev, repeat('0', 64));
  FOR r IN SELECT * FROM audit_events WHERE id BETWEEN from_id AND to_id ORDER BY id LOOP
    n := n + 1;
    IF r.prev_hash <> prev OR r.hash <> encode(sha256(convert_to(audit_events_canonical(r), 'UTF8')), 'hex') THEN bad := r.id; EXIT; END IF;
    prev := r.hash;
  END LOOP;
  RETURN QUERY SELECT n, bad;
END $$;

-- Carry existing business audit rows into the chain first (original timestamps preserved), then mirror new ones.
INSERT INTO audit_events(at, category, event_type, severity, outcome, actor_id, action, target_type, target_id, detail, component)
  SELECT at, CASE WHEN action LIKE 'auth.%' THEN 'authentication' ELSE 'business' END, action, CASE WHEN action LIKE '%failed%' THEN 'warning' ELSE 'info' END, CASE WHEN action LIKE '%failed%' THEN 'failure' ELSE 'success' END, actor, action, entity, entity_id, detail, 'legacy_audit_log' FROM audit_log ORDER BY id;

-- Mirror every legacy business audit row into the tamper-evident chain without touching existing code.
CREATE FUNCTION audit_log_mirror() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_events(at, category, event_type, severity, outcome, actor_id, action, target_type, target_id, detail, component)
  VALUES (NEW.at, CASE WHEN NEW.action LIKE 'auth.%' THEN 'authentication' ELSE 'business' END, NEW.action, CASE WHEN NEW.action LIKE '%failed%' THEN 'warning' ELSE 'info' END, CASE WHEN NEW.action LIKE '%failed%' THEN 'failure' ELSE 'success' END, NEW.actor, NEW.action, NEW.entity, NEW.entity_id, NEW.detail, 'legacy_audit_log');
  RETURN NEW;
END $$;
CREATE TRIGGER audit_log_mirror_t AFTER INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_mirror();

CREATE TABLE log_export_requests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL,                                    -- authority's reference / ticket number
  requesting_authority text NOT NULL,
  legal_basis text NOT NULL,
  requested_by uuid NOT NULL REFERENCES users,
  scope jsonb NOT NULL,                                       -- from, to, categories, user_id, request_id, correlation_id, provider, provider_ref
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','authorized','collecting','collected','reviewed','exported','delivered','rejected','failed')),
  received_at timestamptz NOT NULL DEFAULT now(),
  deadline_at timestamptz NOT NULL,
  authorized_at timestamptz, authorized_by uuid REFERENCES users,
  collection_started_at timestamptz, collection_completed_at timestamptz,
  review_completed_at timestamptz, reviewed_by uuid REFERENCES users,
  export_generated_at timestamptz, delivered_at timestamptz, delivered_to text, delivery_note text,
  manifest_sha256 text, export_path text, source_gaps jsonb NOT NULL DEFAULT '[]'::jsonb,
  deadline_alerted_at timestamptz, breach_alerted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX log_export_requests_open ON log_export_requests (deadline_at) WHERE status NOT IN ('delivered','rejected','failed');
