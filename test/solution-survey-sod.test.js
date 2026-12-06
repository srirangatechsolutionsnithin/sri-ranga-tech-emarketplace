// Separation of duties on the site survey, over HTTP: whoever recorded the survey cannot review it without recording a compensating control;
// a different reviewer can; the control is stored in the approval record.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = '/api/v1/admin/solution', C = '/api/v1/solution';
const mk = async (role, email) => { const c = new Client(app.base); await c.loginStaff(email, role); return c; };
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };

// brings a requirement to the point where a survey can be recorded (lead qualified, specification approved, root cause and design started)
async function toSurvey(email) {
  const cust = new Client(app.base); await cust.loginCustomer(email, 'Sod School'); const sales = await mk('sales_manager', `s-${email}`);
  const id = ok(await cust.req('POST', `${C}/requirements`, { title: 'Wi-Fi keeps dropping', description: 'Our school has 120 users across 2 floors. Wi-Fi is very slow and disconnects in classrooms.', user_count: 120, site_count: 1 }), 201).id, R = `${A}/requirements/${id}`;
  ok(await sales.req('POST', `${R}/lead`, { status: 'qualified', reason: 'Spoke to principal', decision_maker: 'Principal' })); ok(await sales.req('POST', `${R}/status`, { to: 'discovery' })); ok(await sales.req('POST', `${R}/analyse`));
  const b = ok(await sales.req('GET', R));
  for (const c of b.classifications) ok(await sales.req('POST', `${R}/classifications/${c.id}/decision`, c.machine.primary ? { decision: 'accept', reason: 'Reviewed' } : { decision: 'reject', reason: 'Context sentence, not a requirement' }));
  const crs = ok(await sales.req('POST', `${R}/crs`), 201); ok(await sales.req('POST', `${R}/crs/${crs.id}/send`));
  ok(await cust.req('POST', `${C}/requirements/${id}/specifications/${crs.id}/decision`, { decision: 'approved', approver_name: 'Mr Rao', approver_role: 'Principal', confirm: true }));
  return { id, R, sales };
}

test('the recorder of a survey needs a compensating control to review it; another reviewer does not', async () => {
  const { id, R } = await toSurvey('sod-a@x.in'); const qm = await mk('quotation_manager', 'sod-q1@sri.in'), qm2 = await mk('quotation_manager', 'sod-q2@sri.in');
  ok(await qm.req('PUT', `${R}/survey`, { status: 'scheduled', authority_ref: 'Letter dated 2026-12-01' })); ok(await qm.req('PUT', `${R}/survey`, { status: 'done', report: { facts: ['Rack in server room, no UPS'] } }));
  const refused = await qm.req('POST', `${R}/survey/review`, {}); assert.equal(refused.status, 400, JSON.stringify(refused.body)); assert.equal(refused.body.error, 'compensating_control_required');
  assert.equal((await qm.req('POST', `${R}/survey/review`, { control: '   ' })).status, 400, 'a blank control does not count');
  assert.equal((await pool.query(`SELECT status FROM survey_records WHERE requirement_id=$1`, [id])).rows[0].status, 'done', 'the refused attempts did not review it');
  ok(await qm2.req('POST', `${R}/survey/review`, {})); // a different reviewer needs no control
  const rec = (await pool.query(`SELECT compensating_control FROM approval_records WHERE requirement_id=$1 AND entity='survey' AND decision='reviewed'`, [id])).rows; assert.equal(rec.length, 1); assert.equal(rec[0].compensating_control, null);
});

test('with a recorded control the recorder may review, and the control is stored', async () => {
  const { id, R } = await toSurvey('sod-b@x.in'); const qm = await mk('quotation_manager', 'sod-q3@sri.in');
  ok(await qm.req('PUT', `${R}/survey`, { status: 'scheduled', authority_ref: 'Letter dated 2026-12-02' })); ok(await qm.req('PUT', `${R}/survey`, { status: 'done', report: { facts: ['Two switch cabinets'] } }));
  ok(await qm.req('POST', `${R}/survey/review`, { control: 'Peer check by the field engineer against the site checklist' }));
  const rec = (await pool.query(`SELECT compensating_control FROM approval_records WHERE requirement_id=$1 AND entity='survey' AND decision='reviewed'`, [id])).rows;
  assert.equal(rec.length, 1); assert.equal(rec[0].compensating_control, 'Peer check by the field engineer against the site checklist');
});
