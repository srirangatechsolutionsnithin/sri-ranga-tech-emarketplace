// Automatic report emails can have an optional short name: stored, shown, used in the email subject and body, renamable and clearable, one line only.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { createApp } = await import('../src/app.js');
let app, svc; before(async () => { app = await boot(); svc = createApp(); }); after(async () => { await app.close(); });
const P = '/api/v1', ob = to => pool.query(`SELECT subject, body FROM outbox WHERE to_email=$1 ORDER BY id DESC`, [to]).then(r => r.rows);

test('a named schedule: stored, listed, and the scheduled and send-now emails carry the name; unnamed ones are unchanged', async () => {
  const f = new Client(app.base); await f.loginStaff('nm-f@sri.in', 'finance_manager');
  const named = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'monthly', recipients: ['nm-a@sri.in'], name: '  Monthly accounts  ' })).body.id, plain = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'monthly', recipients: ['nm-b@sri.in'] })).body.id;
  const items = (await f.req('GET', `${P}/admin/report-schedules`)).body.items; assert.equal(items.find(s => s.id === named).name, 'Monthly accounts', 'trimmed'); assert.equal(items.find(s => s.id === plain).name, null);
  await pool.query(`UPDATE report_schedules SET next_run_at='2026-12-01T02:30:00Z' WHERE id = ANY($1)`, [[named, plain]]); assert.equal(await svc.locals.runReportSchedules(new Date('2026-12-01T02:40:00Z')), 2);
  const [a] = await ob('nm-a@sri.in'), [b] = await ob('nm-b@sri.in');
  assert.match(a.subject, /monthly report: 2026-11-01 to 2026-11-30 \(Monthly accounts\)$/); assert.match(a.body, /^Report name: Monthly accounts$/m);
  assert.match(b.subject, /monthly report: 2026-11-01 to 2026-11-30$/); assert.ok(!/Report name:/.test(b.body), 'an unnamed schedule sends exactly what it did before');
  assert.equal((await f.req('POST', `${P}/admin/report-schedules/${named}/send`, {})).status, 200); assert.match((await ob('nm-a@sri.in'))[0].subject, /\(Monthly accounts\)$/);
});

test('rename, clear and validation; only the owner (or a super admin) can rename', async () => {
  const f = new Client(app.base), g = new Client(app.base), sa = new Client(app.base); await f.loginStaff('nm-r@sri.in', 'finance_manager'); await g.loginStaff('nm-g@sri.in', 'finance_manager'); await sa.loginStaff('nm-s@sri.in', 'super_admin');
  const id = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'weekly', name: 'Weekly sales' })).body.id, get = c => c.req('GET', `${P}/admin/report-schedules`).then(r => r.body.items.find(s => s.id === id)?.name);
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: 'Weekly sales and RFQs' })).status, 200); assert.equal(await get(f), 'Weekly sales and RFQs');
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { frequency: 'monthly' })).status, 200); assert.equal(await get(f), 'Weekly sales and RFQs', 'other edits keep the name');
  assert.equal((await g.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: 'Hijack' })).status, 404); assert.equal(await get(f), 'Weekly sales and RFQs');
  assert.equal((await sa.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: 'Set by admin' })).status, 200); assert.equal(await get(f), 'Set by admin');
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: null })).status, 200); assert.equal(await get(f), null, 'null clears it');
  for (const bad of ['', '   ', 'x'.repeat(61), 'two\nlines', 'tab\there', 5]) { assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: bad })).status, 400, JSON.stringify(bad)); assert.equal((await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'weekly', name: bad })).status, 400); }
  assert.equal((await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'weekly', name: 'x'.repeat(60) })).status, 201);
});

test('admin panel: the name is entered, shown, and renamed', async () => {
  const { JSDOM } = await import('jsdom'); const f = new Client(app.base); await f.loginStaff('nm-ui@sri.in', 'finance_manager'); let answer = 'Quarterly board pack';
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''), posts = [];
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => { if (o.method === 'POST' || o.method === 'PATCH') posts.push([o.method, String(u), o.body]); return fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: f.cookie } }); }; w.scrollTo = () => {}; w.confirm = () => true; w.prompt = () => answer; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    (await wait(() => d.querySelector('[data-tab=reports]'))).click(); await wait(() => d.querySelector('#rs-n'));
    d.querySelector('#rs-n').value = 'Board pack'; d.querySelector('[data-rs=add]').click(); await wait(() => /Board pack/.test(d.querySelector('#rs-panel')?.textContent || ''));
    assert.equal(JSON.parse(posts.find(p => p[0] === 'POST' && /report-schedules$/.test(p[1]))[2]).name, 'Board pack');
    d.querySelector('[data-rs=name]').click(); await wait(() => /Quarterly board pack/.test(d.querySelector('#rs-panel').textContent)); assert.equal(JSON.parse(posts.find(p => p[0] === 'PATCH')[2]).name, 'Quarterly board pack');
  } finally { dom.window.close(); }
});
