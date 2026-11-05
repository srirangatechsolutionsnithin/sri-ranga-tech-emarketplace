ALTER TABLE orders ADD COLUMN gateway_order_id text UNIQUE;
-- Money actually received. gateway_payment_id is unique per provider, which makes verify + webhook idempotent.
CREATE TABLE payments(provider text NOT NULL, gateway_payment_id text NOT NULL, order_id uuid NOT NULL REFERENCES orders, amount_paise bigint NOT NULL CHECK (amount_paise > 0), received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (provider, gateway_payment_id));
CREATE INDEX payments_order ON payments(order_id);
