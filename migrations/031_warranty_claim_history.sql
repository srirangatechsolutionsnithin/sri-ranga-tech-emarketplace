-- Append-only history of warranty claim status changes, so a customer can follow their claim. Additive.
-- A trigger records every change of claim_status (including the customer raising the claim), so no application path can forget to write it.
BEGIN;
CREATE TABLE IF NOT EXISTS warranty_claim_events (
  id bigserial PRIMARY KEY,
  warranty_id uuid NOT NULL REFERENCES warranty_records(id),
  from_status text,
  to_status text NOT NULL CHECK (to_status IN ('claimed','in_progress','approved','rejected','resolved','none')),
  actor uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warranty_claim_events_w ON warranty_claim_events(warranty_id, id);

CREATE OR REPLACE FUNCTION log_warranty_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO warranty_claim_events(warranty_id, from_status, to_status, actor)
  VALUES (NEW.id, OLD.claim_status, NEW.claim_status, nullif(current_setting('srts.actor', true), '')::uuid);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS warranty_records_log_claim ON warranty_records;
CREATE TRIGGER warranty_records_log_claim AFTER UPDATE OF claim_status ON warranty_records FOR EACH ROW WHEN (OLD.claim_status IS DISTINCT FROM NEW.claim_status) EXECUTE FUNCTION log_warranty_claim();

CREATE OR REPLACE FUNCTION warranty_claim_events_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'warranty_claim_events is append-only'; END $$;
DROP TRIGGER IF EXISTS warranty_claim_events_no_change ON warranty_claim_events;
CREATE TRIGGER warranty_claim_events_no_change BEFORE UPDATE OR DELETE ON warranty_claim_events FOR EACH ROW EXECUTE FUNCTION warranty_claim_events_immutable();

-- Claims raised before this migration get a first entry from their recorded claim time.
INSERT INTO warranty_claim_events(warranty_id, from_status, to_status, created_at)
SELECT id, 'none', claim_status, coalesce(claimed_at, updated_at) FROM warranty_records
WHERE claim_status <> 'none' AND NOT EXISTS (SELECT 1 FROM warranty_claim_events e WHERE e.warranty_id = warranty_records.id);
COMMIT;
