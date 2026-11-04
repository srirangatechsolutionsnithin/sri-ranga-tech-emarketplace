ALTER TABLE users ADD COLUMN full_name text, ADD COLUMN billing_address text, ADD COLUMN billing_state text, ADD COLUMN billing_pincode text;
ALTER TABLE quotations ADD COLUMN subject text, ADD COLUMN attention text, ADD COLUMN hardware_days int, ADD COLUMN install_days int, ADD COLUMN workmanship_months int;
CREATE TABLE invoices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number text UNIQUE NOT NULL, order_id uuid UNIQUE NOT NULL REFERENCES orders, user_id uuid NOT NULL REFERENCES users,
 issued_on date NOT NULL DEFAULT current_date, buyer_name text NOT NULL, buyer_address text, buyer_state_code text NOT NULL, buyer_gstin text, po_no text, po_date date, transport_mode text, despatch_note text,
 place_of_supply text NOT NULL, gross_paise bigint NOT NULL, discount_paise bigint NOT NULL, taxable_paise bigint NOT NULL, cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL,
 round_off_paise bigint NOT NULL, total_paise bigint NOT NULL, created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE invoice_lines(invoice_id uuid NOT NULL REFERENCES invoices, line_no int NOT NULL, description text NOT NULL, hsn_sac text, qty int NOT NULL, rate_paise bigint NOT NULL, amount_paise bigint NOT NULL,
 gst_bps int NOT NULL, taxable_paise bigint NOT NULL, cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL, PRIMARY KEY(invoice_id,line_no));
-- Issued tax invoices are immutable; corrections need a credit note (not built yet).
CREATE FUNCTION invoices_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'issued invoices cannot be changed or deleted'; END $$;
CREATE TRIGGER invoices_no_change BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION invoices_immutable();
CREATE TRIGGER invoice_lines_no_change BEFORE UPDATE OR DELETE ON invoice_lines FOR EACH ROW EXECUTE FUNCTION invoices_immutable();
