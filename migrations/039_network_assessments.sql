-- Customer network assessments (master prompt section 16): what the customer told us, plus the preliminary summary generated from it at the time.
-- The summary is a planning aid built by rules in src/assessment.js; nothing here is a survey result. Additive; existing tables are untouched.
CREATE TABLE IF NOT EXISTS network_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id),
  org_name text NOT NULL CHECK (length(org_name) BETWEEN 1 AND 200),
  users_count integer NOT NULL CHECK (users_count BETWEEN 1 AND 100000),
  locations integer NOT NULL CHECK (locations BETWEEN 1 AND 1000),
  floors integer NOT NULL CHECK (floors BETWEEN 1 AND 200),
  internet text, router_firewall text, switches text, wifi_problems text, outages text, security_concerns text,
  cctv_cameras integer NOT NULL DEFAULT 0 CHECK (cctv_cameras BETWEEN 0 AND 5000),
  cctv_notes text, server_needs text,
  budget_range text NOT NULL CHECK (budget_range IN ('under_1l','1l_5l','5l_15l','15l_50l','above_50l','not_sure')),
  preferred_date date,
  summary jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS network_assessments_user_idx ON network_assessments(user_id, created_at DESC);
