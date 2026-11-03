CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, password_hash text NOT NULL,
 role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','super_admin','product_manager','sales_manager','quotation_manager','order_manager','support_engineer','finance_manager','auditor')),
 email_verified boolean NOT NULL DEFAULT false, mfa_secret text, failed_logins int NOT NULL DEFAULT 0, locked_until timestamptz,
 organisation text, phone text, gstin text, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));
CREATE TABLE sessions(id text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, csrf text NOT NULL, expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE tokens(hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, kind text NOT NULL CHECK (kind IN ('verify','reset')), expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE outbox(id bigserial PRIMARY KEY, to_email text NOT NULL, subject text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE products(sku text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('product','service')), section text, brand text, model text, name text NOT NULL, description text,
 hsn_sac text, gst_bps int NOT NULL CHECK (gst_bps BETWEEN 0 AND 2800), list_price_paise bigint CHECK (list_price_paise >= 0), availability text, warranty text, active boolean NOT NULL DEFAULT true,
 search tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(name,'')||' '||coalesce(brand,'')||' '||coalesce(model,'')||' '||coalesce(description,'')||' '||sku)) STORED);
CREATE INDEX products_search_gin ON products USING gin(search);
CREATE INDEX products_name_trgm ON products USING gin(name gin_trgm_ops);
CREATE TABLE counters(key text PRIMARY KEY, val bigint NOT NULL);
CREATE TABLE rfqs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES users, status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','quoted','closed')),
 delivery_location text NOT NULL, gstin text, place_of_supply text NOT NULL, installation boolean NOT NULL DEFAULT false, notes text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX rfqs_user ON rfqs(user_id);
CREATE TABLE rfq_items(rfq_id uuid NOT NULL REFERENCES rfqs ON DELETE CASCADE, sku text NOT NULL REFERENCES products, qty int NOT NULL CHECK (qty BETWEEN 1 AND 10000), PRIMARY KEY (rfq_id, sku));
CREATE TABLE quotations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), rfq_id uuid NOT NULL REFERENCES rfqs, base_number text NOT NULL, revision int NOT NULL, number text UNIQUE NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','rejected','superseded','expired')), valid_until date NOT NULL, payment_terms text NOT NULL, place_of_supply text NOT NULL,
 discount_paise bigint NOT NULL, taxable_paise bigint NOT NULL, cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL, total_paise bigint NOT NULL,
 created_by uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (rfq_id, revision));
CREATE TABLE quotation_lines(quotation_id uuid NOT NULL REFERENCES quotations ON DELETE CASCADE, line_no int NOT NULL, sku text, description text NOT NULL, hsn_sac text, qty int NOT NULL, unit_paise bigint NOT NULL,
 gst_bps int NOT NULL, taxable_paise bigint NOT NULL, cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL, PRIMARY KEY (quotation_id, line_no));
CREATE TABLE orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users, quotation_id uuid UNIQUE NOT NULL REFERENCES quotations, total_paise bigint NOT NULL,
 status text NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','confirmed','processing','dispatched','delivered','cancelled')),
 payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','refunded')), created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX orders_user ON orders(user_id);
CREATE TABLE payment_events(provider text NOT NULL, event_id text NOT NULL, payload jsonb NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (provider, event_id));
CREATE TABLE audit_log(id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), actor uuid, action text NOT NULL, entity text, entity_id text, detail jsonb);
