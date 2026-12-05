// Customer-facing handlers. A customer sees only their own organisation's requirements, and never internal analysis:
// no machine scores, root-cause notes, flags, margins or procurement data. Approvals here are the customer's own.
import { classify, discoveryQuestions } from './engine.js';
import { customerProposal } from './documents.js';
import { HttpError, bad, notFound, conflict, isId, activeFramework, loadFramework, nextNo, record, setGate, finishGate2, moveRequirement, getRequirement, solutionLines } from './service.js';

export function customerHandlers({ pool, tx, audit, z }) {
  const P = (schema, body) => { const r = schema.safeParse(body ?? {}); if (!r.success) throw new HttpError(400, 'invalid_request', r.error.issues.map(i => i.path.join('.') + ': ' + i.message)); return r.data; };
  const ans = z.record(z.string().max(60), z.union([z.string().max(2000), z.number(), z.boolean()]));
  const S = {
    create: z.object({ title: z.string().trim().min(3).max(200), description: z.string().trim().min(10).max(8000), segment: z.string().trim().max(80).optional(), industry: z.string().trim().max(120).optional(), site_count: z.number().int().min(1).max(500).default(1), user_count: z.number().int().min(1).max(100000).optional(), answers: ans.default({}), submit: z.boolean().default(true) }).strict(),
    patch: z.object({ title: z.string().trim().min(3).max(200).optional(), description: z.string().trim().min(10).max(8000).optional(), segment: z.string().trim().max(80).optional(), industry: z.string().trim().max(120).optional(), site_count: z.number().int().min(1).max(500).optional(), user_count: z.number().int().min(1).max(100000).optional(), answers: ans.optional(), submit: z.boolean().optional() }).strict(),
    answer: z.object({ answer: z.string().trim().min(1).max(4000) }).strict(),
    decide: z.object({ decision: z.enum(['approved', 'rejected']), approver_name: z.string().trim().min(2).max(200), approver_role: z.string().trim().min(2).max(200), note: z.string().trim().max(1000).optional(), confirm: z.literal(true) }).strict(),
    pdecide: z.object({ decision: z.enum(['approved', 'declined']), approver_name: z.string().trim().min(2).max(200), approver_role: z.string().trim().min(2).max(200), note: z.string().trim().max(1000).optional(), confirm: z.literal(true) }).strict(),
    survey: z.object({ confirmed_by_name: z.string().trim().min(2).max(200), confirm: z.literal(true) }).strict(),
  };
  // Own = requirements of the caller's organisation (or themselves). `ids` come from orgAccess.
  const own = async (db, id, ids, lock = false) => { if (!isId(id)) throw notFound(); const r = await getRequirement(db, id, { lock }); if (!r || !ids.includes(r.user_id)) throw notFound(); return r; };
  const needApprover = ok => { if (!ok) throw new HttpError(403, 'forbidden', 'Your role in the organisation may not approve specifications or designs.'); };

  async function view(db, r) {
    const q = (sql, p = [r.id]) => db.query(sql, p).then(x => x.rows);
    const [clar, files, crs, survey] = await Promise.all([
      q('SELECT id,question,answer,asked_at,answered_at FROM clarifications WHERE requirement_id=$1 ORDER BY asked_at'),
      q('SELECT rf.file_id,rf.label,f.name FROM requirement_files rf JOIN files f ON f.id=rf.file_id WHERE rf.requirement_id=$1 ORDER BY rf.created_at'),
      q(`SELECT id,version,status,content,created_at,sent_at,decided_at,approver_name,approver_role FROM crs_versions WHERE requirement_id=$1 AND status IN ('sent','approved','rejected') ORDER BY version`),
      q('SELECT status,mandatory,report,customer_confirmed_at FROM survey_records WHERE requirement_id=$1').then(x => x[0] || null),
    ]);
    const sol = (await q(`SELECT * FROM solutions WHERE requirement_id=$1 AND status='approved' AND customer_visible ORDER BY version DESC LIMIT 1`))[0];
    const lead = (await q('SELECT org_name,contact_name,email,phone,timeline,decision_maker FROM leads WHERE id=$1', [r.lead_id]))[0];
    const crsApproved = crs.some(c => c.status === 'approved');
    return {
      requirement: { id: r.id, number: r.number, title: r.title, status: r.status, description: r.description, segment: r.segment, industry: r.industry, site_count: r.site_count, user_count: r.user_count, answers: r.answers, created_at: r.created_at, updated_at: r.updated_at },
      clarifications: clar, files, specifications: crs,
      survey: survey ? { status: survey.status, needed: survey.mandatory, facts_to_confirm: survey.status === 'reviewed' ? (survey.report?.facts_for_customer ?? survey.report?.facts ?? null) : null, confirmed_at: survey.customer_confirmed_at } : null,
      proposal: sol ? { id: sol.id, version: sol.version, decision: sol.customer_decision, ...customerProposal({ requirement: r, lead, solution: sol, lines: await solutionLines(db, sol.id), crsApproved }) } : null,
    };
  }

  const H = {
    async questions({ query }) {
      const fw = await activeFramework(pool); if (!fw) return { body: { questions: [] } };
      const f = await loadFramework(pool, fw.id); const text = String(query.text || '').slice(0, 4000);
      const codes = text.length > 10 ? [...new Set(classify({ text, classes: f.classes, refs: f.refs, params: f.params.classification }).items.map(i => i.primary?.code).filter(Boolean))] : [];
      const questions = discoveryQuestions(f.refs, codes).map(q => ({ key: q.key, label: q.label, type: q.type, options: q.options, required: !!q.required, hint: q.hint }));
      return { body: { questions, note: 'These questions help us understand your situation. Answer what you know; leave the rest and we will ask or check on site.' } };
    },
    async create({ user, body, ids, canWrite }) {
      if (!canWrite) throw new HttpError(403, 'forbidden');
      const b = P(S.create, body);
      return tx(async c => {
        const fw = await activeFramework(c); if (!fw) throw conflict('service_unavailable');
        const u = (await c.query('SELECT email,full_name,phone,organisation FROM users WHERE id=$1', [user.id])).rows[0];
        const ln = await nextNo(c, 'sre-lead', 'SRE_LED_');
        const lead = (await c.query(`INSERT INTO leads(number,user_id,source,contact_name,org_name,email,phone,need,created_by) VALUES($1,$2,'customer_portal',$3,$4,$5,$6,$7,$2) RETURNING id`, [ln, user.id, u.full_name, u.organisation, u.email, u.phone, b.description.slice(0, 500)])).rows[0];
        const rn = await nextNo(c, 'sre-req', 'SRE_REQ_');
        const r = (await c.query(`INSERT INTO requirements(number,lead_id,user_id,channel,status,title,description,segment,industry,site_count,user_count,answers,framework_id,created_by) VALUES($1,$2,$3,'customer',$4,$5,$6,$7,$8,$9,$10,$11,$12,$3) RETURNING id,number,status`, [rn, lead.id, user.id, b.submit ? 'submitted' : 'draft', b.title, b.description, b.segment ?? null, b.industry ?? null, b.site_count, b.user_count ?? null, b.answers, fw.id])).rows[0];
        await record(c, audit, { requirement_id: r.id, entity: 'requirement', entity_id: r.id, decision: b.submit ? 'submitted_by_customer' : 'draft_saved', to: r.status, actor: user.id, role: 'customer' });
        return { status: 201, body: r };
      });
    },
    async list({ ids }) { return { body: { requirements: (await pool.query('SELECT id,number,title,status,created_at,updated_at FROM requirements WHERE user_id = ANY($1::uuid[]) ORDER BY updated_at DESC LIMIT 200', [ids])).rows } }; },
    async get({ params, ids }) { const r = await own(pool, params.id, ids); return { body: await view(pool, r) }; },
    async patch({ user, params, body, ids, canWrite }) {
      if (!canWrite) throw new HttpError(403, 'forbidden'); const b = P(S.patch, body);
      return tx(async c => {
        const r = await own(c, params.id, ids, true);
        if (!['draft', 'needs_clarification'].includes(r.status)) throw conflict('requirement_locked', 'This requirement is with Sri Ranga Tech Solutions. Reply to a clarification or contact us to change it.');
        const sets = [], p = [r.id]; for (const k of ['title', 'description', 'segment', 'industry', 'site_count', 'user_count']) if (b[k] !== undefined) { p.push(b[k]); sets.push(`${k}=$${p.length}`); }
        if (b.answers) { p.push({ ...r.answers, ...b.answers }); sets.push(`answers=$${p.length}`); }
        if (sets.length) await c.query(`UPDATE requirements SET ${sets.join(',')},version=version+1,updated_at=now() WHERE id=$1`, p);
        if (b.submit && r.status === 'draft') await moveRequirement(c, r, 'submitted');
        await audit(c, user.id, 'solution.requirement.customer_edit', 'requirement', r.id, { fields: Object.keys(b) });
        return { body: { ok: true, status: r.status } };
      });
    },
    async answerClarification({ user, params, body, ids }) {
      const b = P(S.answer, body);
      return tx(async c => {
        const r = await own(c, params.id, ids, true); if (['closed', 'cancelled'].includes(r.status)) throw conflict('requirement_closed');
        const cl = (await c.query('SELECT * FROM clarifications WHERE id=$1 AND requirement_id=$2 FOR UPDATE', [isId(params.cid) ? params.cid : '00000000-0000-0000-0000-000000000000', r.id])).rows[0]; if (!cl) throw notFound();
        if (cl.answer) throw conflict('already_answered');
        await c.query('UPDATE clarifications SET answer=$2,answered_by=$3,answered_at=now() WHERE id=$1', [cl.id, b.answer, user.id]);
        const open = Number((await c.query('SELECT count(*) n FROM clarifications WHERE requirement_id=$1 AND answer IS NULL', [r.id])).rows[0].n);
        if (!open && r.status === 'needs_clarification') await moveRequirement(c, r, 'submitted');
        await audit(c, user.id, 'solution.clarification.answer', 'requirement', r.id, {});
        return { body: { ok: true, open } };
      });
    },
    // Gate 1: only the customer approves the specification. The text approved is the version stored (its hash is in the record).
    async decideCrs({ user, params, body, ids, canApprove }) {
      needApprover(canApprove); const b = P(S.decide, body);
      return tx(async c => {
        const r = await own(c, params.id, ids, true);
        const crs = (await c.query('SELECT * FROM crs_versions WHERE id=$1 AND requirement_id=$2 FOR UPDATE', [isId(params.cid) ? params.cid : '00000000-0000-0000-0000-000000000000', r.id])).rows[0]; if (!crs) throw notFound();
        if (crs.status !== 'sent') throw conflict('spec_not_open', 'This version is not awaiting your decision.');
        await c.query(`UPDATE crs_versions SET status=$2,decided_at=now(),decided_by=$3,approver_name=$4,approver_role=$5,decision_note=$6 WHERE id=$1`, [crs.id, b.decision, user.id, b.approver_name, b.approver_role, b.note ?? null]);
        if (b.decision === 'approved') { await setGate(c, r.id, 1, user.id, `Approved online by ${b.approver_name} (${b.approver_role}); version ${crs.version}; sha256 ${crs.content_sha256}`); await moveRequirement(c, r, 'spec_approved'); }
        else await moveRequirement(c, r, 'discovery');
        await record(c, audit, { requirement_id: r.id, entity: 'crs', entity_id: crs.id, decision: b.decision, from: 'sent', to: b.decision, actor: user.id, role: 'customer', reason: b.note, detail: { channel: 'customer_portal', approver: b.approver_name, role: b.approver_role, version: crs.version, sha256: crs.content_sha256 } });
        return { body: { status: b.decision } };
      });
    },
    async confirmSurvey({ user, params, body, ids, canApprove }) {
      needApprover(canApprove); const b = P(S.survey, body);
      return tx(async c => {
        const r = await own(c, params.id, ids, true); const s = (await c.query('SELECT * FROM survey_records WHERE requirement_id=$1 FOR UPDATE', [r.id])).rows[0];
        if (!s || s.status !== 'reviewed') throw conflict('survey_not_ready', 'The survey is confirmed only after our engineers have recorded and reviewed it.');
        await c.query(`UPDATE survey_records SET status='customer_confirmed',customer_confirmed_at=now(),confirmed_by_name=$2 WHERE requirement_id=$1`, [r.id, b.confirmed_by_name]);
        await record(c, audit, { requirement_id: r.id, entity: 'survey', entity_id: s.id, decision: 'customer_confirmed', from: 'reviewed', to: 'customer_confirmed', actor: user.id, role: 'customer', detail: { confirmed_by: b.confirmed_by_name } });
        return { body: { status: 'customer_confirmed' } };
      });
    },
    // Gate 2 (customer part): only after technical approval and publication by staff.
    async decideProposal({ user, params, body, ids, canApprove }) {
      needApprover(canApprove); const b = P(S.pdecide, body);
      return tx(async c => {
        const r = await own(c, params.id, ids, true);
        const s = (await c.query('SELECT * FROM solutions WHERE id=$1 AND requirement_id=$2 FOR UPDATE', [isId(params.sid) ? params.sid : '00000000-0000-0000-0000-000000000000', r.id])).rows[0];
        if (!s || !s.customer_visible) throw notFound();
        if (s.status !== 'approved' || s.customer_decision) throw conflict('not_awaiting_decision');
        await c.query(`UPDATE solutions SET customer_decision=$2,customer_decided_at=now(),customer_decided_by=$3,customer_approver_name=$4,customer_approver_role=$5,customer_decision_note=$6 WHERE id=$1`, [s.id, b.decision, user.id, b.approver_name, b.approver_role, b.note ?? null]);
        if (b.decision === 'approved') await finishGate2(c, r, user.id, `Approved online by ${b.approver_name} (${b.approver_role}); proposal version ${s.version}`);
        else await moveRequirement(c, r, 'design');
        await record(c, audit, { requirement_id: r.id, entity: 'solution', entity_id: s.id, decision: `customer_${b.decision}`, actor: user.id, role: 'customer', reason: b.note, detail: { channel: 'customer_portal', approver: b.approver_name, role: b.approver_role, version: s.version } });
        return { body: { decision: b.decision } };
      });
    },
  };
  H._own = own;
  return H;
}
