// Network assessment (master prompt section 16): the summary separates what the customer said, assumptions, recommendations, a planning estimate and survey items; it never prices or invents survey results.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { buildSummary, planText } = await import('../src/assessment.js'); const { pool } = await import('../src/db.js'); const { config } = await import('../src/config.js');
const A = { org_name: 'Rao Textiles', users_count: 60, locations: 2, floors: 3, internet: '100 Mbps fibre', router_firewall: 'Old consumer router', wifi_problems: 'Dead spots on floor 2', outages: 'Drops twice a week', security_concerns: 'No guest Wi-Fi separation', cctv_cameras: 12, server_needs: 'Tally and file server', budget_range: '5l_15l', preferred_date: '2027-02-01' };

test('summary: user-provided facts are kept verbatim and separate from assumptions, recommendations, estimates and survey items', () => {
  const s = buildSummary(A); assert.deepEqual(s.provided.find(p => p.label === 'Users'), { label: 'Users', value: '60' }); assert.ok(s.provided.some(p => p.value === 'Dead spots on floor 2'));
  assert.ok(!s.provided.some(p => p.label === 'Current switches'), 'unanswered fields are not invented');
  const ap = s.equipment.find(e => e.item === 'Wi-Fi access points'); assert.equal(ap.quantity, '3'); // 60 users / 30 = 2 but 3 floors need at least 3; 60 / 20 = 3
  assert.equal(s.equipment.find(e => e.item === 'Network video recorder').quantity, '1 (16 channels)'); assert.equal(s.equipment.find(e => e.item === 'IP cameras').quantity, '12');
  assert.ok(s.equipment.some(e => /additional location/.test(e.item) && e.quantity === '1'));
  assert.ok(s.recommendations.some(r => /second internet link/.test(r)) && s.recommendations.some(r => /wireless survey/.test(r)) && s.recommendations.some(r => /security review/.test(r)));
  assert.ok(s.assumptions.length >= 3 && s.survey.length >= 5); assert.equal(s.budget.stated, '₹5 to 15 lakh'); assert.match(s.budget.note, /does not price/);
  assert.ok(!/₹\s?\d[\d,]*(?!\d| lakh)/.test(JSON.stringify(s).replace(/₹\d+( to \d+)? lakh/g, '')), 'no rupee amounts other than the customer\'s own range');
  assert.deepEqual(buildSummary(A), s, 'deterministic');
});
test('summary: a minimal answer set still yields a sensible estimate without cameras, servers or complaints', () => {
  const s = buildSummary({ org_name: 'X', users_count: 5, locations: 1, floors: 1, budget_range: 'not_sure' });
  assert.equal(s.equipment.length, 3); assert.ok(!s.equipment.some(e => /camera|recorder/i.test(e.item))); assert.match(s.budget.note, /not chosen/); assert.ok(planText('SRTS-NA-2026-00001', s).length < 1800);
});

let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
test('API: create, list and read; numbering; validation; owner-only; staff and anonymous refused', async () => {
  const c = new Client(app.base), d = new Client(app.base), anon = new Client(app.base), staff = new Client(app.base);
  await c.loginCustomer('assess-a@x.in', 'A Co'); await d.loginCustomer('assess-b@x.in', 'B Co'); await staff.loginStaff('assess-s@sri.in', 'order_manager');
  const r = await c.req('POST', '/api/v1/me/assessments', A); assert.equal(r.status, 201); assert.match(r.body.number, /^SRTS-NA-\d{4}-\d{5}$/); assert.ok(r.body.summary.equipment.length >= 4); assert.match(r.body.plan_text, /Network assessment SRTS-NA-/);
  const r2 = await c.req('POST', '/api/v1/me/assessments', { ...A, org_name: 'Second' }); assert.notEqual(r2.body.number, r.body.number);
  const list = (await c.req('GET', '/api/v1/me/assessments')).body.items; assert.equal(list.length, 2); assert.equal(list[0].org_name, 'Second');
  const one = await c.req('GET', `/api/v1/me/assessments/${r.body.id}`); assert.equal(one.status, 200); assert.equal(one.body.summary.provided[0].value, 'Rao Textiles');
  assert.equal((await d.req('GET', `/api/v1/me/assessments/${r.body.id}`)).status, 404, 'another customer cannot read it'); assert.equal((await d.req('GET', '/api/v1/me/assessments')).body.items.length, 0);
  assert.equal((await c.req('GET', '/api/v1/me/assessments/not-an-id')).status, 404);
  for (const bad of [{ ...A, users_count: 0 }, { ...A, org_name: '' }, { ...A, budget_range: 'cheap' }, { ...A, floors: 'x' }, { ...A, extra: 1 }, { ...A, preferred_date: '2027-13-45' }, { ...A, outages: 'x'.repeat(1001) }]) assert.equal((await c.req('POST', '/api/v1/me/assessments', bad)).status, 400, JSON.stringify(bad).slice(0, 50));
  assert.equal((await staff.req('POST', '/api/v1/me/assessments', A)).status, 403); assert.equal((await staff.req('GET', '/api/v1/me/assessments')).status, 403); assert.equal((await anon.req('GET', '/api/v1/me/assessments')).status, 401);
});

test('the business mailbox is told once per assessment, with details and Reply-To = the customer', async () => {
  const c = new Client(app.base); await c.loginCustomer('assess-n@x.in', 'N Co');
  const r = await c.req('POST', '/api/v1/me/assessments', A); assert.equal(r.status, 201);
  const rows = (await pool.query(`SELECT * FROM outbox WHERE subject LIKE $1`, [`%${r.body.number}%`])).rows; assert.equal(rows.length, 1); const m = rows[0];
  assert.equal(m.to_email, config.supportEmail); assert.equal(m.reply_to, 'assess-n@x.in'); assert.equal(m.inbox, false); assert.ok(m.link.endsWith('/admin/'));
  for (const t of [`Reference: ${r.body.number}`, 'Customer: assess-n@x.in', 'Organisation: Rao Textiles', 'Users: 60', 'Wi-Fi problems: Dead spots on floor 2', 'Estimate 1: Wi-Fi access points: 3', 'not survey results']) assert.ok(m.body.includes(t), t);
});

test('edit rebuilds the summary and keeps the number; delete removes it; only the owner can do either; both are audited', async () => {
  const c = new Client(app.base), d = new Client(app.base), staff = new Client(app.base); await c.loginCustomer('assess-e@x.in', 'E Co'); await d.loginCustomer('assess-f@x.in', 'F Co'); await staff.loginStaff('assess-es@sri.in', 'order_manager');
  const r = await c.req('POST', '/api/v1/me/assessments', A), id = r.body.id, url = `/api/v1/me/assessments/${id}`;
  const before = (await pool.query(`SELECT count(*)::int n FROM outbox WHERE subject LIKE $1`, [`%${r.body.number}%`])).rows[0].n;
  const e = await c.req('PUT', url, { ...A, users_count: 200, cctv_cameras: 0, org_name: 'Rao Textiles Ltd' }); assert.equal(e.status, 200); assert.equal(e.body.number, r.body.number);
  assert.equal(e.body.summary.equipment.find(x => x.item === 'Wi-Fi access points').quantity, '7 to 10'); assert.ok(!e.body.summary.equipment.some(x => /camera/i.test(x.item)));
  const g = (await c.req('GET', url)).body; assert.equal(g.org_name, 'Rao Textiles Ltd'); assert.equal(g.users_count, 200); assert.equal(g.wifi_problems, 'Dead spots on floor 2', 'raw answers are returned for the edit form'); assert.equal(g.summary.provided.find(p => p.label === 'Users').value, '200');
  assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE subject LIKE $1`, [`%${r.body.number}%`])).rows[0].n, before, 'no second email to the business');
  assert.equal((await c.req('PUT', url, { ...A, users_count: 0 })).status, 400); assert.equal((await c.req('PUT', url, { ...A, extra: 1 })).status, 400);
  assert.equal((await d.req('PUT', url, A)).status, 404); assert.equal((await d.req('DELETE', url)).status, 404); assert.equal((await staff.req('PUT', url, A)).status, 403); assert.equal((await staff.req('DELETE', url)).status, 403); assert.equal((await c.req('PUT', '/api/v1/me/assessments/not-an-id', A)).status, 404);
  assert.equal((await c.req('GET', url)).status, 200, 'still there after the refused attempts');
  assert.equal((await c.req('DELETE', url)).status, 204); assert.equal((await c.req('GET', url)).status, 404); assert.equal((await c.req('DELETE', url)).status, 404);
  const acts = (await pool.query(`SELECT action FROM audit_log WHERE entity_id=$1 ORDER BY id`, [id])).rows.map(x => x.action); assert.deepEqual(acts.filter(a => a.startsWith('assessment.')), ['assessment.create', 'assessment.update', 'assessment.delete']);
});
