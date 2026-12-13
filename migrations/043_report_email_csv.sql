-- Report emails can carry the figures as a CSV attachment. Additive: the outbox gets an optional attachment (text), and a schedule remembers whether to attach one.
-- Existing schedules keep their current behaviour (no attachment) until someone turns it on.
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS attachment_name text, ADD COLUMN IF NOT EXISTS attachment_text text;
ALTER TABLE report_schedules ADD COLUMN IF NOT EXISTS attach_csv boolean NOT NULL DEFAULT false;
