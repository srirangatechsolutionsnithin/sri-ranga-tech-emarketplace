// Report emails can carry the summary as a CSV attachment: on-demand (default on), per schedule (default on for new, off for existing), delivered by the mail sender, never with margin or supplier spend.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { createApp } = await import('../src/app.js'); const { sendPending } = await import('../scripts/send-mail.js');
let app, svc; before(async () => { app = await boot(); svc = createApp(); }); after(async () => { await app.close(); });
const P = '/api/v1', out = to => pool.query(`SELECT * FROM outbox WHERE to_email=$1 ORDER BY id DESC`, [to]).then(r => r.rows);

test('on-demand email: CSV attached by default, summary only; attach_csv=false sends none', async () => {
  const f = new Client(app.base); await f.loginStaff('ec-f@sri.in', 'finance_manager');
  assert.equal((await f.req('POST', `${P}/admin/reports/email`, { from: '2026-11-01', to: '2026-11-30', recipients: ['ec-a@sri.in'] })).status, 200);
  const [a] = await out('ec-a@sri.in'); assert.equal(a.attachment_name, 'Sri-Ranga-Tech-Emarket_Management-Report_2026-11-01_to_2026-11-30.csv'); assert.equal(a.attachment_text.charCodeAt(0), 0xfeff);
  for (const h of ['Sri Ranga eMarket report', 'Summary', 'Orders (not cancelled)']) assert.ok(a.attachment_text.includes(h), h);
  assert.ok(!/margin|Purchase total/i.test(a.attachment_text), 'no margin or supplier spend in the attachment');
  assert.equal((await f.req('POST', `${P}/admin/reports/email`, { from: '2026-11-01', to: '2026-11-30', recipients: ['ec-b@sri.in'], attach_csv: false })).status, 200);
  const [b] = await out('ec-b@sri.in'); assert.equal(b.attachment_name, null); assert.equal(b.attachment_text, null);
  assert.equal((await f.req('POST', `${P}/admin/reports/email`, { from: '2026-11-01', to: '2026-11-30', attach_csv: 'yes' })).status, 400);
});

test('schedules: new ones attach by default, existing ones stay off, it can be switched, and the due run honours it', async () => {
  const f = new Client(app.base); await f.loginStaff('ec-s@sri.in', 'finance_manager');
  const on = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'monthly', recipients: ['ec-on@sri.in'] })).body.id, off = (await f.req('POST', `${P}/admin/report-schedules`, { frequency: 'monthly', recipients: ['ec-off@sri.in'], attach_csv: false })).body.id;
  const list = (await f.req('GET', `${P}/admin/report-schedules`)).body.items; assert.equal(list.find(s => s.id === on).attach_csv, true); assert.equal(list.find(s => s.id === off).attach_csv, false);
  const old = (await pool.query(`INSERT INTO report_schedules(created_by,frequency,recipients,next_run_at) SELECT id,'monthly',ARRAY['ec-old@sri.in'],now() FROM users WHERE email='ec-s@sri.in' RETURNING attach_csv`)).rows[0]; assert.equal(old.attach_csv, false, 'a schedule made before this feature keeps sending no attachment');
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${off}`, { attach_csv: true })).status, 200); assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${on}`, { attach_csv: false })).status, 200);
  assert.equal((await f.req('PATCH', `${P}/admin/report-schedules/${on}`, { attach_csv: 'no' })).status, 400);
  const s = (await f.req('GET', `${P}/admin/report-schedules`)).body.items; assert.equal(s.find(x => x.id === on).attach_csv, false); assert.equal(s.find(x => x.id === off).attach_csv, true);
  await pool.query(`UPDATE report_schedules SET next_run_at='2026-12-01T02:30:00Z' WHERE id = ANY($1)`, [[on, off]]); await pool.query(`UPDATE report_schedules SET next_run_at=now()+interval '1 year' WHERE recipients=ARRAY['ec-old@sri.in']`);
  assert.equal(await svc.locals.runReportSchedules(new Date('2026-12-01T02:40:00Z')), 2);
  assert.equal((await out('ec-off@sri.in'))[0].attachment_name, 'Sri-Ranga-Tech-Emarket_Management-Report_2026-11-01_to_2026-11-30.csv'); assert.equal((await out('ec-on@sri.in'))[0].attachment_name, null);
  const sn = await f.req('POST', `${P}/admin/report-schedules/${off}/send`, {}); assert.equal(sn.status, 200); assert.ok((await out('ec-off@sri.in'))[0].attachment_text, 'send now attaches too');
});

test('mail sender: delivers the CSV as an attachment, keeps the template images, and mail without one is unchanged', async () => {
  const f = new Client(app.base); await f.loginStaff('ec-m@sri.in', 'finance_manager');
  await f.req('POST', `${P}/admin/reports/email`, { from: '2026-11-01', to: '2026-11-30', recipients: ['ec-send@sri.in'] });
  await pool.query(`INSERT INTO outbox(to_email,subject,body) VALUES('ec-plain@sri.in','Plain note','hello')`);
  const sent = []; const r = await sendPending({ sendMail: async o => { sent.push(o); } }, { limit: 500 }); assert.ok(r.sent >= 2);
  const rep = sent.find(o => o.to === 'ec-send@sri.in'), plain = sent.find(o => o.to === 'ec-plain@sri.in');
  const csvAtt = rep.attachments.find(a => /\.csv$/.test(a.filename)); assert.equal(csvAtt.filename, 'Sri-Ranga-Tech-Emarket_Management-Report_2026-11-01_to_2026-11-30.csv'); assert.match(csvAtt.contentType, /text\/csv/); assert.ok(Buffer.isBuffer(csvAtt.content)); assert.ok(csvAtt.content.toString('utf8').includes('Orders (not cancelled)'));
  assert.ok(rep.attachments.some(a => a.cid), 'the template logo still goes inline'); assert.ok(!plain.attachments.some(a => /\.csv$/.test(a.filename)), 'ordinary mail has no CSV');
});

test('admin panel: the attach option is offered and sent with the request', async () => {
  const { JSDOM } = await import('jsdom'); const f = new Client(app.base); await f.loginStaff('ec-ui@sri.in', 'finance_manager');
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''); const posts = [];
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => { if (o.method === 'POST') posts.push([String(u), o.body]); return fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: f.cookie } }); }; w.scrollTo = () => {}; w.confirm = () => true; w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; }; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    (await wait(() => d.querySelector('[data-tab=reports]'))).click(); await wait(() => d.querySelector('#rs-panel')); assert.ok(d.querySelector('#rs-csv').checked && d.querySelector('#rs-tocsv').checked, 'attach is on by default');
    d.querySelector('#rs-csv').checked = false; d.querySelector('[data-rs=add]').click(); await wait(() => posts.some(p => /report-schedules$/.test(p[0]))); assert.equal(JSON.parse(posts.find(p => /report-schedules$/.test(p[0]))[1]).attach_csv, false);
    await wait(() => d.querySelector('[data-rs=csv]')); assert.match(d.querySelector('[data-rs=csv]').textContent, /Attach CSV/);
  } finally { dom.window.close(); }
});
