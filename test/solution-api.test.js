// Solution-engineering workflow over HTTP: lead gate, specification (gate 1), survey, technical review, customer approval (gate 2),
// RFQ conversion, customer isolation, immutable approvals, framework governance and brand-claim control.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = '/api/v1/admin/solution', C = '/api/v1/solution', F = '/api/v1/admin/framework';
const mk = async (role, email) => { const c = new Client(app.base); await c.loginStaff(email, role); return c; };
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };
const err = (r, code, s = 409) => { assert.equal(r.status, s, JSON.stringify(r.body)); assert.equal(r.body.error, code); return r.body; };

test('requirement to RFQ: every gate holds and every decision is recorded', async () => {
  const cust = new Client(app.base), other = new Client(app.base); await cust.loginCustomer('sol-a@x.in', 'School A'); await other.loginCustomer('sol-b@x.in', 'Co B');
  const sales = await mk('sales_manager', 'sol-s@sri.in'), qm = await mk('quotation_manager', 'sol-q@sri.in'), qm2 = await mk('quotation_manager', 'sol-q2@sri.in');
  const r = ok(await cust.req('POST', `${C}/requirements`, { title: 'Wi-Fi keeps dropping', description: 'Our school has 120 users across 2 floors. Wi-Fi is very slow and disconnects in classrooms.', user_count: 120, site_count: 1 }), 201);
  const id = r.id, R = `${A}/requirements/${id}`;
  err(await sales.req('POST', `${R}/status`, { to: 'discovery' }), 'lead_not_qualified');
  err(await sales.req('POST', `${R}/lead`, { status: 'qualified', reason: 'called' }), 'decision_maker_required', 400);
  ok(await sales.req('POST', `${R}/lead`, { status: 'qualified', reason: 'Spoke to principal', decision_maker: 'Principal' }));
  ok(await sales.req('POST', `${R}/status`, { to: 'discovery' }));
  ok(await sales.req('POST', `${R}/analyse`));
  let b = ok(await sales.req('GET', R));
  assert.ok(b.classifications.length >= 1 && b.classifications.every(c => c.status === 'proposed'), 'machine proposals are not decisions');
  const crs0 = ok(await sales.req('POST', `${R}/crs`), 201);
  err(await sales.req('POST', `${R}/crs/${crs0.id}/send`), 'classification_review_pending');
  for (const c of b.classifications) ok(await sales.req('POST', `${R}/classifications/${c.id}/decision`, c.machine.primary ? { decision: 'accept', reason: 'Reviewed' } : { decision: 'reject', reason: 'Context sentence, not a requirement' }));
  const crs = ok(await sales.req('POST', `${R}/crs`), 201); ok(await sales.req('POST', `${R}/crs/${crs.id}/send`));
  err(await qm.req('POST', `${R}/solutions`, {}), 'gate_1_not_passed');
  assert.equal((await other.req('GET', `${C}/requirements/${id}`)).status, 404, 'another customer cannot see it');
  const cv = ok(await cust.req('GET', `${C}/requirements/${id}`)); assert.ok(!('classifications' in cv) && !('rca' in cv));
  ok(await cust.req('POST', `${C}/requirements/${id}/specifications/${crs.id}/decision`, { decision: 'approved', approver_name: 'Mr Rao', approver_role: 'Principal', confirm: true }));
  err(await sales.req('PATCH', R, { title: 'changed' }), 'requirement_locked');
  err(await sales.req('POST', `${R}/rca`, { cause: 'Bad channels', cause_status: 'confirmed' }), 'evidence_required', 400);
  ok(await sales.req('POST', `${R}/rca`, { cause: 'AP overload', cause_status: 'confirmed', evidence: 'Controller export shows 40 clients per AP', resolution_code: 'C1' }), 201);
  const sol = ok(await sales.req('POST', `${R}/solutions`, { tier: 'professional', mode: 'evidence' }), 201), S = `${R}/solutions/${sol.id}`;
  const e1 = err(await sales.req('POST', `${S}/submit`), 'design_blocked'); assert.ok(e1.detail.some(d => /survey is mandatory/.test(d)));
  err(await sales.req('PUT', `${R}/survey`, { status: 'scheduled' }), 'authority_required', 400);
  ok(await sales.req('PUT', `${R}/survey`, { status: 'scheduled', authority_ref: 'Letter dated 2026-12-01' }));
  ok(await sales.req('PUT', `${R}/survey`, { status: 'done', report: { facts: ['Rack in server room, no UPS'] } }));
  err(await sales.req('POST', `${R}/survey/review`, {}), 'forbidden', 403); // the sales manager recorded the survey and has no review permission; the compensating-control rule for a reviewer who recorded it is covered in solution-engine.test.js
  ok(await qm.req('POST', `${R}/survey/review`, {}));
  ok(await cust.req('POST', `${C}/requirements/${id}/survey/confirm`, { confirmed_by_name: 'Mr Rao', confirm: true }));
  let sd = ok(await sales.req('GET', S));
  for (const l of sd.lines.filter(l => l.mapping_basis === 'catalogue_gap')) ok(await sales.req('PATCH', `${S}/lines/${l.line_no}`, { assumptions: 'Source via distributor quotation after survey.' }));
  ok(await sales.req('POST', `${S}/submit`));
  err(await sales.req('POST', `${S}/review`, { decision: 'approve', note: 'ok' }), 'forbidden', 403); // sales cannot review
  const e2 = err(await qm.req('POST', `${S}/review`, { decision: 'approve', note: 'ok' }), 'design_blocked'); assert.ok(e2.detail.some(d => /not verified against a datasheet/.test(d)));
  for (const l of sd.lines.filter(l => l.mapping_basis !== 'catalogue_gap')) ok(await qm.req('PATCH', `${S}/lines/${l.line_no}`, { verified: true }));
  ok(await qm2.req('POST', `${S}/review`, { decision: 'approve', note: 'Datasheets checked' }));
  err(await qm.req('POST', `${S}/rfq`, { delivery_location: 'Hyderabad', place_of_supply: '36' }), 'customer_approval_missing');
  assert.equal(ok(await cust.req('GET', `${C}/requirements/${id}`)).proposal, null, 'not visible before staff publish');
  ok(await qm.req('POST', `${S}/publish`));
  const pv = ok(await cust.req('GET', `${C}/requirements/${id}`)).proposal; assert.ok(pv && !/score|flags|paise|calc/i.test(JSON.stringify(pv)), 'proposal must not leak internals');
  ok(await cust.req('POST', `${C}/requirements/${id}/proposals/${sol.id}/decision`, { decision: 'approved', approver_name: 'Mr Rao', approver_role: 'Principal', confirm: true }));
  const rfq = ok(await qm.req('POST', `${S}/rfq`, { delivery_location: 'Hyderabad', place_of_supply: '36' }), 201);
  err(await qm.req('POST', `${S}/rfq`, { delivery_location: 'Hyderabad', place_of_supply: '36' }), 'rfq_exists');
  assert.equal((await pool.query('SELECT count(*)::int n FROM rfqs WHERE number=$1', [rfq.number])).rows[0].n, 1);
  assert.equal(ok(await qm.req('POST', `${S}/report`), 201).version, 1);
  b = ok(await sales.req('GET', R)); assert.equal(b.requirement.status, 'rfq_created'); assert.deepEqual(b.gates.map(g => g.status), ['passed', 'passed']);
  await assert.rejects(pool.query(`UPDATE approval_records SET reason='x' WHERE requirement_id=$1`, [id]), /cannot be changed/);
  await assert.rejects(pool.query(`UPDATE solution_bom_lines SET qty=qty+1 WHERE solution_id=$1`, [sol.id]), /cannot be changed/);
});

test('customers cannot approve for others, staff cannot approve for customers, and framework rules hold', async () => {
  const cust = new Client(app.base); await cust.loginCustomer('sol-c@x.in', 'Co C');
  const sales = await mk('sales_manager', 'sol-s3@sri.in'), root = await mk('super_admin', 'sol-r@sri.in'), pm = await mk('product_manager', 'sol-p@sri.in');
  assert.equal((await cust.req('GET', `${A}/overview`)).status, 403, 'customers have no staff access');
  assert.equal((await sales.req('GET', `${C}/requirements`)).status, 403);
  const r = ok(await cust.req('POST', `${C}/requirements`, { title: 'Camera freeze', description: 'Our CCTV cameras freeze at night and recordings are missing.', submit: false }), 201); assert.equal(r.status, 'draft');
  assert.equal((await sales.req('GET', `${A}/requirements/${r.id}`)).status, 200);
  assert.equal((await cust.req('PATCH', `${C}/requirements/${r.id}`, { status: 'spec_approved' })).status, 400, 'strict body: no status field');
  // vendor claims: partner status needs evidence
  err(await root.req('PATCH', `${F}/brands/Cisco`, { relationship: 'authorised_partner' }), 'evidence_required', 400);
  assert.equal((await sales.req('PATCH', `${F}/brands/Cisco`, { relationship: 'unverified' })).status, 403);
  // framework: published versions are frozen, drafts are cloned and need review before publish
  const vs = ok(await pm.req('GET', `${F}/versions`)).versions; assert.ok(vs.length >= 1); assert.equal((await pm.req('POST', `${F}/versions/${vs[0].id}/clone`, { label: 'x' })).status, 403);
  const d = ok(await root.req('POST', `${F}/versions/${vs[0].id}/clone`, { label: 'Draft with edits' }), 201);
  err(await root.req('POST', `${F}/versions/${d.id}/status`, { to: 'published', reason: 'skip review' }), 'invalid_transition');
  const full = ok(await root.req('GET', `${F}/versions/${d.id}`)); assert.equal(full.classes.length, 114);
  const k = full.classes.find(c => c.level === 2); ok(await root.req('PATCH', `${F}/versions/${d.id}/classes/${k.id}`, { keywords: [...k.keywords, 'zzz-test'] }));
  assert.equal((await root.req('PATCH', `${F}/versions/${d.id}/classes/${k.id}`, { code: 'ZZ' })).status, 400, 'code is not editable');
});

test('classification review: the screenshot case (no machine class, human changes it, then accepts) works; the class picker list and flexible wording are served', async () => {
  const cust = new Client(app.base); await cust.loginCustomer('sol-c@x.in', 'Cls Co'); const sales = await mk('sales_manager', 'sol-cs@sri.in'), eng = await mk('support_engineer', 'sol-ce@sri.in');
  const id = ok(await cust.req('POST', `${C}/requirements`, { title: 'Slow internet', description: 'The internet is very slow and the webpages are buffering a lot.\nxyzzy plugh quux frobnicate.', user_count: 20, site_count: 1 }), 201).id, R = `${A}/requirements/${id}`;
  ok(await sales.req('POST', `${R}/lead`, { status: 'qualified', reason: 'Called', decision_maker: 'Owner' })); ok(await sales.req('POST', `${R}/status`, { to: 'discovery' })); ok(await sales.req('POST', `${R}/analyse`));
  let b = ok(await sales.req('GET', R)); assert.ok(Array.isArray(b.classes) && b.classes.length > 20 && b.classes.some(c => c.code === 'A1' && c.name && c.layer), 'class picker list');
  assert.ok(b.classes.every(c => Object.keys(c).sort().join() === 'code,layer,name'), 'only code, name and layer are exposed');
  const slow = b.classifications.find(c => /internet/i.test(c.statement)), junk = b.classifications.find(c => /xyzzy/.test(c.statement));
  assert.equal(slow.machine.primary.code, 'A1', 'flexible wording now classifies the customer\'s sentence'); assert.ok(junk && junk.machine.primary === null);
  const D = c => `${R}/classifications/${c.id}/decision`;
  err(await sales.req('POST', D(junk), { decision: 'accept', reason: 'Reviewed' }), 'nothing_to_accept', 400);
  err(await sales.req('POST', D(junk), { decision: 'change', final_code: 'ZZ9', reason: 'Wrong code' }), 'unknown_class', 400);
  assert.equal((await eng.req('POST', D(junk), { decision: 'change', final_code: 'A1', reason: 'Read-only role' })).status, 403, 'read-only role');
  assert.equal(ok(await sales.req('POST', D(junk), { decision: 'change', final_code: 'A1', secondary_codes: ['C1'], reason: 'Slow internet classification' })).status, 'changed');
  const acc = ok(await sales.req('POST', D(junk), { decision: 'accept', reason: 'Confirmed' })); assert.equal(acc.status, 'accepted'); assert.equal(acc.final_code, 'A1', 'accepting confirms the class the human chose; it is not an error');
  ok(await sales.req('POST', D(slow), { decision: 'accept', reason: 'Confirmed' }));
  b = ok(await sales.req('GET', R)); const j = b.classifications.find(c => c.id === junk.id); assert.equal(j.status, 'accepted'); assert.equal(j.final_code, 'A1'); assert.deepEqual(j.secondary_codes, ['C1']);
  const cv = ok(await cust.req('GET', `${C}/requirements/${id}`)); assert.ok(!('classes' in cv) && !('classifications' in cv), 'customers never see classes or classifications');
});
