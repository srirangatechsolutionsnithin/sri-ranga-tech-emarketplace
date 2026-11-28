-- Warranty records and AMC contracts (staff-managed; customers read their own). Additive.
-- Business rule kept in the schema itself: a FREE first-year AMC is only valid for an installation that took the end-to-end package
-- (supply, installation, configuration, security and support), is linked to a real order, and lasts at most one year. Nothing else can be recorded as free.
CREATE TABLE IF NOT EXISTS warranty_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  order_id uuid REFERENCES orders(id),
  sku text,
  product_name text NOT NULL CHECK (length(product_name) BETWEEN 1 AND 200),
  serial_number text CHECK (serial_number IS NULL OR length(serial_number) <= 120),
  purchase_date date,
  warranty_start date NOT NULL,
  warranty_end date NOT NULL,
  manufacturer_info text CHECK (manufacturer_info IS NULL OR length(manufacturer_info) <= 1000),
  claim_status text NOT NULL DEFAULT 'none' CHECK (claim_status IN ('none','claimed','in_progress','approved','rejected','resolved')),
  claim_note text CHECK (claim_note IS NULL OR length(claim_note) <= 1000),   -- internal, never shown to customers
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (warranty_end >= warranty_start)
);
CREATE INDEX IF NOT EXISTS warranty_records_user ON warranty_records(user_id, warranty_end);
CREATE INDEX IF NOT EXISTS warranty_records_end ON warranty_records(warranty_end);

CREATE TABLE IF NOT EXISTS amc_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text UNIQUE NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  order_id uuid REFERENCES orders(id),
  plan text NOT NULL CHECK (plan IN ('free_first_year','paid')),
  services text[] NOT NULL DEFAULT '{}' CHECK (services <@ ARRAY['supply','installation','configuration','security','support']::text[]),
  start_date date NOT NULL,
  end_date date NOT NULL,
  installation_details text CHECK (installation_details IS NULL OR length(installation_details) <= 2000),
  scope text NOT NULL CHECK (length(scope) BETWEEN 1 AND 2000),
  exclusions text CHECK (exclusions IS NULL OR length(exclusions) <= 2000),
  renewal_status text NOT NULL DEFAULT 'active' CHECK (renewal_status IN ('active','renewal_due','renewed','lapsed','cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date),
  CONSTRAINT amc_free_requires_end_to_end CHECK (plan <> 'free_first_year' OR (order_id IS NOT NULL AND services @> ARRAY['supply','installation','configuration','security','support']::text[] AND end_date <= (start_date + interval '1 year')::date))
);
CREATE INDEX IF NOT EXISTS amc_contracts_user ON amc_contracts(user_id, end_date);
CREATE INDEX IF NOT EXISTS amc_contracts_end ON amc_contracts(end_date);
-- a given order can carry at most one live free first-year AMC
CREATE UNIQUE INDEX IF NOT EXISTS amc_one_free_per_order ON amc_contracts(order_id) WHERE plan = 'free_first_year' AND renewal_status <> 'cancelled';

CREATE TABLE IF NOT EXISTS amc_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amc_id uuid NOT NULL REFERENCES amc_contracts(id),
  sku text,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 300),
  serial_number text CHECK (serial_number IS NULL OR length(serial_number) <= 120),
  location text CHECK (location IS NULL OR length(location) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS amc_devices_amc ON amc_devices(amc_id);

CREATE TABLE IF NOT EXISTS amc_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amc_id uuid NOT NULL REFERENCES amc_contracts(id),
  visit_date date NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','cancelled')),
  summary text CHECK (summary IS NULL OR length(summary) <= 2000),               -- shown to the customer
  internal_note text CHECK (internal_note IS NULL OR length(internal_note) <= 2000), -- staff only
  performed_by uuid REFERENCES users(id) ON DELETE SET NULL,                     -- staff only
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS amc_visits_amc ON amc_visits(amc_id, visit_date);
