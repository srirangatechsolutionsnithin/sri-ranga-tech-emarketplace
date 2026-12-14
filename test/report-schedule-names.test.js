// Automatic report emails can carry an optional STANDARD Sri Ranga Tech eMarket name chosen from a fixed list: stored, shown, used in the email subject and body, changeable and clearable; free text is refused.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { createApp } = await import('../src/app.js'); const { STANDARD_NAMES } = await import('../src/reportSchedule.js');
const [N1, N2, N3] = STANDARD_NAMES; let app, svc; before(async () => { app = await boot(); svc = createApp(); }); after(async () => { await app.close(); });
const P = '/api/v1', ob = to => pool.query(`SELECT subject, body FROM outbox WHERE to_email=$1 ORDER BY id DESC`, [to]).then(r => r.rows), re = s => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

test('the standard names all carry the brand, and the list is served to the admin panel', async () => {
  assert.ok(STANDARD_NAMES.length >= 3 && STANDARD_NAMES.every(n => n.startsWith('Sri Ranga Tech eMarket ') && n.length <= 60)); assert.equal(new Set(STANDARD_NAMES).size, STANDARD_NAMES.length);
  const f = new Client(app.base); await f.loginStaff('nm-l@sri.in', 'finance_manager'); assert.deepEqual((await f.req('GET', `${P}/admin/report-schedules`)).body.names, STANDARD_NAMES);
});

test('a named schedule: stored, listed, and the scheduled and send-now emails carry the name; unnamed ones are unchanged', async () => {
  const f = new Client(app.base); await f.loginStaff('nm-f@sri.in', 'finance_manager');
  const named = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'monthly', recipients: ['nm-a@sri.in'], name: N3 })).body.id, plain = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'monthly', recipients: ['nm-b@sri.in'] })).body.id;
  const items = (await f.req('GET', `${P}/admin/report-schedules`)).body.items; assert.equal(items.find(s => s.id === named).name, N3); assert.equal(items.find(s => s.id === plain).name, null);
  await pool.query(`UPDATE report_schedules SET next_run_at='2026-12-01T02:30:00Z' WHERE id = ANY($1)`, [[named, plain]]); assert.equal(await svc.locals.runReportSchedules(new Date('2026-12-01T02:40:00Z')), 2);
  const [a] = await ob('nm-a@sri.in'), [b] = await ob('nm-b@sri.in');
  assert.ok(a.subject.endsWith(`monthly report: 2026-11-01 to 2026-11-30 (${N3})`), a.subject); assert.ok(a.body.split('\n').includes(`Report name: ${N3}`));
  assert.match(b.subject, /monthly report: 2026-11-01 to 2026-11-30$/); assert.ok(!/Report name:/.test(b.body), 'an unnamed schedule sends exactly what it did before');
  assert.equal((await f.req('POST', `${P}/admin/report-schedules/${named}/send`, {})).status, 200); assert.ok((await ob('nm-a@sri.in'))[0].subject.endsWith(`(${N3})`));
});

test('change, clear and validation; free text is refused; only the owner (or a super admin) can change it', async () => {
  const f = new Client(app.base), g = new Client(app.base), sa = new Client(app.base); await f.loginStaff('nm-r@sri.in', 'finance_manager'); await g.loginStaff('nm-g@sri.in', 'finance_manager'); await sa.loginStaff('nm-s@sri.in', 'super_admin');
  const id = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'weekly', name: N1 })).body.id, get = c => c.req('GET', `${P}/admin/report-schedules`).then(r => r.body.items.find(s => s.id === id)?.name);
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: N2 })).status, 200); assert.equal(await get(f), N2);
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { frequency: 'monthly' })).status, 200); assert.equal(await get(f), N2, 'other edits keep the name');
  assert.equal((await g.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: N3 })).status, 404); assert.equal(await get(f), N2);
  assert.equal((await sa.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: N3 })).status, 200); assert.equal(await get(f), N3);
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: null })).status, 200); assert.equal(await get(f), null, 'null clears it');
  for (const bad of ['', 'My own name', N1.toLowerCase(), N1 + ' ', 'two\nlines', 5]) { assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${id}`, { name: bad })).status, 400, JSON.stringify(bad)); assert.equal((await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'weekly', name: bad })).status, 400); }
  assert.equal(await get(f), null, 'a refused name changes nothing');
});

test('admin panel: a standard name is chosen when adding and can be changed from the list', async () => {
  const { JSDOM } = await import('jsdom'); const f = new Client(app.base); await f.loginStaff('nm-ui@sri.in', 'finance_manager');
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''), posts = [];
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => { if (o.method === 'POST' || o.method === 'PATCH') posts.push([o.method, String(u), o.body]); return fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: f.cookie } }); }; w.scrollTo = () => {}; w.confirm = () => true; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    (await wait(() => d.querySelector('[data-tab=reports]'))).click(); await wait(() => d.querySelector('#rs-n'));
    assert.deepEqual([...d.querySelectorAll('#rs-n option')].map(o => o.value), ['', ...STANDARD_NAMES.map(n => n)], 'the add form offers exactly the standard names');
    d.querySelector('#rs-n').value = N2; d.querySelector('[data-rs=add]').click(); await wait(() => d.querySelector('select[data-rsname]'));
    assert.equal(JSON.parse(posts.find(p => p[0] === 'POST' && /report-schedules$/.test(p[1]))[2]).name, N2); assert.equal(d.querySelector('select[data-rsname]').value, N2);
    const sel = d.querySelector('select[data-rsname]'); sel.value = N3; sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await wait(() => posts.some(p => p[0] === 'PATCH')); assert.equal(JSON.parse(posts.find(p => p[0] === 'PATCH')[2]).name, N3);
    await wait(() => d.querySelector('select[data-rsname]')?.value === N3);
  } finally { dom.window.close(); }
});

test('names saved under the earlier wording are renamed by migration 047 and still match the list', async () => {
  const { readFileSync } = await import('node:fs'); const f = new Client(app.base); await f.loginStaff('nm-m@sri.in', 'finance_manager');
  const id = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'weekly', recipients: ['nm-m@sri.in'] })).body.id;
  await pool.query(`UPDATE report_schedules SET name='Sri Ranga eMarket Sales Report' WHERE id=$1`, [id]); await pool.query(readFileSync(new URL('../migrations/047_report_names_brand.sql', import.meta.url), 'utf8'));
  const name = (await f.req('GET', `${P}/admin/report-schedules`)).body.items.find(s => s.id === id).name; assert.equal(name, 'Sri Ranga Tech eMarket Sales Report'); assert.ok(STANDARD_NAMES.includes(name));
  await pool.query(readFileSync(new URL('../migrations/047_report_names_brand.sql', import.meta.url), 'utf8')); assert.equal((await f.req('GET', `${P}/admin/report-schedules`)).body.items.find(s => s.id === id).name, name, 'running it again changes nothing');
});
