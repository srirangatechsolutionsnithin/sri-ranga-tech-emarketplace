-- Supplier invoices and payment status against internal procurement rows. Staff only (procurement:read / procurement:write); never exposed to customers. Additive.
CREATE TABLE IF NOT EXISTS supplier_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procurement_id uuid NOT NULL REFERENCES order_procurement(id) ON DELETE RESTRICT,
  vendor_id uuid REFERENCES vendors(id) ON DELETE SET NULL,
  invoice_number text NOT NULL CHECK (length(btrim(invoice_number)) BETWEEN 1 AND 120),
  invoice_date date NOT NULL,
  due_date date,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),          -- total payable including GST, as on the supplier's invoice
  gst_paise bigint NOT NULL DEFAULT 0 CHECK (gst_paise >= 0 AND gst_paise <= amount_paise),
  paid_on date,
  payment_reference text CHECK (payment_reference IS NULL OR length(payment_reference) <= 120),
  note text CHECK (note IS NULL OR length(note) <= 1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (due_date IS NULL OR due_date >= invoice_date),
  CHECK (paid_on IS NULL OR paid_on >= invoice_date)
);
-- The same supplier cannot have the same invoice number recorded twice.
CREATE UNIQUE INDEX IF NOT EXISTS supplier_invoices_vendor_number_uq ON supplier_invoices(vendor_id, lower(btrim(invoice_number))) WHERE vendor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS supplier_invoices_proc ON supplier_invoices(procurement_id);
CREATE INDEX IF NOT EXISTS supplier_invoices_unpaid ON supplier_invoices(due_date) WHERE paid_on IS NULL;
