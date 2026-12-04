-- Solution engineering framework (migration 027) (SRTS-MAN-01 chapters B-D, SRTS-FWK-01).
-- Additive only: new tables, one widened CHECK on files.kind. No existing row is changed.
-- Reuses: users, products (catalogue), vendors, files, rfqs/rfq_items, audit_log, counters.

-- Chapter B: lead register (SRE_LED_nnnnn). No lead table existed; requirements must keep a Lead ID.
CREATE TABLE leads(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number text UNIQUE NOT NULL,
  user_id uuid REFERENCES users, source text, contact_name text, org_name text, email text, phone text,
  need text, reason text, timeline text, decision_maker text, existing_infrastructure text, budget_note text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','qualifying','qualified','disqualified','converted')),
  qualification jsonb NOT NULL DEFAULT '{}', next_action text, next_action_on date,
  created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX leads_user ON leads(user_id);

-- Versioned, governed framework. Everything below the version is data, not code.
CREATE TABLE framework_versions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version int UNIQUE NOT NULL, label text NOT NULL, source_ref text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','approved','published','deprecated','archived')),
  parameters jsonb NOT NULL DEFAULT '{}', notes text,
  created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid REFERENCES users, published_at timestamptz);
CREATE UNIQUE INDEX framework_one_published ON framework_versions((true)) WHERE status = 'published';

CREATE TABLE problem_classes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), framework_id uuid NOT NULL REFERENCES framework_versions,
  code text NOT NULL, level smallint NOT NULL CHECK (level BETWEEN 1 AND 5), parent_id uuid REFERENCES problem_classes,
  layer text, name text NOT NULL, description text, inclusion text, exclusion text,
  symptoms text[] NOT NULL DEFAULT '{}', root_causes text[] NOT NULL DEFAULT '{}', diagnostic_questions text[] NOT NULL DEFAULT '{}',
  required_evidence text[] NOT NULL DEFAULT '{}', dependencies text[] NOT NULL DEFAULT '{}', business_impact text,
  risk_level text, severity text, urgency text, related_codes text[] NOT NULL DEFAULT '{}', segments text[] NOT NULL DEFAULT '{}',
  resolution_codes text[] NOT NULL DEFAULT '{}', service_categories text[] NOT NULL DEFAULT '{}', srts_capability text,
  keywords text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','deprecated')),
  version int NOT NULL DEFAULT 1, review_date date, UNIQUE (framework_id, code));
CREATE INDEX problem_classes_parent ON problem_classes(parent_id);

CREATE TABLE product_categories(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), framework_id uuid NOT NULL REFERENCES framework_versions,
  code text NOT NULL, name text NOT NULL, kind text NOT NULL DEFAULT 'hardware' CHECK (kind IN ('hardware','software','service','accessory')),
  band_low_paise bigint, band_high_paise bigint, band_note text,
  catalogue_section text, match_include text, match_exclude text, notes text,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','deprecated')), UNIQUE (framework_id, code));

CREATE TABLE resolutions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), framework_id uuid NOT NULL REFERENCES framework_versions,
  code text NOT NULL, class_code text NOT NULL, problem_definition text, symptoms text[] NOT NULL DEFAULT '{}',
  root_causes text[] NOT NULL DEFAULT '{}', diagnostic_questions text[] NOT NULL DEFAULT '{}', evidence_needed text[] NOT NULL DEFAULT '{}',
  validation_criteria text, approach text, architecture_codes text[] NOT NULL DEFAULT '{}', srts_service text,
  hardware_requires_proof boolean NOT NULL DEFAULT true, dependencies text[] NOT NULL DEFAULT '{}', risks text[] NOT NULL DEFAULT '{}',
  constraints text[] NOT NULL DEFAULT '{}', alternatives text[] NOT NULL DEFAULT '{}', success_criteria text, acceptance_criteria text,
  survey_required boolean NOT NULL DEFAULT false, required_approvals text[] NOT NULL DEFAULT '{}', documentation text[] NOT NULL DEFAULT '{}',
  vendor_categories text[] NOT NULL DEFAULT '{}', confidence text NOT NULL DEFAULT 'medium' CHECK (confidence IN ('high','medium','low')),
  technical_reviewer text, version int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','deprecated')), UNIQUE (framework_id, code));

-- Resolution -> product category (or service SKU) mapping: role, condition, quantity method, justification.
CREATE TABLE resolution_components(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), resolution_id uuid NOT NULL REFERENCES resolutions ON DELETE CASCADE,
  category_code text, service_sku text, -- service SKUs are validated against the catalogue by the service layer (catalogue is seeded after migrations)
  role text NOT NULL CHECK (role IN ('mandatory','optional','supporting','alternative')),
  condition text, qty_method text NOT NULL DEFAULT 'fixed:1', justification text,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','deprecated')),
  CHECK ((category_code IS NOT NULL) <> (service_sku IS NOT NULL)));
CREATE INDEX resolution_components_res ON resolution_components(resolution_id);

-- Brand relationship control (manual 6.6 / schedule 8). Authorised/certified status needs evidence.
CREATE TABLE brand_profiles(
  brand text PRIMARY KEY, display_name text NOT NULL,
  relationship text NOT NULL DEFAULT 'sourced_via_distributor' CHECK (relationship IN ('unverified','sourced_via_distributor','open_source','authorised_partner','certified_partner')),
  evidence_ref text, verified_on date, verified_by uuid REFERENCES users,
  best_fit text, licensing text, watch_outs text, typical_use text, in_catalogue boolean NOT NULL DEFAULT false, notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (relationship NOT IN ('authorised_partner','certified_partner') OR (evidence_ref IS NOT NULL AND verified_on IS NOT NULL AND verified_by IS NOT NULL)));

-- Product-level mapping, authored by staff. Specs are never invented: specs_verified is set only after a datasheet check.
CREATE TABLE product_mappings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), framework_id uuid NOT NULL REFERENCES framework_versions,
  sku text NOT NULL REFERENCES products(sku), category_code text NOT NULL, technical_role text,
  mapping_type text NOT NULL DEFAULT 'optional' CHECK (mapping_type IN ('mandatory','optional','alternative')),
  compatibility text, exclusions text, evidence_source text, specs_verified boolean NOT NULL DEFAULT false,
  approval_status text NOT NULL DEFAULT 'proposed' CHECK (approval_status IN ('proposed','approved','rejected')),
  created_by uuid REFERENCES users, approved_by uuid REFERENCES users, approved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (framework_id, sku, category_code),
  CHECK (approval_status <> 'approved' OR (approved_by IS NOT NULL AND evidence_source IS NOT NULL)));

CREATE TABLE scenarios(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), framework_id uuid NOT NULL REFERENCES framework_versions,
  code text NOT NULL, situation text NOT NULL, root_cause text, solution text, primary_class text, contributing_classes text[] NOT NULL DEFAULT '{}',
  segment text, architecture_code text, band_low_paise bigint, band_high_paise bigint, vs_budget text,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','deprecated')), UNIQUE (framework_id, code));

CREATE TABLE architecture_patterns(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), framework_id uuid NOT NULL REFERENCES framework_versions,
  code text NOT NULL, name text NOT NULL, users int, sites int NOT NULL DEFAULT 1, inputs jsonb NOT NULL DEFAULT '{}',
  reference_values jsonb NOT NULL DEFAULT '{}', description text,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','deprecated')), UNIQUE (framework_id, code));

-- Tier BOM templates (framework section 8): category + quantity rule per tier.
CREATE TABLE bom_templates(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), framework_id uuid NOT NULL REFERENCES framework_versions,
  tier text NOT NULL CHECK (tier IN ('budget','professional','advanced')), category_code text NOT NULL, qty_method text NOT NULL DEFAULT 'fixed:1',
  sort int NOT NULL DEFAULT 0, UNIQUE (framework_id, tier, category_code));

-- Narrative reference sections (tiers/TCO, SLA, AMC, procurement, questionnaire, checklists, packages, assumptions).
CREATE TABLE framework_refs(
  framework_id uuid NOT NULL REFERENCES framework_versions, kind text NOT NULL, data jsonb NOT NULL, PRIMARY KEY (framework_id, kind));

-- Requirements (customer self-submission or internal discovery entry feed the same workflow).
CREATE TABLE requirements(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number text UNIQUE NOT NULL,
  lead_id uuid NOT NULL REFERENCES leads, user_id uuid REFERENCES users,
  channel text NOT NULL CHECK (channel IN ('customer','internal')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','needs_clarification','discovery','spec_pending_approval','spec_approved','design','in_review','design_approved','rfq_created','closed','cancelled')),
  title text NOT NULL, description text NOT NULL, segment text, industry text, site_count int NOT NULL DEFAULT 1 CHECK (site_count BETWEEN 1 AND 500),
  user_count int CHECK (user_count BETWEEN 1 AND 100000), domains text[] NOT NULL DEFAULT '{}', answers jsonb NOT NULL DEFAULT '{}',
  framework_id uuid REFERENCES framework_versions, version int NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX requirements_user ON requirements(user_id);
CREATE INDEX requirements_status ON requirements(status);

CREATE TABLE requirement_facts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE,
  key text NOT NULL, value text NOT NULL,
  source text NOT NULL CHECK (source IN ('customer_provided','discovery_observation','survey_observation','verified_fact','assumption','unverified')),
  note text, recorded_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), superseded_by uuid REFERENCES requirement_facts);
CREATE INDEX requirement_facts_req ON requirement_facts(requirement_id);

CREATE TABLE requirement_files(
  requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE, file_id uuid NOT NULL REFERENCES files,
  label text, added_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (requirement_id, file_id));

CREATE TABLE clarifications(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE,
  question text NOT NULL, asked_by uuid REFERENCES users, asked_at timestamptz NOT NULL DEFAULT now(),
  answer text, answered_by uuid REFERENCES users, answered_at timestamptz, origin text NOT NULL DEFAULT 'staff' CHECK (origin IN ('staff','engine')));
CREATE INDEX clarifications_req ON clarifications(requirement_id);

-- Customer Requirement Specification (SRTS-FRM-02 schedule 3): versioned, approval retained, immutable once decided.
CREATE TABLE crs_versions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE,
  version int NOT NULL, content jsonb NOT NULL, content_sha256 text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','approved','rejected','superseded')),
  created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, sent_by uuid REFERENCES users,
  decided_at timestamptz, decided_by uuid REFERENCES users, approver_name text, approver_role text, decision_note text,
  UNIQUE (requirement_id, version));

CREATE TABLE survey_records(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL UNIQUE REFERENCES requirements ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'required' CHECK (status IN ('not_required','required','scheduled','done','reviewed','customer_confirmed')),
  mandatory boolean NOT NULL DEFAULT true, mandatory_reason text, authority_ref text, report jsonb NOT NULL DEFAULT '{}',
  remote_survey_confirmation text, reviewed_by uuid REFERENCES users, reviewed_at timestamptz,
  customer_confirmed_at timestamptz, confirmed_by_name text, updated_by uuid REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now());

-- Classification: machine proposal is retained untouched; the human decision is recorded beside it.
CREATE TABLE classifications(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE,
  item_no int NOT NULL, statement text NOT NULL, framework_id uuid NOT NULL REFERENCES framework_versions,
  machine jsonb NOT NULL, status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','changed','rejected','needs_info')),
  final_code text, secondary_codes text[] NOT NULL DEFAULT '{}', reason text,
  decided_by uuid REFERENCES users, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (requirement_id, item_no),
  CHECK (status IN ('proposed','needs_info') OR (decided_by IS NOT NULL AND reason IS NOT NULL)),
  CHECK (status NOT IN ('accepted','changed') OR final_code IS NOT NULL));

CREATE TABLE rca_records(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE,
  classification_id uuid REFERENCES classifications, current_state text, desired_state text, gap text, cause text NOT NULL,
  cause_status text NOT NULL DEFAULT 'suspected' CHECK (cause_status IN ('suspected','confirmed')), evidence text, impact text,
  resolution_code text, validation text, five_whys text[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cause_status = 'suspected' OR length(coalesce(evidence, '')) > 0));
CREATE INDEX rca_req ON rca_records(requirement_id);

CREATE TABLE solutions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE,
  version int NOT NULL, framework_id uuid NOT NULL REFERENCES framework_versions,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved','rejected','superseded')),
  tier text NOT NULL DEFAULT 'professional' CHECK (tier IN ('budget','professional','advanced')), architecture_code text,
  content jsonb NOT NULL DEFAULT '{}', sizing jsonb NOT NULL DEFAULT '{}', customer_visible boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  submitted_by uuid REFERENCES users, submitted_at timestamptz,
  reviewed_by uuid REFERENCES users, reviewed_at timestamptz, review_note text, compensating_control text,
  customer_decision text CHECK (customer_decision IN ('approved','declined')), customer_decided_at timestamptz, customer_decided_by uuid REFERENCES users,
  customer_approver_name text, customer_approver_role text, customer_decision_note text, customer_evidence_file uuid REFERENCES files,
  rfq_id uuid REFERENCES rfqs, UNIQUE (requirement_id, version));

CREATE TABLE solution_bom_lines(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), solution_id uuid NOT NULL REFERENCES solutions ON DELETE CASCADE, line_no int NOT NULL,
  category_code text, sku text REFERENCES products(sku), description text NOT NULL, qty int NOT NULL CHECK (qty BETWEEN 1 AND 10000), unit text NOT NULL DEFAULT 'each',
  role text NOT NULL DEFAULT 'mandatory' CHECK (role IN ('mandatory','optional','alternative')), technical_justification text,
  mapping_basis text NOT NULL DEFAULT 'manual' CHECK (mapping_basis IN ('approved_mapping','auto_match','manual','catalogue_gap')),
  verified boolean NOT NULL DEFAULT false, verified_by uuid REFERENCES users, verified_at timestamptz,
  calc jsonb NOT NULL DEFAULT '{}', pricing_status text NOT NULL DEFAULT 'quote_required', assumptions text, flags text[] NOT NULL DEFAULT '{}',
  UNIQUE (solution_id, line_no),
  CHECK (mapping_basis = 'catalogue_gap' OR sku IS NOT NULL));

CREATE TABLE recommendation_reports(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE,
  solution_id uuid REFERENCES solutions, version int NOT NULL, framework_id uuid NOT NULL REFERENCES framework_versions,
  content jsonb NOT NULL, content_sha256 text NOT NULL, created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (requirement_id, version));

-- Gates 1-3 and the design/spec approvals evidence; gates 4-7 stay with the existing order/project workflow.
CREATE TABLE requirement_gates(
  requirement_id uuid NOT NULL REFERENCES requirements ON DELETE CASCADE, gate smallint NOT NULL CHECK (gate BETWEEN 1 AND 7),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','passed')), passed_at timestamptz, passed_by uuid REFERENCES users, evidence text,
  PRIMARY KEY (requirement_id, gate));

-- Append-only approval trail for every human decision in the module.
CREATE TABLE approval_records(
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), requirement_id uuid REFERENCES requirements,
  entity text NOT NULL, entity_id text, decision text NOT NULL, from_status text, to_status text,
  actor uuid REFERENCES users, actor_role text, reason text, compensating_control text, detail jsonb);
CREATE INDEX approval_records_req ON approval_records(requirement_id, id);

-- Immutability and integrity guards.
CREATE FUNCTION approval_records_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'approval records cannot be changed or deleted'; END $$;
CREATE TRIGGER approval_records_no_change BEFORE UPDATE OR DELETE ON approval_records FOR EACH ROW EXECUTE FUNCTION approval_records_immutable();

CREATE FUNCTION classification_machine_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.machine IS DISTINCT FROM OLD.machine OR NEW.statement IS DISTINCT FROM OLD.statement OR NEW.framework_id IS DISTINCT FROM OLD.framework_id THEN
  RAISE EXCEPTION 'the machine-generated classification is retained and cannot be overwritten'; END IF; RETURN NEW; END $$;
CREATE TRIGGER classification_machine_keep BEFORE UPDATE ON classifications FOR EACH ROW EXECUTE FUNCTION classification_machine_immutable();

CREATE FUNCTION crs_decided_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF TG_OP = 'DELETE' AND OLD.status IN ('approved','rejected') THEN RAISE EXCEPTION 'a decided specification cannot be deleted'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('approved','rejected','sent') AND (NEW.content IS DISTINCT FROM OLD.content OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256) THEN
    RAISE EXCEPTION 'a sent or decided specification cannot be edited; issue a new version'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('approved','rejected') AND NEW.status <> OLD.status AND NEW.status <> 'superseded' THEN RAISE EXCEPTION 'a decided specification keeps its decision'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END $$;
CREATE TRIGGER crs_keep BEFORE UPDATE OR DELETE ON crs_versions FOR EACH ROW EXECUTE FUNCTION crs_decided_immutable();

CREATE FUNCTION report_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a recommendation report snapshot cannot be changed or deleted'; END $$;
CREATE TRIGGER report_keep BEFORE UPDATE OR DELETE ON recommendation_reports FOR EACH ROW EXECUTE FUNCTION report_immutable();

CREATE FUNCTION solution_approved_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF OLD.status = 'approved' AND (NEW.content IS DISTINCT FROM OLD.content OR NEW.sizing IS DISTINCT FROM OLD.sizing OR NEW.tier IS DISTINCT FROM OLD.tier OR NEW.framework_id IS DISTINCT FROM OLD.framework_id) THEN
  RAISE EXCEPTION 'an approved solution cannot be edited; create a new version'; END IF; RETURN NEW; END $$;
CREATE TRIGGER solution_keep BEFORE UPDATE ON solutions FOR EACH ROW EXECUTE FUNCTION solution_approved_frozen();

CREATE FUNCTION bom_line_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text; BEGIN SELECT status INTO s FROM solutions WHERE id = COALESCE(NEW.solution_id, OLD.solution_id);
  IF s IN ('approved','superseded') AND NOT (TG_OP = 'UPDATE' AND s = 'superseded') THEN RAISE EXCEPTION 'BOM lines of an approved solution cannot be changed'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END $$;
CREATE TRIGGER bom_line_keep BEFORE INSERT OR UPDATE OR DELETE ON solution_bom_lines FOR EACH ROW EXECUTE FUNCTION bom_line_frozen();

-- Published framework versions are frozen: edits go into a new draft version.
CREATE FUNCTION framework_published_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; fid uuid; BEGIN fid := COALESCE(NEW.framework_id, OLD.framework_id);
  SELECT status INTO st FROM framework_versions WHERE id = fid;
  IF st IN ('published','deprecated','archived') THEN RAISE EXCEPTION 'a published framework version cannot be edited; create a new draft version'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END $$;
CREATE TRIGGER pc_frozen BEFORE INSERT OR UPDATE OR DELETE ON problem_classes FOR EACH ROW EXECUTE FUNCTION framework_published_frozen();
CREATE TRIGGER res_frozen BEFORE INSERT OR UPDATE OR DELETE ON resolutions FOR EACH ROW EXECUTE FUNCTION framework_published_frozen();
CREATE TRIGGER prodcat_frozen BEFORE INSERT OR UPDATE OR DELETE ON product_categories FOR EACH ROW EXECUTE FUNCTION framework_published_frozen();
CREATE TRIGGER scen_frozen BEFORE INSERT OR UPDATE OR DELETE ON scenarios FOR EACH ROW EXECUTE FUNCTION framework_published_frozen();
CREATE TRIGGER arch_frozen BEFORE INSERT OR UPDATE OR DELETE ON architecture_patterns FOR EACH ROW EXECUTE FUNCTION framework_published_frozen();
CREATE TRIGGER bomt_frozen BEFORE INSERT OR UPDATE OR DELETE ON bom_templates FOR EACH ROW EXECUTE FUNCTION framework_published_frozen();

-- Requirement documents use the existing secure upload pipeline.
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('datasheet','po','ticket','agreement','signed_agreement','requirement'));
