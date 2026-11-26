-- Service-request category: installation and AMC requests are tickets with a category.
-- Existing tickets become 'general', so current behaviour is unchanged.
ALTER TABLE tickets ADD COLUMN category text NOT NULL DEFAULT 'general'
  CHECK (category IN ('general','installation','amc','warranty'));
CREATE INDEX tickets_category_idx ON tickets(category, status);
