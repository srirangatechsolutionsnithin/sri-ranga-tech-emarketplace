-- Goods receipt notes (GRN): what physically arrived from a supplier, recorded by staff. Additive; staff only (procurement:read / procurement:write), never shown to customers.
-- Deliberately flexible: a receipt may be against an order's procurement row or stand alone (stock purchase), may be partial, over or short, may include items that are not in the
-- catalogue (recorded, no stock effect), and splits each line into accepted (added to stock) and rejected (damaged or wrong, not added). A mistaken receipt is voided, never deleted.
CREATE TABLE IF NOT EXISTS goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  vendor_id uuid REFERENCES vendors(id) ON DELETE SET NULL,
  procurement_id uuid REFERENCES order_procurement(id) ON DELETE SET NULL,
  order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
  delivery_note text CHECK (delivery_note IS NULL OR length(delivery_note) <= 120),
  received_on date NOT NULL,
  note text CHECK (note IS NULL OR length(note) <= 1000),
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','voided')),
  void_reason text CHECK (void_reason IS NULL OR length(void_reason) <= 500),
  voided_at timestamptz,
  voided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goods_receipts_procurement ON goods_receipts(procurement_id) WHERE procurement_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS goods_receipts_created ON goods_receipts(created_at DESC);
CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id bigserial PRIMARY KEY,
  receipt_id uuid NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  sku text REFERENCES products(sku) ON DELETE SET NULL,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 200),
  qty_accepted int NOT NULL DEFAULT 0 CHECK (qty_accepted BETWEEN 0 AND 1000000),
  qty_rejected int NOT NULL DEFAULT 0 CHECK (qty_rejected BETWEEN 0 AND 1000000),
  serial_numbers text CHECK (serial_numbers IS NULL OR length(serial_numbers) <= 2000),
  note text CHECK (note IS NULL OR length(note) <= 500),
  CHECK (qty_accepted + qty_rejected > 0)
);
CREATE INDEX IF NOT EXISTS goods_receipt_lines_receipt ON goods_receipt_lines(receipt_id);
CREATE INDEX IF NOT EXISTS goods_receipt_lines_sku ON goods_receipt_lines(sku) WHERE sku IS NOT NULL;
-- Ties a stock movement back to the receipt that caused it (stock_movements is append-only; adding a nullable column does not touch existing rows).
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES goods_receipts(id);
