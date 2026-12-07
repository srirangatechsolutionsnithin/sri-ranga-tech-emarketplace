-- Internal stock on hand per catalogue product, with an append-only movement history. Staff only (procurement:read / procurement:write); not shown to customers and
-- it does not block quotations or orders. Additive.
CREATE TABLE IF NOT EXISTS product_stock (
  sku text PRIMARY KEY REFERENCES products(sku) ON DELETE CASCADE,
  on_hand int NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reorder_level int NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id bigserial PRIMARY KEY,
  sku text NOT NULL REFERENCES products(sku) ON DELETE CASCADE,
  delta int NOT NULL CHECK (delta <> 0),
  balance_after int NOT NULL CHECK (balance_after >= 0),
  reason text NOT NULL CHECK (reason IN ('receipt','issue','adjustment')),
  order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
  note text CHECK (note IS NULL OR length(note) <= 500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_movements_sku ON stock_movements(sku, id DESC);
CREATE OR REPLACE FUNCTION stock_movements_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF; RAISE EXCEPTION 'stock_movements is append-only'; END $$;
DROP TRIGGER IF EXISTS stock_movements_no_change ON stock_movements;
CREATE TRIGGER stock_movements_no_change BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION stock_movements_immutable();
