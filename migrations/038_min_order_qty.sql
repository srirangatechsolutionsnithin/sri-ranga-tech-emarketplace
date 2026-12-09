-- Optional minimum order quantity per catalogue product (1 = no minimum). Additive; existing rows keep 1, so nothing changes until staff set a value.
ALTER TABLE products ADD COLUMN IF NOT EXISTS min_order_qty int NOT NULL DEFAULT 1 CHECK (min_order_qty BETWEEN 1 AND 10000);
