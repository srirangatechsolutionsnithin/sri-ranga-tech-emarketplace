-- Optional customer-facing notes printed on the quotation PDF. Additive.
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS notes text;
