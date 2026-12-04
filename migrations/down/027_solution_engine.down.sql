-- Rolls back 027. Destroys all solution-engineering data; take a backup first.
DROP TABLE IF EXISTS approval_records, requirement_gates, recommendation_reports, solution_bom_lines, solutions, rca_records, classifications,
  survey_records, crs_versions, clarifications, requirement_files, requirement_facts, requirements,
  framework_refs, bom_templates, architecture_patterns, scenarios, product_mappings, brand_profiles,
  resolution_components, resolutions, product_categories, problem_classes, framework_versions, leads CASCADE;
DROP FUNCTION IF EXISTS approval_records_immutable(), classification_machine_immutable(), crs_decided_immutable(), report_immutable(),
  solution_approved_frozen(), bom_line_frozen(), framework_published_frozen();
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('datasheet','po','ticket','agreement','signed_agreement'));
