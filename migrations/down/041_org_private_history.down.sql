DROP FUNCTION IF EXISTS org_row_visible(uuid, timestamptz, uuid[]);
DROP INDEX IF EXISTS org_members_private_history;
ALTER TABLE org_members DROP COLUMN IF EXISTS history_before;
