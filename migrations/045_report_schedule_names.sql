-- Automatic report emails can be given a short name so several schedules are easy to tell apart. Additive and optional.
ALTER TABLE report_schedules ADD COLUMN IF NOT EXISTS name text CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 60);
