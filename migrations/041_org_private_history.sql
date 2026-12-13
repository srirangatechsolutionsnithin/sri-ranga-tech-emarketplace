-- An existing customer account can join an organisation and choose whether its earlier quotes and orders come along.
--   history_before IS NULL      -> everything the member has (earlier and later) is visible to the organisation by role, as for every member today.
--   history_before = <join time> -> what the member created BEFORE that moment stays private to them; what they create from then on is shared as usual.
-- Additive: existing members keep NULL, so nothing changes for them.
ALTER TABLE org_members ADD COLUMN IF NOT EXISTS history_before timestamptz;
CREATE INDEX IF NOT EXISTS org_members_private_history ON org_members(user_id) WHERE history_before IS NOT NULL;

-- Used by the customer record queries: ids[1] is always the person asking (see src/orgs.js). A record is hidden from a colleague only when its
-- owner chose to keep earlier records private and the record is older than that choice. Owners always see their own.
CREATE OR REPLACE FUNCTION org_row_visible(owner uuid, created timestamptz, ids uuid[]) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT owner = ids[1] OR NOT EXISTS (SELECT 1 FROM org_members m WHERE m.user_id = owner AND m.history_before IS NOT NULL AND created < m.history_before)
$$;
