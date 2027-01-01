-- Private, user-scoped workspace data and short-lived encrypted MFA enrollment.
-- Additive migration: existing customer/staff sessions and records remain valid.
ALTER TABLE user_baskets ADD COLUMN revision integer NOT NULL DEFAULT 0;
CREATE TABLE customer_workspace (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('saved','comparison','plan_note','logo')),
  value jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,kind)
);
CREATE TABLE customer_planner_projects (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  mode text NOT NULL CHECK (mode IN ('network','wireless','server','cctv','firewall','small','growing','enterprise')),
  next_version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_planner_owner ON customer_planner_projects(user_id,updated_at DESC);
CREATE TABLE customer_planner_revisions (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES customer_planner_projects(id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  parent integer,
  saved_at timestamptz NOT NULL DEFAULT now(),
  note varchar(160) NOT NULL DEFAULT '',
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 1048576),
  payload text NOT NULL CHECK (octet_length(payload) = bytes),
  UNIQUE(project_id,number)
);
CREATE TABLE customer_mfa_pending (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  secret text NOT NULL CHECK (secret LIKE 'enc1:%'),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0
);
