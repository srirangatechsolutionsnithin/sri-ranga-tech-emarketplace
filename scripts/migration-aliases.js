// Historical filenames retained in production schema_migrations after migrations
// 014-016 were renumbered. Never edit the original rows; the runner records the
// canonical filename as an alias and skips reapplying the migration.
export const LEGACY_MIGRATION_NAMES = Object.freeze({
  '015_rfq_status_history.sql': ['014_rfq_status_history.sql'],
  '016_quotation_revision.sql': ['015_quotation_revision.sql'],
  '017_quotation_notes.sql': ['016_quotation_notes.sql'],
});
