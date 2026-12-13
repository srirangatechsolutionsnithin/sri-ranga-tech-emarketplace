ALTER TABLE report_schedules DROP COLUMN IF EXISTS attach_csv;
ALTER TABLE outbox DROP COLUMN IF EXISTS attachment_text, DROP COLUMN IF EXISTS attachment_name;
