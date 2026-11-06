CREATE TABLE credit_notes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number text UNIQUE NOT NULL, invoice_id uuid NOT NULL REFERENCES invoices, issued_on date NOT NULL DEFAULT current_date, reason text NOT NULL,
 taxable_paise bigint NOT NULL, cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL, round_off_paise bigint NOT NULL, total_paise bigint NOT NULL CHECK (total_paise > 0),
 created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX credit_notes_invoice ON credit_notes(invoice_id);
CREATE TABLE credit_note_lines(credit_note_id uuid NOT NULL REFERENCES credit_notes, line_no int NOT NULL, invoice_line_no int NOT NULL, description text NOT NULL, hsn_sac text, qty int NOT NULL CHECK (qty > 0), rate_paise bigint NOT NULL,
 gst_bps int NOT NULL, taxable_paise bigint NOT NULL, cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL, PRIMARY KEY (credit_note_id, line_no));
CREATE TRIGGER credit_notes_no_change BEFORE UPDATE OR DELETE ON credit_notes FOR EACH ROW EXECUTE FUNCTION invoices_immutable();
CREATE TRIGGER credit_note_lines_no_change BEFORE UPDATE OR DELETE ON credit_note_lines FOR EACH ROW EXECUTE FUNCTION invoices_immutable();
CREATE TABLE refunds(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders, credit_note_id uuid NOT NULL REFERENCES credit_notes, provider text NOT NULL, gateway_payment_id text NOT NULL,
 gateway_refund_id text UNIQUE, amount_paise bigint NOT NULL CHECK (amount_paise > 0), status text NOT NULL CHECK (status IN ('pending','processed','failed')), last_error text, created_by uuid REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX refunds_one_active_per_note ON refunds(credit_note_id) WHERE status <> 'failed';
ALTER TABLE orders DROP CONSTRAINT orders_payment_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('unpaid','paid','partially_refunded','refunded'));
