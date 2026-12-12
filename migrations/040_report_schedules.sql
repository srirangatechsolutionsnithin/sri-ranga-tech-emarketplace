-- Scheduled report emails: a staff member with report access chooses how often the summary report is emailed and to whom.
-- Additive; no existing table changes. The report itself is built from the same code as the Reports screen.
CREATE TABLE IF NOT EXISTS report_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES users(id),
  frequency text NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly','half_yearly','yearly')),
  recipients text[] NOT NULL CHECK (cardinality(recipients) BETWEEN 1 AND 5),
  active boolean NOT NULL DEFAULT true,
  next_run_at timestamptz NOT NULL,
  last_run_at timestamptz,
  last_period text,
  last_status text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_schedules_due ON report_schedules(next_run_at) WHERE active;
