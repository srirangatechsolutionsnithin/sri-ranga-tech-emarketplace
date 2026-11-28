-- Price classification and last price verification date (master prompt, product catalogue).
-- price_type: indicative = a list price is shown as a guide; quote_required = no price, a quotation is needed;
-- contact_availability = no price shown, availability must be confirmed with us first. (A confirmed quotation price lives on the quotation, not here.)
-- A trigger keeps price_type consistent with list_price_paise for every writer (admin API, seed, tests), so existing code keeps working.
BEGIN;
ALTER TABLE products ADD COLUMN price_type text NOT NULL DEFAULT 'quote_required' CHECK (price_type IN ('indicative','quote_required','contact_availability'));
ALTER TABLE products ADD COLUMN price_verified_on date;
UPDATE products SET price_type = CASE WHEN list_price_paise IS NULL THEN 'quote_required' ELSE 'indicative' END;
ALTER TABLE products ADD CONSTRAINT products_price_type_matches_price CHECK ((price_type = 'indicative') = (list_price_paise IS NOT NULL));
CREATE FUNCTION products_normalise_price_type() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.list_price_paise IS NOT NULL THEN NEW.price_type := 'indicative';
  ELSIF NEW.price_type = 'indicative' THEN NEW.price_type := 'quote_required';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER products_price_type BEFORE INSERT OR UPDATE OF list_price_paise, price_type ON products FOR EACH ROW EXECUTE FUNCTION products_normalise_price_type();
CREATE INDEX products_price_idx ON products(list_price_paise) WHERE list_price_paise IS NOT NULL;
COMMIT;
