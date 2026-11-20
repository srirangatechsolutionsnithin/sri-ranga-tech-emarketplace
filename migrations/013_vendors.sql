-- Vendor and distributor register (staff-managed). Which supplier can provide which catalogue item, with lead time and notes.
CREATE TABLE vendors(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 200),
  kind text NOT NULL CHECK (kind IN ('vendor','distributor')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','inactive')),
  contact_name text, email text, phone text, gstin text, city text, state text, notes text,
  created_by uuid REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX vendors_gstin_uq ON vendors(gstin) WHERE gstin IS NOT NULL;
CREATE INDEX vendors_status_idx ON vendors(status, kind);
CREATE TABLE vendor_products(
  vendor_id uuid NOT NULL REFERENCES vendors ON DELETE CASCADE,
  sku text NOT NULL REFERENCES products(sku) ON DELETE CASCADE,
  lead_time_days int CHECK (lead_time_days BETWEEN 0 AND 365), note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vendor_id, sku));
CREATE INDEX vendor_products_sku_idx ON vendor_products(sku);
