-- Organisations with several contacts (additive). Existing customer accounts are untouched: a customer with no row in
-- org_members behaves exactly as before. Records keep the user_id of whoever created them; an organisation's members
-- see them through org_members, limited by role (see src/orgs.js). One organisation per user.
BEGIN;
CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE org_members (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('org_admin','purchaser','technical','accounts')),
  joined_via text NOT NULL CHECK (joined_via IN ('created','invite')),
  invited_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz   -- a removed member keeps their row so the organisation still sees what they created
);
CREATE INDEX org_members_org ON org_members(org_id);
CREATE TABLE org_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('org_admin','purchaser','technical','accounts')),
  token_hash text NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX org_invites_open ON org_invites(org_id, lower(email)) WHERE accepted_at IS NULL AND revoked_at IS NULL;
COMMIT;
