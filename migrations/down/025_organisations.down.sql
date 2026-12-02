-- Rollback: members become ordinary individual accounts again. Records keep their user_id, so nothing is lost; invited
-- accounts stay as separate individual accounts (their own records remain theirs).
BEGIN;
DROP TABLE IF EXISTS org_invites;
DROP TABLE IF EXISTS org_members;
DROP TABLE IF EXISTS organisations;
COMMIT;
