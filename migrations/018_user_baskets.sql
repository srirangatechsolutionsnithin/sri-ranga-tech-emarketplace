-- Server-persisted quote basket for signed-in customers (one row per user). Additive: no existing table is altered.
-- The RFQ lifecycle is untouched; a basket is NOT a draft RFQ. SKUs are validated against active products on every write.
CREATE TABLE IF NOT EXISTS user_baskets(
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) <= 50),
  updated_at timestamptz NOT NULL DEFAULT now()
);
