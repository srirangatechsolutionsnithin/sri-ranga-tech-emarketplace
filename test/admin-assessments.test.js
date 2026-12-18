// Staff can read customers' network assessments (customer:read), read-only; customers and anonymous cannot; the tab renders them.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = { org_name: 'Aas Traders', users_count: 30, locations: 1, floors: 1, wifi_problems: 'Slow upstairs', budget_range: '1l_5l' };

test('API: staff with customer:read list assessments with the customer email; others refused; read-only', async () => {
  const st = new Client(app.base), eng = new Client(app.base), fin = new Client(app.base), c = new Client(app.base), anon = new Client(app.base);
  await st.loginStaff('aas-s@sri.in', 'sales_manager'); await eng.loginStaff('aas-e@sri.in', 'support_engineer'); await fin.loginStaff('aas-f@sri.in', 'finance_manager'); await c.loginCustomer('aas-c@x.in', 'Aas Co');
  const r = await c.req('POST', '/api/v1/me/assessments', A); assert.equal(r.status, 201);
  const l = await st.req('GET', '/api/v1/admin/assessments'); assert.equal(l.status, 200); const row = l.body.items.find(i => i.number === r.body.number);
  assert.ok(row); assert.equal(row.customer_email, 'aas-c@x.in'); assert.equal(row.org_name, 'Aas Traders'); assert.ok(row.summary.equipment.length >= 3);
  assert.equal((await eng.req('GET', '/api/v1/admin/assessments')).status, 200);
  assert.equal((await fin.req('GET', '/api/v1/admin/assessments')).status, 403, 'finance role has no customer:read'); assert.equal((await c.req('GET', '/api/v1/admin/assessments')).status, 403); assert.equal((await anon.req('GET', '/api/v1/admin/assessments')).status, 401);
  for (const m of ['POST', 'PUT', 'DELETE']) assert.ok([404, 405, 403, 401].includes((await st.req(m, '/api/v1/admin/assessments', {})).status), m + ' is not offered');
});
test('Assessments tab lists the assessment and its parts', async () => {
  const st = new Client(app.base), c = new Client(app.base); await st.loginStaff('aasu-s@sri.in', 'sales_manager'); await c.loginCustomer('aasu-c@x.in', 'Aasu Co');
  const r = await c.req('POST', '/api/v1/me/assessments', { ...A, org_name: 'Aasu Traders' });
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: st.cookie } }); w.scrollTo = () => {}; w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => !d.querySelector('#app').hidden); await wait(() => d.querySelector('[data-tab=assessments]')); d.querySelector('[data-tab=assessments]').click();
    await wait(() => new RegExp(r.body.number).test(d.querySelector('#view').textContent)); assert.ok(/aasu-c@x.in/.test(d.querySelector('#view').textContent) && /Aasu Traders/.test(d.querySelector('#view').textContent), 'the table shows customer and organisation');
    [...d.querySelectorAll('tr')].find(x => x.textContent.includes(r.body.number)).querySelector('[data-asv]').click(); await wait(() => d.querySelector('#dlg[open] .as-view')); assert.ok(d.querySelectorAll('#dlg .dl-sec').length >= 5, 'the details open in a popup as stacked cards'); assert.ok(d.querySelector('#dlg .as-told'), 'the answers are laid out as tiles'); const t = d.querySelector('#dlg').textContent;
    for (const x of ['aasu-c@x.in', 'Aasu Traders', "Customer's answers", 'Slow upstairs', 'Equipment (planning estimate)', 'To confirm at a site survey', 'not survey results']) assert.ok(t.includes(x), x);
  } finally { dom.window.close(); }
});
