-- Quotation change notes, customer revision requests and response timestamps. Additive.
ALTER TABLE quotations DROP CONSTRAINT IF EXISTS quotations_status_check;
ALTER TABLE quotations ADD CONSTRAINT quotations_status_check CHECK (status IN ('draft','sent','accepted','rejected','superseded','expired','revision_requested'));
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS change_note text, ADD COLUMN IF NOT EXISTS revision_note text, ADD COLUMN IF NOT EXISTS responded_at timestamptz;
