-- Rollback: drop the preferences table (everyone receives all mail again).
DROP TABLE IF EXISTS email_preferences;
