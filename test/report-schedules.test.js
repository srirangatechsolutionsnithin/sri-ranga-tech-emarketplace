// Scheduled and manual report emails: calendar periods (India time), who may manage them, what the email contains, once-per-period sending, and the Reports panel.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom'); const { pool } = await import('../src/db.js');
const { periodFor, nextRun } = await import('../src/reportSchedule.js'); const { createApp } = await import('../src/app.js');
let app, svc; before(async () => { app = await boot(); svc = createApp(); }); after(async () => { await app.close(); });
const D = s => new Date(s);

test('periods are the previous complete calendar period in India time', () => {
  const now = D('2026-12-11T06:00:00Z'); // Friday 11 Dec 2026
  assert.deepEqual(periodFor('weekly', now), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(periodFor('monthly', now), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(periodFor('quarterly', now), { from: '2026-07-01', to: '2026-09-30' });
  assert.deepEqual(periodFor('half_yearly', now), { from: '2026-01-01', to: '2026-06-30' });
  assert.deepEqual(periodFor('yearly', now), { from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(periodFor('quarterly', D('2027-01-01T03:00:00Z')), { from: '2026-10-01', to: '2026-12-31' });
  assert.deepEqual(periodFor('half_yearly', D('2027-02-01T03:00:00Z')), { from: '2026-07-01', to: '2026-12-31' });
  assert.deepEqual(periodFor('monthly', D('2026-12-31T19:00:00Z')), { from: '2026-12-01', to: '2026-12-31' }, '00:30 on 1 Jan in India is already January');
  assert.throws(() => periodFor('daily', now));
});
test('the next run is the next 8:00 am India boundary, strictly after now', () => {
  const now = D('2026-12-11T06:00:00Z');
  assert.equal(nextRun('weekly', now).toISOString(), '2026-12-14T02:30:00.000Z'); assert.equal(nextRun('monthly', now).toISOString(), '2027-01-01T02:30:00.000Z');
  assert.equal(nextRun('quarterly', now).toISOString(), '2027-01-01T02:30:00.000Z'); assert.equal(nextRun('half_yearly', D('2026-05-01T00:00:00Z')).toISOString(), '2026-07-01T02:30:00.000Z');
  assert.equal(nextRun('yearly', now).toISOString(), '2027-01-01T02:30:00.000Z');
  assert.equal(nextRun('weekly', D('2026-12-14T01:00:00Z')).toISOString(), '2026-12-14T02:30:00.000Z', 'Monday before 8:00 runs that same morning');
  assert.equal(nextRun('monthly', D('2027-01-01T02:30:00Z')).toISOString(), '2027-02-01T02:30:00.000Z', 'exactly on the boundary moves to the next one');
});

test('access: report roles manage their own schedules; others, customers and anonymous are refused; a super admin sees all', async () => {
  const a = new Client(app.base), b = new Client(app.base), eng = new Client(app.base), c = new Client(app.base), anon = new Client(app.base), su = new Client(app.base);
  await a.loginStaff('rs-a@sri.in', 'finance_manager'); await b.loginStaff('rs-b@sri.in', 'order_manager'); await eng.loginStaff('rs-e@sri.in', 'support_engineer'); await c.loginCustomer('rs-c@x.in', 'Rs Co'); await su.loginStaff('rs-su@sri.in', 'super_admin');
  for (const x of [eng, c, anon]) { assert.ok([401, 403].includes((await x.req('GET', '/api/v1/admin/report-schedules')).status)); assert.ok([401, 403].includes((await x.req('POST', '/api/v1/admin/report-schedules', { frequency: 'weekly' })).status)); assert.ok([401, 403].includes((await x.req('POST', '/api/v1/admin/reports/email', { from: '2026-01-01', to: '2026-01-31' })).status)); }
  const r = await a.req('POST', '/api/v1/admin/report-schedules', { frequency: 'monthly' }); assert.equal(r.status, 201);
  const l = await a.req('GET', '/api/v1/admin/report-schedules'); assert.equal(l.body.items.length, 1); assert.deepEqual(l.body.items[0].recipients, ['rs-a@sri.in']); assert.equal(l.body.items[0].label, 'Monthly'); assert.equal(l.body.frequencies.length, 5);
  assert.equal((await b.req('GET', '/api/v1/admin/report-schedules')).body.items.length, 0, 'not shared with other staff');
  for (const [m, p, body] of [['PATCH', '', { active: false }], ['DELETE', '', undefined], ['POST', '/send', {}]]) assert.equal((await b.req(m, `/api/v1/admin/report-schedules/${r.body.id}${p}`, body)).status, 404, 'other staff cannot ' + m);
  assert.ok((await su.req('GET', '/api/v1/admin/report-schedules')).body.items.some(i => i.id === r.body.id), 'super admin sees all');
  assert.equal((await su.req('PATCH', `/api/v1/admin/report-schedules/${r.body.id}`, { active: false })).status, 200);
});

test('validation: frequency, recipients, empty change, bad ids, limit of 10', async () => {
  const a = new Client(app.base); await a.loginStaff('rs-v@sri.in', 'finance_manager');
  for (const body of [{ frequency: 'daily' }, { frequency: 'weekly', recipients: ['nope'] }, { frequency: 'weekly', recipients: [] }, { frequency: 'weekly', recipients: ['a@x.in', 'a@x.in'] }, { frequency: 'weekly', recipients: ['1@x.in', '2@x.in', '3@x.in', '4@x.in', '5@x.in', '6@x.in'] }, { frequency: 'weekly', extra: 1 }])
    assert.equal((await a.req('POST', '/api/v1/admin/report-schedules', body)).status, 400, JSON.stringify(body));
  const ok = await a.req('POST', '/api/v1/admin/report-schedules', { frequency: 'weekly', recipients: ['Boss@Sri.in'] }); assert.equal(ok.status, 201);
  assert.deepEqual((await a.req('GET', '/api/v1/admin/report-schedules')).body.items[0].recipients, ['boss@sri.in'], 'lower-cased');
  assert.equal((await a.req('PATCH', `/api/v1/admin/report-schedules/${ok.body.id}`, {})).status, 400);
  assert.equal((await a.req('PATCH', '/api/v1/admin/report-schedules/not-an-id', { active: false })).status, 404);
  for (let i = 1; i < 10; i++) assert.equal((await a.req('POST', '/api/v1/admin/report-schedules', { frequency: 'yearly' })).status, 201);
  assert.equal((await a.req('POST', '/api/v1/admin/report-schedules', { frequency: 'yearly' })).status, 409);
});

test('changing the frequency or resuming recomputes the next run; delete removes it', async () => {
  const a = new Client(app.base); await a.loginStaff('rs-p@sri.in', 'order_manager');
  const id = (await a.req('POST', '/api/v1/admin/report-schedules', { frequency: 'weekly' })).body.id; const nxt = async () => (await pool.query('SELECT next_run_at,active,frequency FROM report_schedules WHERE id=$1', [id])).rows[0];
  // Near New Year the next yearly boundary may precede the next weekly boundary.
  // Check the actual next yearly occurrence, allowing a boundary crossing during the request.
  const before = nextRun('yearly'); await a.req('PATCH', `/api/v1/admin/report-schedules/${id}`, { frequency: 'yearly' }); const y = await nxt(); assert.equal(y.frequency, 'yearly');
  const after = nextRun('yearly'); assert.ok([+before, +after].includes(+y.next_run_at));
  await a.req('PATCH', `/api/v1/admin/report-schedules/${id}`, { active: false }); assert.equal((await nxt()).active, false);
  await pool.query(`UPDATE report_schedules SET next_run_at = now() - interval '3 days' WHERE id=$1`, [id]); await a.req('PATCH', `/api/v1/admin/report-schedules/${id}`, { active: true });
  assert.ok((await nxt()).next_run_at > new Date(), 'resuming never fires for the time it was paused');
  assert.equal((await a.req('DELETE', `/api/v1/admin/report-schedules/${id}`)).status, 200); assert.equal((await nxt()), undefined);
});

test('manual: one-off email queues one message per recipient with the summary, and never margin or supplier spend', async () => {
  const f = new Client(app.base); await f.loginStaff('rs-m@sri.in', 'finance_manager');
  const r = await f.req('POST', '/api/v1/admin/reports/email', { from: '2026-01-01', to: '2026-12-31', recipients: ['acct1@sri.in', 'acct2@sri.in'] }); assert.equal(r.status, 200); assert.equal(r.body.queued, 2);
  const rows = (await pool.query(`SELECT to_email,subject,body,link,inbox FROM outbox WHERE subject LIKE '%on-demand report: 2026-01-01 to 2026-12-31' ORDER BY to_email`)).rows;
  assert.deepEqual(rows.map(x => x.to_email), ['acct1@sri.in', 'acct2@sri.in']); assert.match(rows[0].body, /Orders \(not cancelled\): \d+/); assert.match(rows[0].body, /Period: 2026-01-01 to 2026-12-31/); assert.match(rows[0].body, /RFQs received: \d+/);
  assert.doesNotMatch(rows[0].body, /margin|purchase|cost|supplier/i); assert.match(rows[0].link, /\/admin\//); assert.notEqual(rows[0].inbox, true);
  const own = await f.req('POST', '/api/v1/admin/reports/email', { from: '2026-02-01', to: '2026-02-28' }); assert.equal(own.body.queued, 1);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE to_email='rs-m@sri.in' AND subject LIKE '%2026-02-01 to 2026-02-28'`)).rows[0].n, 1, 'defaults to the person asking');
  const again = await f.req('POST', '/api/v1/admin/reports/email', { from: '2026-02-01', to: '2026-02-28' }); assert.equal(again.body.queued, 1, 'a manual send always goes out');
  assert.equal((await f.req('POST', '/api/v1/admin/reports/email', { from: '2026-03-01', to: '2026-02-01' })).status, 400); assert.equal((await f.req('POST', '/api/v1/admin/reports/email', { from: '2020-01-01', to: '2026-01-01' })).status, 400);
  assert.equal((await f.req('POST', '/api/v1/admin/reports/email', { from: '2026-01-01' })).status, 400);
  assert.ok((await pool.query(`SELECT 1 FROM audit_log WHERE action='report.email' AND actor=(SELECT id FROM users WHERE email='rs-m@sri.in')`)).rowCount >= 1);
});

test('manual: send now delivers a schedule to its own recipients for its last complete period (or a chosen range)', async () => {
  const f = new Client(app.base); await f.loginStaff('rs-n@sri.in', 'finance_manager');
  const id = (await f.req('POST', '/api/v1/admin/report-schedules', { frequency: 'quarterly', recipients: ['q1@sri.in', 'q2@sri.in'] })).body.id;
  const r = await f.req('POST', `/api/v1/admin/report-schedules/${id}/send`, {}); assert.equal(r.status, 200); assert.equal(r.body.queued, 2); assert.equal(r.body.from.length, 10);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE to_email IN ('q1@sri.in','q2@sri.in') AND subject LIKE 'Sri Ranga eMarket quarterly report: ${r.body.from} to ${r.body.to}'`)).rows[0].n, 2);
  const c = await f.req('POST', `/api/v1/admin/report-schedules/${id}/send`, { from: '2026-04-01', to: '2026-04-30' }); assert.equal(c.body.from, '2026-04-01');
  assert.equal((await f.req('POST', `/api/v1/admin/report-schedules/${id}/send`, { from: '2026-04-01' })).status, 200, 'a half range falls back to the default period'); // only from+to together count
  assert.equal((await pool.query(`SELECT last_run_at FROM report_schedules WHERE id=$1`, [id])).rows[0].last_run_at, null, 'a manual send does not touch the automatic timetable');
});

test('automatic: a due schedule sends once for the previous period, advances, and a second run does nothing', async () => {
  const f = new Client(app.base); await f.loginStaff('rs-r@sri.in', 'finance_manager');
  const id = (await f.req('POST', '/api/v1/admin/report-schedules', { frequency: 'monthly', recipients: ['auto1@sri.in', 'auto2@sri.in'] })).body.id;
  await pool.query(`UPDATE report_schedules SET next_run_at='2026-12-01T02:30:00Z' WHERE id=$1`, [id]);
  const now = D('2026-12-01T02:40:00Z'); assert.equal(await svc.locals.runReportSchedules(now), 1);
  const rows = (await pool.query(`SELECT to_email,subject,dedupe_key FROM outbox WHERE dedupe_key LIKE $1 ORDER BY to_email`, [`rpt:${id}:%`])).rows;
  assert.equal(rows.length, 2); assert.match(rows[0].subject, /monthly report: 2026-11-01 to 2026-11-30/); assert.equal(rows[0].dedupe_key, `rpt:${id}:2026-11-01:auto1@sri.in`);
  const s = (await pool.query('SELECT * FROM report_schedules WHERE id=$1', [id])).rows[0]; assert.equal(s.last_status, 'sent'); assert.equal(s.last_period, '2026-11-01 to 2026-11-30'); assert.equal(s.next_run_at.toISOString(), '2027-01-01T02:30:00.000Z');
  assert.equal(await svc.locals.runReportSchedules(now), 0, 'nothing is due any more');
  await pool.query(`UPDATE report_schedules SET next_run_at='2026-12-01T02:30:00Z' WHERE id=$1`, [id]); await svc.locals.runReportSchedules(now);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE dedupe_key LIKE $1`, [`rpt:${id}:%`])).rows[0].n, 2, 'the same period is never emailed twice');
});

test('automatic: paused schedules do not run; after downtime only the latest period is sent; a creator who lost access stops the schedule', async () => {
  const f = new Client(app.base); await f.loginStaff('rs-d@sri.in', 'finance_manager');
  const mk = async () => (await f.req('POST', '/api/v1/admin/report-schedules', { frequency: 'weekly', recipients: ['dt@sri.in'] })).body.id;
  const paused = await mk(), late = await mk(), gone = await mk(); await f.req('PATCH', `/api/v1/admin/report-schedules/${paused}`, { active: false });
  await pool.query(`UPDATE report_schedules SET next_run_at='2026-11-02T02:30:00Z' WHERE id=ANY($1)`, [[paused, late, gone]]);
  await pool.query(`UPDATE report_schedules SET active=false WHERE id=$1`, [gone]); // 'gone' is switched back on below, once its creator is deactivated
  const now = D('2026-12-11T06:00:00Z'); await svc.locals.runReportSchedules(now);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE dedupe_key LIKE $1`, [`rpt:${paused}:%`])).rows[0].n, 0, 'paused');
  const lr = (await pool.query(`SELECT to_email,subject FROM outbox WHERE dedupe_key LIKE $1`, [`rpt:${late}:%`])).rows; assert.equal(lr.length, 1, 'one email, not one per missed week'); assert.match(lr[0].subject, /2026-11-30 to 2026-12-06/);
  assert.ok((await pool.query('SELECT next_run_at FROM report_schedules WHERE id=$1', [late])).rows[0].next_run_at > now);
  await pool.query(`UPDATE users SET is_active=false WHERE email='rs-d@sri.in'`); await pool.query(`UPDATE report_schedules SET active=true, next_run_at='2026-12-01T02:30:00Z' WHERE id=$1`, [gone]);
  await svc.locals.runReportSchedules(now); const g = (await pool.query('SELECT active,last_status FROM report_schedules WHERE id=$1', [gone])).rows[0];
  assert.equal(g.active, false); assert.match(g.last_status, /no longer/); assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE dedupe_key LIKE $1`, [`rpt:${gone}:%`])).rows[0].n, 0);
});

test('Reports tab: shows the panel, adds a schedule, emails now, pauses and deletes', async () => {
  const f = new Client(app.base); await f.loginStaff('rs-ui@sri.in', 'finance_manager');
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: f.cookie } }); w.scrollTo = () => {}; w.confirm = () => true; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => !d.querySelector('#app').hidden); await wait(() => d.querySelector('[data-tab=reports]')); d.querySelector('[data-tab=reports]').click();
    await wait(() => d.querySelector('#rs-panel')); const t = () => d.querySelector('#rs-panel').textContent;
    for (const x of ['Email this report', 'Automatic report emails', 'No automatic emails set up yet', 'Every six months']) assert.ok(t().includes(x) || d.querySelector('#rs-f').innerHTML.includes(x), x);
    assert.deepEqual([...d.querySelectorAll('#rs-f option')].map(o => o.value), ['weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly']);
    d.querySelector('#rs-f').value = 'half_yearly'; d.querySelector('#rs-r').value = 'ui1@sri.in, ui2@sri.in'; d.querySelector('[data-rs=add]').click();
    await wait(() => /Every six months/.test(d.querySelector('#rs-panel table').textContent) && /ui1@sri.in, ui2@sri.in/.test(t()));
    d.querySelector('[data-rs=send]').click();
    for (let i = 0; i < 80 && !(await pool.query(`SELECT 1 FROM outbox WHERE to_email='ui2@sri.in' AND subject LIKE '%every six months report%'`)).rowCount; i++) await new Promise(r => setTimeout(r, 50));
    assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE to_email='ui2@sri.in' AND subject LIKE '%every six months report%'`)).rows[0].n, 1, 'Send now queued the email');
    d.querySelector('#rs-to').value = 'ui3@sri.in'; d.querySelector('[data-rs=email]').click();
    for (let i = 0; i < 80 && !(await pool.query(`SELECT 1 FROM outbox WHERE to_email='ui3@sri.in'`)).rowCount; i++) await new Promise(r => setTimeout(r, 50));
    assert.equal((await pool.query(`SELECT count(*)::int n FROM outbox WHERE to_email='ui3@sri.in'`)).rows[0].n, 1, 'Email now queued the email');
    d.querySelector('[data-rs=pause]').click(); await wait(() => d.querySelector('[data-rs=resume]') && /paused/.test(t()));
    d.querySelector('[data-rs=del]').click(); await wait(() => /No automatic emails set up yet/.test(t()));
  } finally { dom.window.close(); }
});
