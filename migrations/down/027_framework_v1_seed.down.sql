-- Removes the seeded framework v1 and its data (only safe while no requirement references it).
DELETE FROM framework_refs WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1);
DELETE FROM bom_templates WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1);
DELETE FROM architecture_patterns WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1);
DELETE FROM scenarios WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1);
DELETE FROM resolution_components WHERE resolution_id IN (SELECT id FROM resolutions WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1));
DELETE FROM resolutions WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1);
DELETE FROM product_categories WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1);
DELETE FROM problem_classes WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1) AND level>1;
DELETE FROM problem_classes WHERE framework_id=(SELECT id FROM framework_versions WHERE version=1);
DELETE FROM brand_profiles WHERE relationship IN ('sourced_via_distributor','open_source') AND evidence_ref IS NULL;
DELETE FROM framework_versions WHERE version=1;
