-- Internal procurement per order (staff only): supplier, supplier SKU, purchase order reference, purchase cost, confirmation, tracking. Additive.
-- Never exposed to customers: it has its own routes behind procurement:* permissions and is not joined into any customer-facing query.
CREATE TABLE IF NOT EXISTS order_procurement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  vendor_id uuid REFERENCES vendors(id) ON DELETE SET NULL,
  supplier_sku text CHECK (supplier_sku IS NULL OR length(supplier_sku) <= 120),
  po_reference text CHECK (po_reference IS NULL OR length(po_reference) <= 120),
  purchase_cost_paise bigint CHECK (purchase_cost_paise IS NULL OR purchase_cost_paise >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','po_created','supplier_processing','shipped_to_us','received','cancelled')),
  expected_dispatch_date date,
  supplier_confirmed_at timestamptz,
  supplier_tracking_number text CHECK (supplier_tracking_number IS NULL OR length(supplier_tracking_number) <= 120),
  note text CHECK (note IS NULL OR length(note) <= 1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_procurement_order ON order_procurement(order_id, created_at);
