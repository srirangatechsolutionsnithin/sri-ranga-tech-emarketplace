-- Manual payments by UPI / bank transfer (no payment gateway). Staff configure the receiving details; the customer pays outside this system and submits the
-- bank reference (UTR); finance matches it with the bank statement and approves or rejects. Refunds are recorded the same way (reference of the transfer sent).
CREATE TABLE payment_settings(id boolean PRIMARY KEY DEFAULT true CHECK (id), payee_name text, upi_id text, account_holder text, bank_name text, account_number text, account_type text, ifsc text, branch text, qr_image text CHECK (qr_image IS NULL OR qr_image ~ '^[a-z0-9._-]+\.png$'), instructions text,
 updated_by uuid REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now());
-- Receiving details of the business as given by the owner (editable by a super admin in the console). qr_image is a file in assets/payments/.
INSERT INTO payment_settings(id,payee_name,upi_id,account_holder,bank_name,account_number,account_type,ifsc,branch,qr_image)
VALUES (true,'Sri Ranga Enterprises','9187135151@axl','Sri Ranga Enterprises','Union Bank of India','052621010000176','Current account','UBIN0905267','Sahakarnagar Main, Bengaluru','upi-qr.png');
CREATE TABLE manual_payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders, user_id uuid NOT NULL REFERENCES users,
 method text NOT NULL CHECK (method IN ('upi','bank_transfer')), reference text NOT NULL CHECK (length(reference) BETWEEN 6 AND 40), amount_paise bigint NOT NULL CHECK (amount_paise > 0), paid_on date NOT NULL, payer_note text,
 status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','rejected')), reviewed_by uuid REFERENCES users, reviewed_at timestamptz, review_note text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX manual_payments_order ON manual_payments(order_id);
CREATE INDEX manual_payments_open ON manual_payments(created_at) WHERE status = 'submitted';
-- one bank reference can back only one live submission, so the same transfer can never pay two orders
CREATE UNIQUE INDEX manual_payments_reference_live ON manual_payments(upper(reference)) WHERE status <> 'rejected';
-- refunds recorded by hand: how and when the money was sent back, and the bank reference
ALTER TABLE refunds ADD COLUMN method text CHECK (method IS NULL OR method IN ('upi','bank_transfer')), ADD COLUMN reference text, ADD COLUMN paid_on date, ADD COLUMN note text;
