// Staff (admin workspace) handlers for the solution-engineering workflow.
// Each handler is `async ({ user, params, body, query }) => ({ status?, body })` and throws HttpError for refusals.
// They never trust the client for status, gate or approval state; every decision is recorded in approval_records.
import { classify, extractFacts, sizeRequirement, generateBom, designBlockers, reviewerCheck, discoveryQuestions, SOURCES } from './engine.js';
import { buildCrs, buildReport, sha256 } from './documents.js';
import { HttpError, bad, notFound, conflict, forbidden, isId, activeFramework, loadFramework, catalogue, nextNo, record, setGate, reopenGate, gatePassed, finishGate2, moveRequirement, getRequirement, bundle, solutionLines, solutionWithLines } from './service.js';

const txt = (z, n = 4000) => z.string().trim().min(1).max(n);
export function staffHandlers({ pool, tx, audit, z, cy, rfqReceived, hasPerm }) {
  const S = {
    internal: z.object({ org_name: txt(z, 200), contact_name: txt(z, 200), email: z.string().trim().email().max(200).optional(), phone: z.string().trim().max(40).optional(), user_id: z.string().uuid().optional(), title: txt(z, 200), description: txt(z, 8000), segment: z.string().trim().max(80).optional(), industry: z.string().trim().max(120).optional(), site_count: z.number().int().min(1).max(500).default(1), user_count: z.number().int().min(1).max(100000).optional(), answers: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean()])).default({}) }).strict(),
    patchReq: z.object({ title: txt(z, 200).optional(), description: txt(z, 8000).optional(), segment: z.string().trim().max(80).optional(), industry: z.string().trim().max(120).optional(), site_count: z.number().int().min(1).max(500).optional(), user_count: z.number().int().min(1).max(100000).optional(), answers: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean()])).optional() }).strict(),
    qualify: z.object({ status: z.enum(['qualifying', 'qualified', 'disqualified']), reason: txt(z, 1000), decision_maker: z.string().trim().max(200).optional(), timeline: z.string().trim().max(200).optional(), existing_infrastructure: z.string().trim().max(2000).optional(), budget_note: z.string().trim().max(500).optional() }).strict(),
    fact: z.object({ key: txt(z, 80), value: txt(z, 2000), source: z.enum(SOURCES), note: z.string().trim().max(1000).optional() }).strict(),
    clar: z.object({ question: txt(z, 1000) }).strict(),
    status: z.object({ to: z.enum(['needs_clarification', 'discovery', 'cancelled']), reason: z.string().trim().max(1000).optional() }).strict(),
    decide: z.object({ decision: z.enum(['accept', 'change', 'reject', 'needs_info']), final_code: z.string().trim().max(20).optional(), secondary_codes: z.array(z.string().max(20)).max(6).default([]), reason: txt(z, 1000) }).strict(),
    rca: z.object({ classification_id: z.string().uuid().optional(), current_state: z.string().trim().max(2000).optional(), desired_state: z.string().trim().max(2000).optional(), gap: z.string().trim().max(2000).optional(), cause: txt(z, 2000), cause_status: z.enum(['suspected', 'confirmed']).default('suspected'), evidence: z.string().trim().max(4000).optional(), impact: z.string().trim().max(2000).optional(), resolution_code: z.string().trim().max(30).optional(), validation: z.string().trim().max(2000).optional(), five_whys: z.array(z.string().max(500)).max(7).default([]) }).strict(),
    survey: z.object({ status: z.enum(['not_required', 'required', 'scheduled', 'done']).optional(), mandatory: z.boolean().optional(), mandatory_reason: z.string().trim().max(1000).optional(), authority_ref: z.string().trim().max(300).optional(), report: z.record(z.string(), z.any()).optional(), remote_survey_confirmation: z.string().trim().max(1000).optional() }).strict(),
    review: z.object({ control: z.string().trim().max(1000).optional() }).strict(),
    crsPatch: z.object({ note: z.string().trim().max(1000).optional() }).strict(),
    crsApproval: z.object({ decision: z.enum(['approved', 'rejected']), approver_name: txt(z, 200), approver_role: txt(z, 200), evidence_file: z.string().uuid(), note: z.string().trim().max(1000).optional() }).strict(),
    sol: z.object({ tier: z.enum(['budget', 'professional', 'advanced']).default('professional'), mode: z.enum(['evidence', 'tier_reference']).default('evidence'), architecture_code: z.string().trim().max(40).optional(), sites: z.array(z.record(z.string(), z.any())).max(50).optional() }).strict(),
    line: z.object({ category_code: z.string().trim().max(40).optional(), sku: z.string().trim().max(80).nullable().optional(), description: txt(z, 500), qty: z.number().int().min(1).max(10000), role: z.enum(['mandatory', 'optional', 'alternative']).default('mandatory'), technical_justification: z.string().trim().max(2000).optional(), assumptions: z.string().trim().max(2000).optional() }).strict(),
    linePatch: z.object({ qty: z.number().int().min(1).max(10000).optional(), role: z.enum(['mandatory', 'optional', 'alternative']).optional(), technical_justification: z.string().trim().max(2000).optional(), assumptions: z.string().trim().max(2000).optional(), verified: z.boolean().optional() }).strict(),
    solReview: z.object({ decision: z.enum(['approve', 'reject', 'return']), note: txt(z, 2000), control: z.string().trim().max(1000).optional() }).strict(),
    custApproval: z.object({ decision: z.enum(['approved', 'declined']), approver_name: txt(z, 200), approver_role: txt(z, 200), evidence_file: z.string().uuid(), note: z.string().trim().max(1000).optional() }).strict(),
    rfq: z.object({ delivery_location: txt(z, 500), gstin: z.string().trim().max(20).optional(), place_of_supply: z.string().trim().max(10).optional(), installation: z.boolean().default(true), notes: z.string().trim().max(1000).optional() }).strict(),
  };
  const P = (schema, body) => { const r = schema.safeParse(body ?? {}); if (!r.success) throw new HttpError(400, 'invalid_request', r.error.issues.map(i => i.path.join('.') + ': ' + i.message)); return r.data; };
  const ensureId = id => { if (!isId(id)) throw notFound(); return id; };
  const lockReq = async (c, id) => { const r = await getRequirement(c, ensureId(id), { lock: true }); if (!r) throw notFound(); return r; };
  const surveyOf = async (c, id) => (await c.query('SELECT * FROM survey_records WHERE requirement_id=$1', [id])).rows[0] || null;
  const refresh = async (c, req) => { // survey need follows the decided classifications (framework refs.survey_triggers when present, else the standing default of mandatory)
    const s = await surveyOf(c, req.id); if (s) return s;
    return (await c.query(`INSERT INTO survey_records(requirement_id,status,mandatory,mandatory_reason) VALUES($1,'required',true,'Physical environment (power, space, cabling) is unverified; manual 9.1') RETURNING *`, [req.id])).rows[0];
  };
  const LOCKED = ['spec_approved', 'design', 'in_review', 'design_approved', 'rfq_created', 'closed', 'cancelled'];
  const CRS_EDITABLE_FROM = ['discovery', 'spec_pending_approval'];

  const H = {
    async overview() {
      const q = async sql => Number((await pool.query(sql)).rows[0].n);
      const fw = await activeFramework(pool);
      return { body: {
        framework: fw ? { version: fw.version, label: fw.label, status: fw.status } : null,
        counts: {
          requirements_open: await q(`SELECT count(*) n FROM requirements WHERE status NOT IN ('closed','cancelled','rfq_created')`),
          awaiting_clarification: await q(`SELECT count(*) n FROM requirements WHERE status='needs_clarification'`),
          unreviewed_classifications: await q(`SELECT count(*) n FROM classifications WHERE status IN ('proposed','needs_info')`),
          specs_awaiting_customer: await q(`SELECT count(*) n FROM crs_versions WHERE status='sent'`),
          designs_in_review: await q(`SELECT count(*) n FROM solutions WHERE status='in_review'`),
          designs_awaiting_customer: await q(`SELECT count(*) n FROM solutions WHERE status='approved' AND customer_visible AND customer_decision IS NULL`),
          leads_to_qualify: await q(`SELECT count(*) n FROM leads WHERE status IN ('new','qualifying')`),
        } } };
    },
    async list({ query }) {
      const where = [], p = [];
      if (query.status) { p.push(String(query.status)); where.push(`r.status=$${p.length}`); }
      const rows = (await pool.query(`SELECT r.id,r.number,r.title,r.status,r.channel,r.created_at,r.updated_at,l.number lead_number,l.org_name,l.status lead_status FROM requirements r JOIN leads l ON l.id=r.lead_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.updated_at DESC LIMIT 200`, p)).rows;
      return { body: { requirements: rows } };
    },
    async get({ params }) { const b = await bundle(pool, ensureId(params.id)); if (!b) throw notFound(); const fw = b.requirement.framework_id ? await pool.query('SELECT version,label,status FROM framework_versions WHERE id=$1', [b.requirement.framework_id]).then(r => r.rows[0]) : null; const fid = b.requirement.framework_id || b.classifications[0]?.framework_id || null;
      // Classes a reviewer may pick from when changing a classification (code, name, layer only).
      const classes = fid ? (await pool.query(`SELECT code,name,layer FROM problem_classes WHERE framework_id=$1 AND level=2 AND status<>'deprecated' ORDER BY code`, [fid])).rows : [];
      return { body: { ...b, framework: fw, classes } }; },
    async createInternal({ user, body }) {
      const b = P(S.internal, body);
      return tx(async c => {
        const fw = await activeFramework(c); if (!fw) throw conflict('no_framework');
        if (b.user_id && !(await c.query(`SELECT 1 FROM users WHERE id=$1 AND role='customer'`, [b.user_id])).rowCount) throw bad('unknown_customer');
        const ln = await nextNo(c, 'sre-lead', 'SRE_LED_');
        const lead = (await c.query(`INSERT INTO leads(number,user_id,source,contact_name,org_name,email,phone,need,created_by) VALUES($1,$2,'internal_discovery',$3,$4,$5,$6,$7,$8) RETURNING id`, [ln, b.user_id ?? null, b.contact_name, b.org_name, b.email ?? null, b.phone ?? null, b.description.slice(0, 500), user.id])).rows[0];
        const rn = await nextNo(c, 'sre-req', 'SRE_REQ_');
        const r = (await c.query(`INSERT INTO requirements(number,lead_id,user_id,channel,status,title,description,segment,industry,site_count,user_count,answers,framework_id,created_by) VALUES($1,$2,$3,'internal','submitted',$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,number,status`, [rn, lead.id, b.user_id ?? null, b.title, b.description, b.segment ?? null, b.industry ?? null, b.site_count, b.user_count ?? null, b.answers, fw.id, user.id])).rows[0];
        await record(c, audit, { requirement_id: r.id, entity: 'requirement', entity_id: r.id, decision: 'created_internal', to: 'submitted', actor: user.id, role: user.role });
        return { status: 201, body: { ...r, lead_number: ln } };
      });
    },
    async patch({ user, params, body }) {
      const b = P(S.patchReq, body);
      return tx(async c => {
        const r = await lockReq(c, params.id);
        if (LOCKED.includes(r.status)) throw conflict('requirement_locked', 'The approved specification is locked. Record a change request instead of editing it.');
        const sets = [], p = [r.id];
        for (const [k, v] of Object.entries(b)) { p.push(k === 'answers' ? { ...r.answers, ...v } : v); sets.push(`${k}=$${p.length}`); }
        if (!sets.length) throw bad('nothing_to_change');
        await c.query(`UPDATE requirements SET ${sets.join(',')},version=version+1,updated_at=now() WHERE id=$1`, p);
        await audit(c, user.id, 'solution.requirement.patch', 'requirement', r.id, { fields: Object.keys(b) });
        return { body: { ok: true } };
      });
    },
    async qualifyLead({ user, params, body }) {
      const b = P(S.qualify, body);
      return tx(async c => {
        const r = await lockReq(c, params.id); const lead = (await c.query('SELECT * FROM leads WHERE id=$1 FOR UPDATE', [r.lead_id])).rows[0];
        if (b.status === 'qualified' && !(b.decision_maker || lead.decision_maker) ) throw bad('decision_maker_required', 'Qualification records who decides (manual chapter B).');
        await c.query(`UPDATE leads SET status=$2,decision_maker=coalesce($3,decision_maker),timeline=coalesce($4,timeline),existing_infrastructure=coalesce($5,existing_infrastructure),budget_note=coalesce($6,budget_note),qualification=qualification || $7::jsonb,updated_at=now() WHERE id=$1`, [lead.id, b.status, b.decision_maker ?? null, b.timeline ?? null, b.existing_infrastructure ?? null, b.budget_note ?? null, JSON.stringify({ reason: b.reason, by: user.id, at: new Date().toISOString() })]);
        await record(c, audit, { requirement_id: r.id, entity: 'lead', entity_id: lead.id, decision: b.status, from: lead.status, to: b.status, actor: user.id, role: user.role, reason: b.reason });
        return { body: { lead_status: b.status } };
      });
    },
    async fact({ user, params, body }) {
      const b = P(S.fact, body);
      return tx(async c => {
        const r = await lockReq(c, params.id); if (['closed', 'cancelled'].includes(r.status)) throw conflict('requirement_closed');
        const nf = (await c.query('INSERT INTO requirement_facts(requirement_id,key,value,source,note,recorded_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [r.id, b.key, b.value, b.source, b.note ?? null, user.id])).rows[0];
        await c.query('UPDATE requirement_facts SET superseded_by=$3 WHERE requirement_id=$1 AND key=$2 AND id<>$3 AND superseded_by IS NULL', [r.id, b.key, nf.id]);
        await audit(c, user.id, 'solution.fact.add', 'requirement', r.id, { key: b.key, source: b.source });
        return { status: 201, body: { id: nf.id } };
      });
    },
    async clarification({ user, params, body }) {
      const b = P(S.clar, body);
      return tx(async c => {
        const r = await lockReq(c, params.id); if (['closed', 'cancelled'].includes(r.status)) throw conflict('requirement_closed');
        const id = (await c.query(`INSERT INTO clarifications(requirement_id,question,asked_by,origin) VALUES($1,$2,$3,'staff') RETURNING id`, [r.id, b.question, user.id])).rows[0].id;
        if (['submitted', 'discovery'].includes(r.status)) await moveRequirement(c, r, 'needs_clarification');
        await audit(c, user.id, 'solution.clarification.ask', 'requirement', r.id, {});
        return { status: 201, body: { id } };
      });
    },
    async status({ user, params, body }) {
      const b = P(S.status, body);
      return tx(async c => {
        const r = await lockReq(c, params.id);
        if (b.to === 'discovery') {
          const lead = (await c.query('SELECT status FROM leads WHERE id=$1', [r.lead_id])).rows[0];
          if (lead.status !== 'qualified') throw conflict('lead_not_qualified', 'Lead qualification comes before discovery (manual chapter B).');
        }
        if (b.to === 'cancelled' && !b.reason) throw bad('reason_required');
        const from = r.status; await moveRequirement(c, r, b.to);
        if (b.to === 'discovery') await refresh(c, r);
        await record(c, audit, { requirement_id: r.id, entity: 'requirement', entity_id: r.id, decision: 'status', from, to: b.to, actor: user.id, role: user.role, reason: b.reason });
        return { body: { status: b.to } };
      });
    },
    // Run the explainable classifier. Machine proposals are stored untouched; nothing is decided here.
    async analyse({ user, params }) {
      return tx(async c => {
        const r = await lockReq(c, params.id);
        if (LOCKED.includes(r.status) || r.status === 'draft') throw conflict('cannot_analyse', `requirement is ${r.status}`);
        const fw = await activeFramework(c); const f = await loadFramework(c, r.framework_id || fw.id);
        const clar = (await c.query('SELECT question,answer FROM clarifications WHERE requirement_id=$1 AND answer IS NOT NULL', [r.id])).rows;
        const text = [r.description, ...clar.map(x => x.answer)].join('\n');
        const out = classify({ text, answers: r.answers, classes: f.classes, refs: f.refs, params: f.params.classification });
        await c.query(`DELETE FROM classifications WHERE requirement_id=$1 AND status IN ('proposed','needs_info')`, [r.id]);
        const kept = new Set((await c.query('SELECT item_no FROM classifications WHERE requirement_id=$1', [r.id])).rows.map(x => x.item_no));
        let added = 0;
        for (const it of out.items) { if (kept.has(it.item_no)) continue; await c.query('INSERT INTO classifications(requirement_id,item_no,statement,framework_id,machine) VALUES($1,$2,$3,$4,$5)', [r.id, it.item_no, it.statement, f.framework.id, it]); added++; }
        // Facts the customer stated in their own words: recorded as customer_provided (unverified), once per key.
        const have = new Set((await c.query('SELECT key FROM requirement_facts WHERE requirement_id=$1 AND superseded_by IS NULL', [r.id])).rows.map(x => x.key));
        for (const [k, v] of Object.entries(extractFacts(text))) if (!have.has(k)) await c.query(`INSERT INTO requirement_facts(requirement_id,key,value,source,note,recorded_by) VALUES($1,$2,$3,'customer_provided',$4,$5)`, [r.id, k, String(v.value), `Quoted: "${v.quote}"`, user.id]);
        await c.query('UPDATE requirements SET framework_id=$2,updated_at=now() WHERE id=$1 AND framework_id IS NULL', [r.id, f.framework.id]);
        await audit(c, user.id, 'solution.analyse', 'requirement', r.id, { items: out.items.length, added, framework_status: f.framework.status });
        return { body: { items_proposed: added, framework: { version: f.framework.version, status: f.framework.status }, note: out.framework_status_note } };
      });
    },
    async decideClassification({ user, params, body }) {
      const b = P(S.decide, body);
      return tx(async c => {
        const r = await lockReq(c, params.id); if (LOCKED.includes(r.status) && r.status !== 'design') throw conflict('requirement_locked');
        const cl = (await c.query('SELECT * FROM classifications WHERE id=$1 AND requirement_id=$2 FOR UPDATE', [ensureId(params.cid), r.id])).rows[0]; if (!cl) throw notFound();
        const classes = (await c.query(`SELECT code,level FROM problem_classes WHERE framework_id=$1`, [cl.framework_id])).rows; const valid = new Set(classes.map(x => x.code));
        let status, final = null, sec = b.secondary_codes;
        if (b.decision === 'accept') { final = cl.machine.primary?.code || (cl.final_code && valid.has(cl.final_code) ? cl.final_code : null); if (!final) throw bad('nothing_to_accept', 'The engine proposed no class and none has been chosen yet; use "Change class" and pick one.'); status = 'accepted'; if (!body?.secondary_codes) sec = cl.secondary_codes || []; } // accepting without a list keeps the secondary classes already chosen (the schema default of [] must not erase them)
        else if (b.decision === 'change') { final = b.final_code; if (!final || !valid.has(final)) throw bad('unknown_class', 'final_code must be a class code in the framework version used.'); status = 'changed'; }
        else status = b.decision === 'reject' ? 'rejected' : 'needs_info';
        for (const s of sec) if (!valid.has(s)) throw bad('unknown_class', s);
        await c.query('UPDATE classifications SET status=$2,final_code=$3,secondary_codes=$4,reason=$5,decided_by=$6,decided_at=now() WHERE id=$1', [cl.id, status, final, sec, b.reason, user.id]);
        await refresh(c, r);
        await record(c, audit, { requirement_id: r.id, entity: 'classification', entity_id: cl.id, decision: status, from: cl.status, to: status, actor: user.id, role: user.role, reason: b.reason, detail: { machine: cl.machine.primary?.code || null, final } });
        return { body: { status, final_code: final } };
      });
    },
    async addRca({ user, params, body }) {
      const b = P(S.rca, body);
      if (b.cause_status === 'confirmed' && !b.evidence) throw bad('evidence_required', 'A cause is "confirmed" only with evidence. Otherwise record it as suspected.');
      return tx(async c => {
        const r = await lockReq(c, params.id);
        const id = (await c.query('INSERT INTO rca_records(requirement_id,classification_id,current_state,desired_state,gap,cause,cause_status,evidence,impact,resolution_code,validation,five_whys,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id', [r.id, b.classification_id ?? null, b.current_state ?? null, b.desired_state ?? null, b.gap ?? null, b.cause, b.cause_status, b.evidence ?? null, b.impact ?? null, b.resolution_code ?? null, b.validation ?? null, b.five_whys, user.id])).rows[0].id;
        await audit(c, user.id, 'solution.rca.add', 'requirement', r.id, { cause_status: b.cause_status });
        return { status: 201, body: { id } };
      });
    },
    async putSurvey({ user, params, body }) {
      const b = P(S.survey, body);
      return tx(async c => {
        const r = await lockReq(c, params.id); const s = await refresh(c, r);
        if (s.status === 'customer_confirmed') throw conflict('survey_confirmed', 'The customer has confirmed this survey. Start a new survey record via a change request.');
        if (['scheduled', 'done'].includes(b.status) && !(b.authority_ref || s.authority_ref)) throw bad('authority_required', 'Written site-access authority reference is needed before a survey is scheduled or recorded (manual 9.1).');
        if (b.mandatory === false) {
          if (!(b.remote_survey_confirmation || s.remote_survey_confirmation)) throw bad('remote_confirmation_required', 'A mandatory survey may be waived only with a recorded remote-survey confirmation from the customer.');
          if (!b.mandatory_reason) throw bad('reason_required', 'Say why the survey is not mandatory.');
        }
        const m = { ...s, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) };
        const status = b.status ?? (b.mandatory === false ? 'not_required' : s.status);
        await c.query('UPDATE survey_records SET status=$2,mandatory=$3,mandatory_reason=$4,authority_ref=$5,report=$6,remote_survey_confirmation=$7,updated_by=$8,updated_at=now(),reviewed_by=CASE WHEN $2 IN (\'scheduled\',\'done\') THEN NULL ELSE reviewed_by END WHERE requirement_id=$1', [r.id, status, m.mandatory, m.mandatory_reason, m.authority_ref, m.report, m.remote_survey_confirmation, user.id]);
        await record(c, audit, { requirement_id: r.id, entity: 'survey', entity_id: s.id, decision: status, from: s.status, to: status, actor: user.id, role: user.role });
        return { body: { status } };
      });
    },
    async reviewSurvey({ user, params, body }) {
      const b = P(S.review, body);
      return tx(async c => {
        const r = await lockReq(c, params.id); const s = await surveyOf(c, r.id); if (!s || s.status !== 'done') throw conflict('survey_not_done');
        if (s.updated_by === user.id && user.role !== 'super_admin' && !b.control) throw bad('compensating_control_required', 'The recorder of the survey cannot review it without a recorded compensating control.');
        await c.query(`UPDATE survey_records SET status='reviewed',reviewed_by=$2,reviewed_at=now() WHERE requirement_id=$1`, [r.id, user.id]);
        await record(c, audit, { requirement_id: r.id, entity: 'survey', entity_id: s.id, decision: 'reviewed', from: 'done', to: 'reviewed', actor: user.id, role: user.role, control: b.control });
        return { body: { status: 'reviewed' } };
      });
    },
    // ---- Customer Requirement Specification ----
    async createCrs({ user, params }) {
      return tx(async c => {
        const r = await lockReq(c, params.id); if (!CRS_EDITABLE_FROM.includes(r.status)) throw conflict('cannot_draft_spec', `requirement is ${r.status}; the specification is drafted during discovery`);
        const lead = (await c.query('SELECT * FROM leads WHERE id=$1', [r.lead_id])).rows[0];
        if (lead.status !== 'qualified') throw conflict('lead_not_qualified');
        if (await c.query(`SELECT 1 FROM crs_versions WHERE requirement_id=$1 AND status='sent'`, [r.id]).then(x => x.rowCount)) throw conflict('spec_awaiting_customer', 'A specification version is with the customer; wait for their decision or withdraw it.');
        const facts = (await c.query('SELECT * FROM requirement_facts WHERE requirement_id=$1', [r.id])).rows;
        const items = (await c.query('SELECT * FROM classifications WHERE requirement_id=$1 ORDER BY item_no', [r.id])).rows;
        const clar = (await c.query('SELECT * FROM clarifications WHERE requirement_id=$1', [r.id])).rows;
        const content = buildCrs({ requirement: r, lead, facts, items, clarifications: clar });
        const v = Number((await c.query('SELECT coalesce(max(version),0)+1 v FROM crs_versions WHERE requirement_id=$1', [r.id])).rows[0].v);
        await c.query(`UPDATE crs_versions SET status='superseded' WHERE requirement_id=$1 AND status IN ('draft','rejected')`, [r.id]);
        const id = (await c.query('INSERT INTO crs_versions(requirement_id,version,content,content_sha256,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id', [r.id, v, content, sha256(content), user.id])).rows[0].id;
        await audit(c, user.id, 'solution.crs.create', 'requirement', r.id, { version: v });
        return { status: 201, body: { id, version: v, content } };
      });
    },
    async sendCrs({ user, params }) {
      return tx(async c => {
        const r = await lockReq(c, params.id); const crs = (await c.query('SELECT * FROM crs_versions WHERE id=$1 AND requirement_id=$2 FOR UPDATE', [ensureId(params.cid), r.id])).rows[0]; if (!crs) throw notFound();
        if (crs.status !== 'draft') throw conflict('not_a_draft');
        if (!r.user_id) throw conflict('no_customer_account', 'This requirement has no linked customer account to review it. Use offline approval with evidence, or link an account.');
        const open = (await c.query(`SELECT count(*) n FROM classifications WHERE requirement_id=$1 AND status IN ('proposed','needs_info')`, [r.id])).rows[0].n; if (Number(open)) throw conflict('classification_review_pending', `${open} classification(s) still need a human decision.`);
        await c.query(`UPDATE crs_versions SET status='sent',sent_at=now(),sent_by=$2 WHERE id=$1`, [crs.id, user.id]);
        await moveRequirement(c, r, 'spec_pending_approval');
        await record(c, audit, { requirement_id: r.id, entity: 'crs', entity_id: crs.id, decision: 'sent', from: 'draft', to: 'sent', actor: user.id, role: user.role, detail: { version: crs.version, sha256: crs.content_sha256 } });
        return { body: { status: 'sent' } };
      });
    },
    // Staff may only record an approval the customer gave offline, with their name, role and evidence. Staff never approve on the customer's behalf.
    async recordCrsApproval({ user, params, body }) {
      const b = P(S.crsApproval, body);
      return tx(async c => {
        const r = await lockReq(c, params.id); const crs = (await c.query('SELECT * FROM crs_versions WHERE id=$1 AND requirement_id=$2 FOR UPDATE', [ensureId(params.cid), r.id])).rows[0]; if (!crs) throw notFound();
        if (crs.status !== 'sent') throw conflict('spec_not_sent');
        if (!(await c.query('SELECT 1 FROM files WHERE id=$1', [b.evidence_file])).rowCount) throw bad('unknown_evidence_file');
        await c.query(`UPDATE crs_versions SET status=$2,decided_at=now(),decided_by=$3,approver_name=$4,approver_role=$5,decision_note=$6 WHERE id=$1`, [crs.id, b.decision, user.id, b.approver_name, b.approver_role, b.note ?? null]);
        if (b.decision === 'approved') { await setGate(c, r.id, 1, user.id, `Offline approval by ${b.approver_name} (${b.approver_role}); evidence file ${b.evidence_file}`); await moveRequirement(c, r, 'spec_approved'); }
        else await moveRequirement(c, r, 'discovery');
        await record(c, audit, { requirement_id: r.id, entity: 'crs', entity_id: crs.id, decision: b.decision, from: 'sent', to: b.decision, actor: user.id, role: user.role, reason: b.note, detail: { channel: 'offline_recorded_by_staff', approver: b.approver_name, role: b.approver_role, evidence_file: b.evidence_file } });
        return { body: { status: b.decision } };
      });
    },
    // ---- Solutions ----
    async createSolution({ user, params, body }) {
      const b = P(S.sol, body);
      return tx(async c => {
        const r = await lockReq(c, params.id);
        if (!(await gatePassed(c, r.id, 1))) throw conflict('gate_1_not_passed', 'The customer must approve the requirement specification before design.');
        if (!['spec_approved', 'design'].includes(r.status)) throw conflict('cannot_design', `requirement is ${r.status}`);
        const f = await loadFramework(c, r.framework_id); const cls = (await c.query(`SELECT * FROM classifications WHERE requirement_id=$1 AND status IN ('accepted','changed')`, [r.id])).rows;
        if (!cls.length) throw conflict('no_decided_classification');
        const rca = (await c.query('SELECT * FROM rca_records WHERE requirement_id=$1', [r.id])).rows;
        const confirmed = new Set(rca.filter(x => x.cause_status === 'confirmed' && x.resolution_code).map(x => String(x.resolution_code).replace(/^R-/, '')));
        const sites = b.sites?.length ? b.sites : Array.from({ length: r.site_count }, (_, i) => ({ name: `Site ${i + 1}`, users: r.user_count ? Math.ceil(r.user_count / r.site_count) : undefined, ...(r.answers || {}) }));
        const sizing = sizeRequirement(f.params.sizing || {}, sites);
        const products = await catalogue(c); const mappings = (await c.query(`SELECT * FROM product_mappings WHERE approval_status='approved' AND framework_id=$1`, [f.framework.id])).rows;
        const svc = Object.fromEntries((await c.query(`SELECT sku,name FROM products WHERE sku LIKE 'SV-%'`)).rows.map(x => [x.sku, x.name]));
        const classCodes = [...new Set(cls.flatMap(x => [x.final_code, ...x.secondary_codes]).filter(Boolean))];
        const bom = generateBom({ mode: b.mode, tier: b.tier, classCodes, confirmed, resolutions: f.resolutions, components: f.components, templates: f.templates, categories: f.categories, products, mappings, brands: f.brands, sizing, req: r, params: f.params, serviceNames: svc });
        const v = Number((await c.query('SELECT coalesce(max(version),0)+1 v FROM solutions WHERE requirement_id=$1', [r.id])).rows[0].v);
        await c.query(`UPDATE solutions SET status='superseded',customer_visible=false WHERE requirement_id=$1 AND status IN ('draft','in_review','approved','rejected')`, [r.id]);
        await reopenGate(c, r.id, 2);
        const sol = (await c.query('INSERT INTO solutions(requirement_id,version,framework_id,tier,architecture_code,sizing,content,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [r.id, v, f.framework.id, b.tier, b.architecture_code ?? null, sizing, { mode: b.mode, framework_status: f.framework.status, gaps: bom.gaps, assumptions: [], risks: [] }, user.id])).rows[0].id;
        for (const l of bom.lines) await c.query('INSERT INTO solution_bom_lines(solution_id,line_no,category_code,sku,description,qty,unit,role,technical_justification,mapping_basis,calc,pricing_status,assumptions,flags) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)', [sol, l.line_no, l.category_code ?? null, l.sku ?? null, l.description, l.qty, l.unit, l.role, l.technical_justification ?? null, l.mapping_basis, l.calc, l.pricing_status, l.assumptions ?? null, l.flags || []]);
        if (r.status === 'spec_approved') await moveRequirement(c, r, 'design');
        await record(c, audit, { requirement_id: r.id, entity: 'solution', entity_id: sol, decision: 'created', to: 'draft', actor: user.id, role: user.role, detail: { version: v, mode: b.mode, tier: b.tier, framework_status: f.framework.status } });
        return { status: 201, body: { id: sol, version: v, gaps: bom.gaps } };
      });
    },
    async getSolution({ params }) { const s = await solutionWithLines(pool, ensureId(params.sid)); if (!s || s.requirement_id !== params.id) throw notFound(); return { body: s }; },
    async addLine({ user, params, body }) {
      const b = P(S.line, body);
      return tx(async c => {
        const s = await ownSolution(c, params); if (s.status !== 'draft') throw conflict('solution_not_editable');
        if (b.sku) { if (!(await c.query('SELECT 1 FROM products WHERE sku=$1 AND active', [b.sku])).rowCount) throw bad('unknown_sku'); }
        const basis = b.sku ? 'manual' : 'catalogue_gap'; if (!b.sku && !b.assumptions) throw bad('sourcing_note_required', 'A line without a catalogue SKU needs a note on how it will be sourced.');
        const n = Number((await c.query('SELECT coalesce(max(line_no),0)+1 n FROM solution_bom_lines WHERE solution_id=$1', [s.id])).rows[0].n);
        await c.query('INSERT INTO solution_bom_lines(solution_id,line_no,category_code,sku,description,qty,role,technical_justification,mapping_basis,assumptions,calc) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [s.id, n, b.category_code ?? null, b.sku ?? null, b.description, b.qty, b.role, b.technical_justification ?? null, basis, b.assumptions ?? null, { source: 'manual_entry', by: user.id }]);
        await audit(c, user.id, 'solution.line.add', 'solution', s.id, { line: n });
        return { status: 201, body: { line_no: n } };
      });
    },
    async patchLine({ user, params, body }) {
      const b = P(S.linePatch, body);
      return tx(async c => {
        const s = await ownSolution(c, params); if (!['draft', 'in_review'].includes(s.status)) throw conflict('solution_not_editable');
        const l = (await c.query('SELECT * FROM solution_bom_lines WHERE solution_id=$1 AND line_no=$2 FOR UPDATE', [s.id, Number(params.line)])).rows[0]; if (!l) throw notFound();
        if (s.status === 'in_review' && (b.qty !== undefined || b.role !== undefined)) throw conflict('solution_in_review', 'Return the design to draft before changing quantities or roles.');
        if (b.verified !== undefined) {
          if (!hasPerm(user.role, 'solution:review')) throw forbidden();
          if (l.mapping_basis === 'catalogue_gap') throw bad('nothing_to_verify', 'A catalogue-gap line has no product to verify.');
          if (b.verified && (s.created_by === user.id) && user.role !== 'super_admin') throw conflict('self_verification', 'The preparer of a design cannot verify its datasheet checks; another reviewer must.');
          await c.query('UPDATE solution_bom_lines SET verified=$3,verified_by=$4,verified_at=CASE WHEN $3 THEN now() END WHERE solution_id=$1 AND line_no=$2', [s.id, l.line_no, b.verified, b.verified ? user.id : null]);
          await record(c, audit, { requirement_id: s.requirement_id, entity: 'bom_line', entity_id: l.id, decision: b.verified ? 'verified' : 'unverified', actor: user.id, role: user.role, detail: { sku: l.sku } });
        }
        const sets = [], p = [s.id, l.line_no]; for (const k of ['qty', 'role', 'technical_justification', 'assumptions']) if (b[k] !== undefined) { p.push(b[k]); sets.push(`${k}=$${p.length}`); }
        if (sets.length) { await c.query(`UPDATE solution_bom_lines SET ${sets.join(',')},verified=false,verified_by=NULL,verified_at=NULL WHERE solution_id=$1 AND line_no=$2`, p); await audit(c, user.id, 'solution.line.edit', 'solution', s.id, { line: l.line_no }); }
        return { body: { ok: true } };
      });
    },
    async deleteLine({ user, params }) {
      return tx(async c => { const s = await ownSolution(c, params); if (s.status !== 'draft') throw conflict('solution_not_editable'); const r = await c.query('DELETE FROM solution_bom_lines WHERE solution_id=$1 AND line_no=$2', [s.id, Number(params.line)]); if (!r.rowCount) throw notFound(); await audit(c, user.id, 'solution.line.delete', 'solution', s.id, { line: Number(params.line) }); return { body: { ok: true } }; });
    },
    async submitSolution({ user, params }) {
      return tx(async c => {
        const s = await ownSolution(c, params); if (s.status !== 'draft') throw conflict('solution_not_draft');
        const r = await getRequirement(c, s.requirement_id); const survey = await surveyOf(c, r.id);
        const cls = (await c.query('SELECT * FROM classifications WHERE requirement_id=$1', [r.id])).rows; const lines = await solutionLines(c, s.id);
        const blockers = designBlockers({ req: r, survey, classifications: cls, lines, phase: 'submit' }); if (blockers.length) throw conflict('design_blocked', blockers);
        await c.query(`UPDATE solutions SET status='in_review',submitted_by=$2,submitted_at=now() WHERE id=$1`, [s.id, user.id]);
        await moveRequirement(c, r, 'in_review');
        await record(c, audit, { requirement_id: r.id, entity: 'solution', entity_id: s.id, decision: 'submitted', from: 'draft', to: 'in_review', actor: user.id, role: user.role });
        return { body: { status: 'in_review' } };
      });
    },
    async reviewSolution({ user, params, body }) {
      const b = P(S.solReview, body);
      return tx(async c => {
        const s = await ownSolution(c, params); if (s.status !== 'in_review') throw conflict('solution_not_in_review');
        const r = await getRequirement(c, s.requirement_id);
        let to, self = false;
        if (b.decision === 'approve') {
          const chk = reviewerCheck({ solution: s, reviewer: user.id, delayHours: (await loadParams(c, s.framework_id)).governance?.self_review_delay_hours ?? 24, control: b.control });
          if (!chk.ok) throw conflict(chk.error, chk.detail); self = !!chk.self;
          const survey = await surveyOf(c, r.id); const cls = (await c.query('SELECT * FROM classifications WHERE requirement_id=$1', [r.id])).rows;
          const blockers = designBlockers({ req: r, survey, classifications: cls, lines: await solutionLines(c, s.id), phase: 'approve' }); if (blockers.length) throw conflict('design_blocked', blockers);
          to = 'approved';
        } else to = b.decision === 'reject' ? 'rejected' : 'draft';
        await c.query(`UPDATE solutions SET status=$2,reviewed_by=$3,reviewed_at=now(),review_note=$4,compensating_control=$5 WHERE id=$1`, [s.id, to, user.id, b.note, self ? b.control : null]);
        // Technical approval is not customer approval: the requirement stays in review until the customer decides (gate 2).
        if (to !== 'approved') await moveRequirement(c, r, 'design');
        await record(c, audit, { requirement_id: r.id, entity: 'solution', entity_id: s.id, decision: b.decision === 'approve' ? 'technically_approved' : to, from: 'in_review', to, actor: user.id, role: user.role, reason: b.note, control: self ? b.control : null });
        return { body: { status: to } };
      });
    },
    async publishSolution({ user, params }) {
      return tx(async c => {
        const s = await ownSolution(c, params); if (s.status !== 'approved') throw conflict('not_technically_approved');
        if (!(await gatePassed(c, s.requirement_id, 1))) throw conflict('gate_1_not_passed');
        await c.query('UPDATE solutions SET customer_visible=true WHERE id=$1', [s.id]);
        await record(c, audit, { requirement_id: s.requirement_id, entity: 'solution', entity_id: s.id, decision: 'published_to_customer', actor: user.id, role: user.role });
        return { body: { customer_visible: true } };
      });
    },
    async createReport({ user, params }) {
      return tx(async c => {
        const s = await ownSolution(c, params); const r = await getRequirement(c, s.requirement_id); const f = await loadFramework(c, s.framework_id);
        const lead = (await c.query('SELECT * FROM leads WHERE id=$1', [r.lead_id])).rows[0]; const lines = await solutionLines(c, s.id);
        const items = (await c.query('SELECT * FROM classifications WHERE requirement_id=$1 ORDER BY item_no', [r.id])).rows; const rcas = (await c.query('SELECT * FROM rca_records WHERE requirement_id=$1', [r.id])).rows;
        const survey = await surveyOf(c, r.id); const approvals = (await c.query('SELECT * FROM approval_records WHERE requirement_id=$1 ORDER BY id', [r.id])).rows;
        const vendorNotes = f.brands.map(b => ({ brand: b.display_name, relationship: b.relationship, note: b.notes || null, claim: ['authorised_partner', 'certified_partner'].includes(b.relationship) ? `Evidence: ${b.evidence_ref}` : 'No partner status is claimed.' }));
        const content = buildReport({ requirement: r, lead, framework: f.framework, items, rcas, solution: s, lines, gaps: s.content?.gaps || [], survey, approvals, resolutions: f.resolutions, classes: f.classes, scenarios: f.scenarios, vendorNotes });
        const v = Number((await c.query('SELECT coalesce(max(version),0)+1 v FROM recommendation_reports WHERE requirement_id=$1', [r.id])).rows[0].v);
        const id = (await c.query('INSERT INTO recommendation_reports(requirement_id,solution_id,version,framework_id,content,content_sha256,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [r.id, s.id, v, f.framework.id, content, sha256(content), user.id])).rows[0].id;
        await audit(c, user.id, 'solution.report.create', 'requirement', r.id, { version: v });
        return { status: 201, body: { id, version: v } };
      });
    },
    async getReport({ params }) { const x = (await pool.query('SELECT * FROM recommendation_reports WHERE id=$1 AND requirement_id=$2', [ensureId(params.rid), ensureId(params.id)])).rows[0]; if (!x) throw notFound(); return { body: x }; },
    async recordCustomerApproval({ user, params, body }) {
      const b = P(S.custApproval, body);
      return tx(async c => {
        const s = await ownSolution(c, params); if (s.status !== 'approved' || s.customer_decision) throw conflict('not_awaiting_customer');
        if (!(await c.query('SELECT 1 FROM files WHERE id=$1', [b.evidence_file])).rowCount) throw bad('unknown_evidence_file');
        const r = await lockReq(c, s.requirement_id);
        await c.query(`UPDATE solutions SET customer_decision=$2,customer_decided_at=now(),customer_decided_by=$3,customer_approver_name=$4,customer_approver_role=$5,customer_decision_note=$6,customer_evidence_file=$7 WHERE id=$1`, [s.id, b.decision, user.id, b.approver_name, b.approver_role, b.note ?? null, b.evidence_file]);
        if (b.decision === 'approved') await finishGate2(c, r, user.id, `Offline approval by ${b.approver_name} (${b.approver_role}); evidence file ${b.evidence_file}`);
        else await moveRequirement(c, r, 'design');
        await record(c, audit, { requirement_id: r.id, entity: 'solution', entity_id: s.id, decision: `customer_${b.decision}`, actor: user.id, role: user.role, reason: b.note, detail: { channel: 'offline_recorded_by_staff', approver: b.approver_name, evidence_file: b.evidence_file } });
        return { body: { customer_decision: b.decision } };
      });
    },
    // Quotation integration: create one ordinary RFQ from the approved, customer-approved design. Never twice.
    async toRfq({ user, params, body }) {
      const b = P(S.rfq, body);
      return tx(async c => {
        const s = await ownSolution(c, params); const r = await lockReq(c, s.requirement_id);
        if (s.status !== 'approved') throw conflict('not_technically_approved'); if (s.customer_decision !== 'approved') throw conflict('customer_approval_missing');
        if (!(await gatePassed(c, r.id, 1)) || !(await gatePassed(c, r.id, 2))) throw conflict('gates_not_passed');
        if (s.rfq_id) throw conflict('rfq_exists', 'An RFQ was already created from this design.');
        if (!r.user_id) throw conflict('no_customer_account', 'An RFQ belongs to a customer account; link one first.');
        const pos = b.gstin ? b.gstin.slice(0, 2) : b.place_of_supply; if (!pos) throw bad('invalid_request', ['provide gstin or place_of_supply']);
        const lines = await solutionLines(c, s.id);
        const incl = lines.filter(l => l.role === 'mandatory' && l.sku && !l.sku.startsWith('SV-') && l.mapping_basis !== 'catalogue_gap' && l.verified);
        const excluded = lines.filter(l => !incl.includes(l)).map(l => `${l.sku || l.description} (${l.role}${l.mapping_basis === 'catalogue_gap' ? ', catalogue gap' : ''}${l.sku && !l.verified && l.mapping_basis !== 'catalogue_gap' ? ', unverified' : ''})`);
        if (!incl.length) throw conflict('nothing_to_quote', 'No verified, mandatory catalogue product lines. Catalogue gaps and services are sourced separately.');
        const merged = new Map(); for (const l of incl) merged.set(l.sku, (merged.get(l.sku) || 0) + l.qty);
        const number = `SRTS-RFQ-${cy()}-${await nextNo(c, 'rfq-cy-' + cy(), '', 5)}`;
        const note = `Created from solution design ${r.number} v${s.version}. Not included (sourced separately): ${excluded.join('; ') || 'none'}.${b.notes ? ' ' + b.notes : ''}`.slice(0, 1900);
        const id = (await c.query('INSERT INTO rfqs(number,user_id,delivery_location,gstin,place_of_supply,installation,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [number, r.user_id, b.delivery_location, b.gstin ?? null, pos, b.installation, note])).rows[0].id;
        for (const [sku, qty] of merged) await c.query('INSERT INTO rfq_items(rfq_id,sku,qty) VALUES($1,$2,$3)', [id, sku, qty]);
        await c.query('UPDATE solutions SET rfq_id=$2 WHERE id=$1', [s.id, id]); await moveRequirement(c, r, 'rfq_created');
        await audit(c, user.id, 'rfq.create', 'rfq', id, { number, from_solution: s.id }); await rfqReceived(c, id);
        await record(c, audit, { requirement_id: r.id, entity: 'solution', entity_id: s.id, decision: 'rfq_created', actor: user.id, role: user.role, detail: { rfq: number } });
        return { status: 201, body: { id, number, excluded } };
      });
    },
  };
  async function ownSolution(c, params) { const s = (await c.query('SELECT * FROM solutions WHERE id=$1 AND requirement_id=$2 FOR UPDATE', [ensureId(params.sid), ensureId(params.id)])).rows[0]; if (!s) throw notFound(); return s; }
  async function loadParams(c, fid) { return (await c.query('SELECT parameters FROM framework_versions WHERE id=$1', [fid])).rows[0]?.parameters || {}; }
  return H;
}
