-- Order fulfilment states, customer-visible tracking details and an append-only status history. Additive.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('pending_payment','confirmed','processing','ready_for_dispatch','dispatched','in_transit','delivered','installation_scheduled','installation_completed','completed','cancelled'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS carrier text, ADD COLUMN IF NOT EXISTS tracking_number text, ADD COLUMN IF NOT EXISTS expected_dispatch_date date, ADD COLUMN IF NOT EXISTS expected_delivery_date date;

CREATE TABLE IF NOT EXISTS order_status_history (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id),
  from_status text,
  to_status text NOT NULL,
  actor uuid REFERENCES users(id),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_status_history_order ON order_status_history(order_id, id);

-- Every status change is recorded here, including the payment code's own pending_payment -> confirmed.
-- The application sets srts.actor / srts.note inside its transaction; system changes leave them empty.
CREATE OR REPLACE FUNCTION log_order_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO order_status_history(order_id, from_status, to_status, actor, note)
  VALUES (NEW.id, OLD.status, NEW.status, nullif(current_setting('srts.actor', true), '')::uuid, nullif(current_setting('srts.note', true), ''));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS orders_log_status ON orders;
CREATE TRIGGER orders_log_status AFTER UPDATE OF status ON orders FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION log_order_status();

CREATE OR REPLACE FUNCTION order_status_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'order_status_history is append-only'; END $$;
DROP TRIGGER IF EXISTS order_status_history_no_change ON order_status_history;
CREATE TRIGGER order_status_history_no_change BEFORE UPDATE OR DELETE ON order_status_history FOR EACH ROW EXECUTE FUNCTION order_status_history_immutable();
