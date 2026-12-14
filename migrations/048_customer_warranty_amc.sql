-- Customers can register their own warranty records and request an AMC. Additive.
-- A customer-registered warranty is marked source='customer' and stays "unverified" until staff verify it; staff-created records are unchanged (source defaults to 'staff').
-- An AMC request is NOT a contract: staff decide, and the free first-year rule (end-to-end package only) is still enforced where contracts are created.
ALTER TABLE warranty_records
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'staff' CHECK (source IN ('staff','customer')),
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS amc_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text UNIQUE NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  order_id uuid REFERENCES orders(id),
  devices text NOT NULL CHECK (length(devices) BETWEEN 1 AND 2000),
  location text CHECK (location IS NULL OR length(location) <= 200),
  preferred_start date,
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','converted','declined','cancelled')),
  response text CHECK (response IS NULL OR length(response) <= 1000),   -- shown to the customer
  amc_id uuid REFERENCES amc_contracts(id),
  handled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS amc_requests_user ON amc_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS amc_requests_open ON amc_requests(status) WHERE status IN ('open','in_review');
