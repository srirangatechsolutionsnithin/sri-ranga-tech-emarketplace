-- RFQ tracking: wider status set and an append-only status history.
-- Additive and backward compatible: every existing status value ('submitted','quoted','closed') stays valid,
-- existing rows are untouched, and nothing is renamed or dropped.
ALTER TABLE rfqs DROP CONSTRAINT IF EXISTS rfqs_status_check;
ALTER TABLE rfqs ADD CONSTRAINT rfqs_status_check CHECK (status IN (
  'submitted','under_review','distributor_price_pending','availability_pending','quotation_preparation',
  'quoted','revision_requested','accepted','rejected','expired','converted_to_order','closed'));

CREATE TABLE rfq_status_history(
  id bigserial PRIMARY KEY,
  rfq_id uuid NOT NULL REFERENCES rfqs,
  from_status text,
  to_status text NOT NULL,
  actor uuid REFERENCES users,          -- staff member or customer who caused the change
  note text,                            -- internal note, never returned to customers
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX rfq_status_history_rfq ON rfq_status_history(rfq_id, id);

CREATE FUNCTION rfq_status_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'RFQ status history cannot be changed or deleted'; END $$;
CREATE TRIGGER rfq_status_history_no_change BEFORE UPDATE OR DELETE ON rfq_status_history FOR EACH ROW EXECUTE FUNCTION rfq_status_history_immutable();
