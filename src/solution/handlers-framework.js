// Framework administration: versioned, governed, never hardcoded. Published versions are frozen by database triggers;
// edits go into a new draft which is reviewed, approved and published by a super administrator.
import { HttpError, bad, notFound, conflict, isId, loadFramework, record } from './service.js';

const EDITABLE = {
  classes: { table: 'problem_classes', cols: ['name', 'description', 'inclusion', 'exclusion', 'symptoms', 'root_causes', 'diagnostic_questions', 'required_evidence', 'dependencies', 'business_impact', 'risk_level', 'severity', 'urgency', 'related_codes', 'segments', 'resolution_codes', 'service_categories', 'srts_capability', 'keywords', 'status', 'review_date'] },
  resolutions: { table: 'resolutions', cols: ['problem_definition', 'symptoms', 'root_causes', 'diagnostic_questions', 'evidence_needed', 'validation_criteria', 'approach', 'architecture_codes', 'srts_service', 'hardware_requires_proof', 'dependencies', 'risks', 'constraints', 'alternatives', 'success_criteria', 'acceptance_criteria', 'survey_required', 'required_approvals', 'documentation', 'vendor_categories', 'confidence', 'technical_reviewer', 'status'] },
  categories: { table: 'product_categories', cols: ['name', 'kind', 'band_low_paise', 'band_high_paise', 'band_note', 'catalogue_section', 'match_include', 'match_exclude', 'notes', 'status'] },
  scenarios: { table: 'scenarios', cols: ['situation', 'root_cause', 'solution', 'primary_class', 'contributing_classes', 'segment', 'architecture_code', 'band_low_paise', 'band_high_paise', 'vs_budget', 'status'] },
};
const TRANSITIONS = { draft: ['review'], review: ['draft', 'approved'], approved: ['draft', 'published'], published: ['deprecated'], deprecated: ['archived'], archived: [] };

export function frameworkHandlers({ pool, tx, audit, z }) {
  const need = id => { if (!isId(id)) throw notFound(); return id; };
  const fw = async (c, id, lock = false) => { const r = (await c.query(`SELECT * FROM framework_versions WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [need(id)])).rows[0]; if (!r) throw notFound(); return r; };
  const draftOnly = f => { if (!['draft'].includes(f.status)) throw conflict('framework_not_draft', `Version ${f.version} is ${f.status}. Create a new draft version to edit.`); };

  // Problems that must be fixed before a version can be published. Reads only the version's own rows.
  async function validate(c, id) {
    const issues = [];
    const classes = (await c.query('SELECT code,level,parent_id,keywords FROM problem_classes WHERE framework_id=$1', [id])).rows;
    const l1 = classes.filter(x => x.level === 1), l2 = classes.filter(x => x.level === 2), l3 = classes.filter(x => x.level === 3);
    if (!l1.length) issues.push({ severity: 'blocking', message: 'no top-level layers' });
    const ids = new Set((await c.query('SELECT id FROM problem_classes WHERE framework_id=$1', [id])).rows.map(x => x.id));
    for (const x of classes) if (x.level > 1 && (!x.parent_id || !ids.has(x.parent_id))) issues.push({ severity: 'blocking', message: `${x.code} has no valid parent (MECE tree must be complete)` });
    for (const x of l2) if (!x.keywords?.length) issues.push({ severity: 'warning', message: `${x.code} has no classification keywords, so it can never be proposed automatically` });
    const res = (await c.query('SELECT code,class_code FROM resolutions WHERE framework_id=$1', [id])).rows; const codes = new Set(classes.map(x => x.code));
    for (const r of res) if (!codes.has(r.class_code)) issues.push({ severity: 'blocking', message: `resolution ${r.code} points to unknown class ${r.class_code}` });
    const comp = (await c.query('SELECT r.code rc,c.category_code FROM resolution_components c JOIN resolutions r ON r.id=c.resolution_id WHERE r.framework_id=$1 AND c.category_code IS NOT NULL', [id])).rows; const cats = new Set((await c.query('SELECT code FROM product_categories WHERE framework_id=$1', [id])).rows.map(x => x.code));
    for (const x of comp) if (!cats.has(x.category_code)) issues.push({ severity: 'blocking', message: `resolution ${x.rc} uses unknown product category ${x.category_code}` });
    const brands = (await c.query(`SELECT brand FROM brand_profiles WHERE relationship IN ('authorised_partner','certified_partner') AND (evidence_ref IS NULL OR verified_on IS NULL)`)).rows; for (const b of brands) issues.push({ severity: 'blocking', message: `brand ${b.brand} claims partner status without evidence` });
    return { issues, counts: { layers: l1.length, categories: l2.length, problem_types: l3.length, resolutions: res.length } };
  }

  const H = {
    async versions() { return { body: { versions: (await pool.query('SELECT id,version,label,status,source_ref,notes,created_at,published_at FROM framework_versions ORDER BY version DESC')).rows } }; },
    async get({ params }) { const f = await loadFramework(pool, need(params.id)); return { body: { ...f, mappings: (await pool.query('SELECT * FROM product_mappings WHERE framework_id=$1 ORDER BY sku', [params.id])).rows } }; },
    async validate({ params }) { await fw(pool, params.id); return { body: await validate(pool, params.id) }; },
    async clone({ user, params, body }) {
      const label = z.string().trim().min(3).max(200).safeParse(body?.label); if (!label.success) throw bad('label_required');
      return tx(async c => {
        const src = await fw(c, params.id); const v = Number((await c.query('SELECT max(version)+1 v FROM framework_versions')).rows[0].v);
        const nid = (await c.query(`INSERT INTO framework_versions(version,label,source_ref,status,parameters,notes,created_by) VALUES($1,$2,$3,'draft',$4,$5,$6) RETURNING id`, [v, label.data, src.source_ref, src.parameters, `Cloned from version ${src.version}`, user.id])).rows[0].id;
        const copy = async (t, cols) => c.query(`INSERT INTO ${t}(framework_id,${cols}) SELECT $2,${cols} FROM ${t} WHERE framework_id=$1`, [src.id, nid]);
        const cc = cols => cols.join(',');
        await c.query(`INSERT INTO problem_classes(framework_id,code,level,layer,name,description,inclusion,exclusion,symptoms,root_causes,diagnostic_questions,required_evidence,dependencies,business_impact,risk_level,severity,urgency,related_codes,segments,resolution_codes,service_categories,srts_capability,keywords,status,version) SELECT $2,code,level,layer,name,description,inclusion,exclusion,symptoms,root_causes,diagnostic_questions,required_evidence,dependencies,business_impact,risk_level,severity,urgency,related_codes,segments,resolution_codes,service_categories,srts_capability,keywords,'proposed',version+1 FROM problem_classes WHERE framework_id=$1`, [src.id, nid]);
        await c.query(`UPDATE problem_classes n SET parent_id=np.id FROM problem_classes o JOIN problem_classes op ON op.id=o.parent_id JOIN problem_classes np ON np.framework_id=$2 AND np.code=op.code WHERE o.framework_id=$1 AND n.framework_id=$2 AND n.code=o.code`, [src.id, nid]);
        await copy('product_categories', cc(['code', 'name', 'kind', 'band_low_paise', 'band_high_paise', 'band_note', 'catalogue_section', 'match_include', 'match_exclude', 'notes']));
        await copy('scenarios', cc(['code', 'situation', 'root_cause', 'solution', 'primary_class', 'contributing_classes', 'segment', 'architecture_code', 'band_low_paise', 'band_high_paise', 'vs_budget']));
        await copy('architecture_patterns', cc(['code', 'name', 'users', 'sites', 'inputs', 'reference_values', 'description']));
        await copy('bom_templates', cc(['tier', 'category_code', 'qty_method', 'sort']));
        await copy('framework_refs', cc(['kind', 'data']));
        await c.query(`INSERT INTO resolutions(framework_id,code,class_code,problem_definition,symptoms,root_causes,diagnostic_questions,evidence_needed,validation_criteria,approach,architecture_codes,srts_service,hardware_requires_proof,dependencies,risks,constraints,alternatives,success_criteria,acceptance_criteria,survey_required,required_approvals,documentation,vendor_categories,confidence,technical_reviewer,version) SELECT $2,code,class_code,problem_definition,symptoms,root_causes,diagnostic_questions,evidence_needed,validation_criteria,approach,architecture_codes,srts_service,hardware_requires_proof,dependencies,risks,constraints,alternatives,success_criteria,acceptance_criteria,survey_required,required_approvals,documentation,vendor_categories,confidence,technical_reviewer,version+1 FROM resolutions WHERE framework_id=$1`, [src.id, nid]);
        await c.query(`INSERT INTO resolution_components(resolution_id,category_code,service_sku,role,condition,qty_method,justification) SELECT nr.id,c.category_code,c.service_sku,c.role,c.condition,c.qty_method,c.justification FROM resolution_components c JOIN resolutions r ON r.id=c.resolution_id JOIN resolutions nr ON nr.framework_id=$2 AND nr.code=r.code WHERE r.framework_id=$1 AND c.status<>'deprecated'`, [src.id, nid]);
        await c.query(`INSERT INTO product_mappings(framework_id,sku,category_code,technical_role,mapping_type,compatibility,exclusions,evidence_source,specs_verified,approval_status,created_by,approved_by,approved_at) SELECT $2,sku,category_code,technical_role,mapping_type,compatibility,exclusions,evidence_source,specs_verified,approval_status,created_by,approved_by,approved_at FROM product_mappings WHERE framework_id=$1 AND approval_status='approved'`, [src.id, nid]);
        await record(c, audit, { entity: 'framework', entity_id: nid, decision: 'cloned', from: src.status, to: 'draft', actor: user.id, role: user.role, detail: { from_version: src.version, version: v } });
        return { status: 201, body: { id: nid, version: v } };
      });
    },
    async patchRow({ user, params, body }) {
      const e = EDITABLE[params.kind]; if (!e) throw notFound();
      return tx(async c => {
        const f = await fw(c, params.id, true); draftOnly(f);
        const row = (await c.query(`SELECT * FROM ${e.table} WHERE id=$1 AND framework_id=$2 FOR UPDATE`, [need(params.rid), f.id])).rows[0]; if (!row) throw notFound();
        const sets = [], p = [row.id]; for (const k of Object.keys(body || {})) { if (!e.cols.includes(k)) throw bad('field_not_editable', k); p.push(body[k]); sets.push(`${k}=$${p.length}`); }
        if (!sets.length) throw bad('nothing_to_change');
        try { await c.query(`UPDATE ${e.table} SET ${sets.join(',')} WHERE id=$1`, p); } catch (err) { if (/^22|^23/.test(err.code || '')) throw bad('invalid_value', err.message); throw err; }
        await record(c, audit, { entity: params.kind, entity_id: row.id, decision: 'edited', actor: user.id, role: user.role, detail: { code: row.code, fields: Object.keys(body) } });
        return { body: { ok: true } };
      });
    },
    async setParams({ user, params, body }) {
      return tx(async c => { const f = await fw(c, params.id, true); draftOnly(f); if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('invalid_request'); await c.query('UPDATE framework_versions SET parameters=$2 WHERE id=$1', [f.id, body]); await record(c, audit, { entity: 'framework', entity_id: f.id, decision: 'parameters_edited', actor: user.id, role: user.role }); return { body: { ok: true } }; });
    },
    async transition({ user, params, body }) {
      const to = z.enum(['draft', 'review', 'approved', 'published', 'deprecated', 'archived']).safeParse(body?.to); if (!to.success) throw bad('invalid_request'); const reason = String(body?.reason || '').trim();
      return tx(async c => {
        const f = await fw(c, params.id, true);
        if (!(TRANSITIONS[f.status] || []).includes(to.data)) throw conflict('invalid_transition', `${f.status} -> ${to.data}`);
        if (to.data === 'approved' || to.data === 'published') { const v = await validate(c, f.id); const blocking = v.issues.filter(i => i.severity === 'blocking'); if (blocking.length) throw conflict('framework_invalid', blocking.map(i => i.message)); }
        if (to.data === 'published') {
          if (!reason) throw bad('reason_required', 'Say why this version is being published (it becomes the version used for new analysis).');
          for (const t of ['problem_classes', 'resolutions', 'product_categories', 'scenarios', 'architecture_patterns']) await c.query(`UPDATE ${t} SET status='approved' WHERE framework_id=$1 AND status='proposed'`, [f.id]);
          await c.query(`UPDATE resolution_components SET status='approved' WHERE status='proposed' AND resolution_id IN (SELECT id FROM resolutions WHERE framework_id=$1)`, [f.id]);
          await c.query(`UPDATE framework_versions SET status='deprecated' WHERE status='published'`);
          await c.query(`UPDATE framework_versions SET status='published',published_by=$2,published_at=now() WHERE id=$1`, [f.id, user.id]);
        } else await c.query('UPDATE framework_versions SET status=$2 WHERE id=$1', [f.id, to.data]);
        await record(c, audit, { entity: 'framework', entity_id: f.id, decision: to.data, from: f.status, to: to.data, actor: user.id, role: user.role, reason });
        return { body: { status: to.data } };
      });
    },
    // Product mapping: proposed by staff, approved only with a named evidence source by a reviewer.
    async proposeMapping({ user, params, body }) {
      const b = z.object({ sku: z.string().trim().min(1).max(80), category_code: z.string().trim().min(1).max(40), technical_role: z.string().trim().max(500).optional(), mapping_type: z.enum(['mandatory', 'optional', 'alternative']).default('optional'), compatibility: z.string().trim().max(2000).optional(), exclusions: z.string().trim().max(2000).optional(), evidence_source: z.string().trim().max(1000).optional(), specs_verified: z.boolean().default(false) }).strict().safeParse(body); if (!b.success) throw new HttpError(400, 'invalid_request', b.error.issues.map(i => i.path.join('.') + ': ' + i.message)); const d = b.data;
      return tx(async c => {
        const f = await fw(c, params.id); if (!['draft', 'review', 'approved', 'published'].includes(f.status)) throw conflict('framework_closed');
        if (!(await c.query('SELECT 1 FROM products WHERE sku=$1', [d.sku])).rowCount) throw bad('unknown_sku');
        if (!(await c.query('SELECT 1 FROM product_categories WHERE framework_id=$1 AND code=$2', [f.id, d.category_code])).rowCount) throw bad('unknown_category');
        const id = (await c.query(`INSERT INTO product_mappings(framework_id,sku,category_code,technical_role,mapping_type,compatibility,exclusions,evidence_source,specs_verified,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (framework_id,sku,category_code) DO UPDATE SET technical_role=EXCLUDED.technical_role,mapping_type=EXCLUDED.mapping_type,compatibility=EXCLUDED.compatibility,exclusions=EXCLUDED.exclusions,evidence_source=EXCLUDED.evidence_source,specs_verified=EXCLUDED.specs_verified,approval_status='proposed',approved_by=NULL,approved_at=NULL RETURNING id`, [f.id, d.sku, d.category_code, d.technical_role ?? null, d.mapping_type, d.compatibility ?? null, d.exclusions ?? null, d.evidence_source ?? null, d.specs_verified, user.id])).rows[0].id;
        await record(c, audit, { entity: 'product_mapping', entity_id: id, decision: 'proposed', actor: user.id, role: user.role, detail: { sku: d.sku, category: d.category_code } });
        return { status: 201, body: { id } };
      });
    },
    async decideMapping({ user, params, body }) {
      const decision = z.enum(['approved', 'rejected']).safeParse(body?.decision); if (!decision.success) throw bad('invalid_request'); const reason = String(body?.reason || '').trim(); if (!reason) throw bad('reason_required');
      return tx(async c => {
        const m = (await c.query('SELECT * FROM product_mappings WHERE id=$1 FOR UPDATE', [need(params.mid)])).rows[0]; if (!m) throw notFound();
        if (decision.data === 'approved') {
          if (!m.evidence_source) throw bad('evidence_required', 'Name the datasheet or source that supports this mapping.');
          if (m.created_by === user.id && user.role !== 'super_admin') throw conflict('self_approval', 'Another reviewer must approve a mapping you proposed.');
        }
        await c.query('UPDATE product_mappings SET approval_status=$2,approved_by=$3,approved_at=now() WHERE id=$1', [m.id, decision.data, decision.data === 'approved' ? user.id : null]);
        await record(c, audit, { entity: 'product_mapping', entity_id: m.id, decision: decision.data, from: m.approval_status, to: decision.data, actor: user.id, role: user.role, reason, detail: { sku: m.sku } });
        return { body: { status: decision.data } };
      });
    },
    // Brand relationship: authorised/certified only with evidence (also enforced by a database CHECK).
    async patchBrand({ user, params, body }) {
      const b = z.object({ relationship: z.enum(['unverified', 'sourced_via_distributor', 'open_source', 'authorised_partner', 'certified_partner']), evidence_ref: z.string().trim().max(500).optional(), verified_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), notes: z.string().trim().max(1000).optional() }).strict().safeParse(body); if (!b.success) throw new HttpError(400, 'invalid_request', b.error.issues.map(i => i.path.join('.') + ': ' + i.message)); const d = b.data;
      const partner = ['authorised_partner', 'certified_partner'].includes(d.relationship);
      if (partner && (!d.evidence_ref || !d.verified_on)) throw bad('evidence_required', 'Partner or certification status can be recorded only with the evidence reference and verification date. Do not claim it otherwise.');
      return tx(async c => {
        const old = (await c.query('SELECT * FROM brand_profiles WHERE brand=$1 FOR UPDATE', [String(params.brand)])).rows[0]; if (!old) throw notFound();
        await c.query('UPDATE brand_profiles SET relationship=$2,evidence_ref=$3,verified_on=$4,verified_by=$5,notes=coalesce($6,notes),updated_at=now() WHERE brand=$1', [old.brand, d.relationship, partner ? d.evidence_ref : null, partner ? d.verified_on : null, partner ? user.id : null, d.notes ?? null]);
        await record(c, audit, { entity: 'brand', entity_id: old.brand, decision: 'relationship_changed', from: old.relationship, to: d.relationship, actor: user.id, role: user.role, detail: { evidence_ref: partner ? d.evidence_ref : null } });
        return { body: { ok: true } };
      });
    },
  };
  H._validate = validate;
  return H;
}
