import { orgAccess } from '../orgs.js';
import { staffHandlers } from '../solution/handlers-staff.js';
import { customerHandlers } from '../solution/handlers-customer.js';
import { frameworkHandlers } from '../solution/handlers-framework.js';
import { HttpError } from '../solution/service.js';

// Solution engineering: staff workspace under /admin/solution, framework administration under /admin/framework, and the
// customer's own requirements under /solution. Handlers return {status, body}; every refusal is an HttpError.
export function mountSolutionRoutes(app, { auth, need, fail, ah, z, V, pool, tx, audit, cy, rfqReceived, can, rawUpload, ingest }) {
  const staff = staffHandlers({ pool, tx, audit, z, cy, rfqReceived, hasPerm: can });
  const cust = customerHandlers({ pool, tx, audit, z });
  const fwk = frameworkHandlers({ pool, tx, audit, z });
  const run = (fn, extra) => ah(async (req, res) => {
    try {
      const out = await fn({ user: req.user, params: req.params, body: req.body, query: req.query, ...(extra ? await extra(req) : {}) });
      res.status(out.status || 200).json(out.body);
    } catch (e) { if (e instanceof HttpError) return fail(res, e.code, e.error, e.detail); if (e?.code === '23514' || e?.code === '23505' || e?.code === 'P0001') return fail(res, 409, 'conflict', String(e.message).slice(0, 300)); throw e; }
  });
  const A = `${V}/admin/solution`, F = `${V}/admin/framework`, C = `${V}/solution`;

  // ---- staff workspace ----
  app.get(`${A}/overview`, need('solution:read'), run(staff.overview));
  app.get(`${A}/requirements`, need('solution:read'), run(staff.list));
  app.post(`${A}/requirements`, need('solution:write'), run(staff.createInternal));
  app.get(`${A}/requirements/:id`, need('solution:read'), run(staff.get));
  app.patch(`${A}/requirements/:id`, need('solution:write'), run(staff.patch));
  app.post(`${A}/requirements/:id/lead`, need('solution:write'), run(staff.qualifyLead));
  app.post(`${A}/requirements/:id/facts`, need('solution:write'), run(staff.fact));
  app.post(`${A}/requirements/:id/clarifications`, need('solution:write'), run(staff.clarification));
  app.post(`${A}/requirements/:id/status`, need('solution:write'), run(staff.status));
  app.post(`${A}/requirements/:id/analyse`, need('solution:write'), run(staff.analyse));
  app.post(`${A}/requirements/:id/classifications/:cid/decision`, need('solution:write'), run(staff.decideClassification));
  app.post(`${A}/requirements/:id/rca`, need('solution:write'), run(staff.addRca));
  app.put(`${A}/requirements/:id/survey`, need('solution:write'), run(staff.putSurvey));
  app.post(`${A}/requirements/:id/survey/review`, need('solution:review'), run(staff.reviewSurvey));
  app.post(`${A}/requirements/:id/crs`, need('solution:write'), run(staff.createCrs));
  app.post(`${A}/requirements/:id/crs/:cid/send`, need('solution:write'), run(staff.sendCrs));
  app.post(`${A}/requirements/:id/crs/:cid/offline-decision`, need('solution:write'), run(staff.recordCrsApproval));
  app.post(`${A}/requirements/:id/solutions`, need('solution:write'), run(staff.createSolution));
  app.get(`${A}/requirements/:id/solutions/:sid`, need('solution:read'), run(staff.getSolution));
  app.post(`${A}/requirements/:id/solutions/:sid/lines`, need('solution:write'), run(staff.addLine));
  app.patch(`${A}/requirements/:id/solutions/:sid/lines/:line`, need('solution:write'), run(staff.patchLine));
  app.delete(`${A}/requirements/:id/solutions/:sid/lines/:line`, need('solution:write'), run(staff.deleteLine));
  app.post(`${A}/requirements/:id/solutions/:sid/submit`, need('solution:write'), run(staff.submitSolution));
  app.post(`${A}/requirements/:id/solutions/:sid/review`, need('solution:review'), run(staff.reviewSolution));
  app.post(`${A}/requirements/:id/solutions/:sid/publish`, need('solution:review'), run(staff.publishSolution));
  app.post(`${A}/requirements/:id/solutions/:sid/customer-decision`, need('solution:write'), run(staff.recordCustomerApproval));
  app.post(`${A}/requirements/:id/solutions/:sid/report`, need('solution:write'), run(staff.createReport));
  app.get(`${A}/requirements/:id/reports/:rid`, need('solution:read'), run(staff.getReport));
  app.post(`${A}/requirements/:id/solutions/:sid/rfq`, need('quotation:write'), run(staff.toRfq));
  // Evidence of an offline approval or a customer document is stored like any other upload (virus-scanned, type-checked).
  app.post(`${A}/requirements/:id/files`, need('solution:write'), rawUpload, ah(async (req, res) => {
    if (!(await pool.query('SELECT 1 FROM requirements WHERE id=$1', [/^[0-9a-f-]{36}$/i.test(req.params.id) ? req.params.id : '00000000-0000-0000-0000-000000000000'])).rowCount) return fail(res, 404, 'not_found');
    const label = String(req.get('x-label') || '').slice(0, 120) || null;
    const f = await ingest(req, res, { kind: 'requirement', allowed: ['pdf', 'png', 'jpeg'], ownerId: req.user.id, bind: async (c, id) => { await c.query('INSERT INTO requirement_files(requirement_id,file_id,label,added_by) VALUES($1,$2,$3,$4)', [req.params.id, id, label, req.user.id]); await audit(c, req.user.id, 'solution.file.add', 'requirement', req.params.id, { file: id }); } });
    if (f) res.status(201).json({ id: f.id, name: f.name });
  }));

  // ---- framework administration ----
  app.get(`${F}/versions`, need('framework:read'), run(fwk.versions));
  app.get(`${F}/versions/:id`, need('framework:read'), run(fwk.get));
  app.get(`${F}/versions/:id/validate`, need('framework:read'), run(fwk.validate));
  app.post(`${F}/versions/:id/clone`, need('framework:write'), run(fwk.clone));
  app.put(`${F}/versions/:id/parameters`, need('framework:write'), run(fwk.setParams));
  app.patch(`${F}/versions/:id/:kind/:rid`, need('framework:write'), run(fwk.patchRow));
  app.post(`${F}/versions/:id/status`, need('framework:write'), run(fwk.transition));
  app.post(`${F}/versions/:id/mappings`, need('solution:write'), run(fwk.proposeMapping));
  app.post(`${F}/mappings/:mid/decision`, need('solution:review'), run(fwk.decideMapping));
  app.patch(`${F}/brands/:brand`, need('framework:write'), run(fwk.patchBrand));

  // ---- customer ----
  const isCustomer = (req, res, next) => req.user.role === 'customer' ? next() : fail(res, 403, 'forbidden');
  const cx = async req => { const a = await orgAccess(pool, req.user); return { ids: a.ids('rfq:read'), canWrite: a.can('rfq:write'), canApprove: a.can('quotation:write') }; };
  app.get(`${C}/discovery-questions`, auth, isCustomer, run(cust.questions));
  app.get(`${C}/requirements`, auth, isCustomer, run(cust.list, cx));
  app.post(`${C}/requirements`, auth, isCustomer, run(cust.create, cx));
  app.get(`${C}/requirements/:id`, auth, isCustomer, run(cust.get, cx));
  app.patch(`${C}/requirements/:id`, auth, isCustomer, run(cust.patch, cx));
  app.post(`${C}/requirements/:id/clarifications/:cid/answer`, auth, isCustomer, run(cust.answerClarification, cx));
  app.post(`${C}/requirements/:id/specifications/:cid/decision`, auth, isCustomer, run(cust.decideCrs, cx));
  app.post(`${C}/requirements/:id/survey/confirm`, auth, isCustomer, run(cust.confirmSurvey, cx));
  app.post(`${C}/requirements/:id/proposals/:sid/decision`, auth, isCustomer, run(cust.decideProposal, cx));
  app.post(`${C}/requirements/:id/files`, auth, isCustomer, rawUpload, ah(async (req, res) => {
    const a = await cx(req); if (!a.canWrite) return fail(res, 403, 'forbidden');
    const r = /^[0-9a-f-]{36}$/i.test(req.params.id) ? (await pool.query('SELECT status FROM requirements WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])', [req.params.id, a.ids])).rows[0] : null;
    if (!r) return fail(res, 404, 'not_found'); if (!['draft', 'needs_clarification', 'submitted', 'discovery'].includes(r.status)) return fail(res, 409, 'requirement_locked');
    const f = await ingest(req, res, { kind: 'requirement', allowed: ['pdf', 'png', 'jpeg'], ownerId: req.user.id, bind: async (c, id) => { await c.query('INSERT INTO requirement_files(requirement_id,file_id,label,added_by) VALUES($1,$2,$3,$4)', [req.params.id, id, String(req.get('x-label') || '').slice(0, 120) || null, req.user.id]); await audit(c, req.user.id, 'solution.file.add', 'requirement', req.params.id, { file: id }); } });
    if (f) res.status(201).json({ id: f.id, name: f.name });
  }));
}
