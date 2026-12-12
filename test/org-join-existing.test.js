// An existing customer account joins an organisation through an invitation and chooses whether its earlier records come along.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { JSDOM } = await import('jsdom'); const { rfqStatus } = await import('../src/notify.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), P = '/api/v1';
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
const rfq = async (c, note) => { const r = await c.req('POST', `${P}/rfqs`, { items: [{ sku: await sku(), qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29', notes: note }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id; };
const ids = async c => (await c.req('GET', `${P}/rfqs`)).body.items.map(x => x.id);
const invite = async (admin, email, role = 'purchaser') => { assert.equal((await admin.req('POST', `${P}/orgs/invites`, { email, role })).status, 201); return (await pool.query(`SELECT link FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1`, [email])).rows[0].link.split('#join=')[1]; };
const org = async tag => { const admin = A(); await admin.loginCustomer(`${tag}-admin@x.in`, `${tag} Co`); assert.equal((await admin.req('POST', `${P}/orgs`, {})).status, 201); return admin; };
const mailsFor = async (email, like) => (await pool.query(`SELECT 1 FROM outbox WHERE to_email=$1 AND dedupe_key LIKE $2`, [email, like])).rowCount;

test('the invitation says the address already has an account, and the old new-account path still refuses it', async () => {
  const admin = await org('jx1'), x = A(); await x.loginCustomer('jx1-x@x.in', 'X Traders'); const token = await invite(admin, 'jx1-x@x.in');
  const peek = await A().req('POST', `${P}/auth/org-invite`, { token }); assert.equal(peek.body.account_exists, true);
  assert.equal((await A().req('POST', `${P}/auth/org-invite/accept`, { token, password: 'Correct-Horse-Battery-9' })).status, 409);
  const fresh = await invite(admin, 'jx1-new@x.in'); assert.equal((await A().req('POST', `${P}/auth/org-invite`, { token: fresh })).body.account_exists, false);
});

test('access: only the invited signed-in customer can preview or accept; staff and anonymous cannot', async () => {
  const admin = await org('jx2'), x = A(), y = A(), st = A(); await x.loginCustomer('jx2-x@x.in', 'X Co'); await y.loginCustomer('jx2-y@x.in', 'Y Co'); await st.loginStaff('jx2-s@sri.in', 'support_engineer'); const token = await invite(admin, 'jx2-x@x.in');
  for (const [m, p, extra] of [['POST', '/me/org-invite/preview', {}], ['POST', '/me/org-invite/accept', { bring_history: true }]]) {
    assert.equal((await A().req(m, P + p, { token, ...extra })).status, 401); assert.equal((await st.req(m, P + p, { token, ...extra })).status, 403);
    assert.equal((await y.req(m, P + p, { token, ...extra })).status, 403, 'someone else holding the link');
    assert.equal((await x.req(m, P + p, { token: 'short', ...extra })).status, 400); }
  assert.equal((await x.req('POST', `${P}/me/org-invite/accept`, { token })).status, 400, 'the choice must be made explicitly');
  assert.equal((await x.req('POST', `${P}/me/org-invite/accept`, { token, bring_history: 'yes' })).status, 400);
  const pv = await x.req('POST', `${P}/me/org-invite/preview`, { token }); assert.equal(pv.status, 200); assert.equal(pv.body.role, 'purchaser'); assert.equal(pv.body.already_in_organisation, false); assert.equal(pv.body.existing.requests, 0);
});

test('keep private: earlier records stay hidden from colleagues; later ones are shared; the owner still sees everything', async () => {
  const admin = await org('jx3'), x = A(); await x.loginCustomer('jx3-x@x.in', 'X Co'); const old = await rfq(x, 'before joining');
  const token = await invite(admin, 'jx3-x@x.in'); assert.equal((await x.req('POST', `${P}/me/org-invite/preview`, { token })).body.existing.requests, 1);
  const r = await x.req('POST', `${P}/me/org-invite/accept`, { token, bring_history: false }); assert.equal(r.status, 200); assert.equal(r.body.joined, true);
  assert.equal((await x.req('POST', `${P}/me/org-invite/accept`, { token, bring_history: false })).status, 400, 'a link works once');
  const now = await rfq(x, 'after joining');
  assert.deepEqual((await ids(x)).sort(), [old, now].sort(), 'the owner sees both');
  assert.deepEqual(await ids(admin), [now], 'the organisation sees only what was created after joining');
  assert.equal((await admin.req('GET', `${P}/rfqs/${old}`)).status, 404); assert.equal((await admin.req('GET', `${P}/rfqs/${now}`)).status, 200); assert.equal((await x.req('GET', `${P}/rfqs/${old}`)).status, 200);
  const m = (await x.req('GET', `${P}/orgs/me`)).body; assert.equal(m.organisation.name.length > 0, true); assert.equal(m.role, 'purchaser');
  const a = (await pool.query(`SELECT detail FROM audit_log WHERE action='org.join' AND actor=(SELECT id FROM users WHERE email='jx3-x@x.in')`)).rows[0].detail; assert.equal(a.existing_account, true); assert.equal(a.bring_history, false);
});

test('private history also holds for notifications and after the member is removed', async () => {
  const admin = await org('jx4'), x = A(); await x.loginCustomer('jx4-x@x.in', 'X Co'); const old = await rfq(x, 'old'); const token = await invite(admin, 'jx4-x@x.in');
  await x.req('POST', `${P}/me/org-invite/accept`, { token, bring_history: false }); const now = await rfq(x, 'new');
  await rfqStatus(pool, old, 'under_review', 'jx4-old'); await rfqStatus(pool, now, 'under_review', 'jx4-new');
  assert.equal(await mailsFor('jx4-x@x.in', 'rfq-status:jx4-%'), 2, 'the owner hears about both');
  assert.equal(await mailsFor('jx4-admin@x.in', 'rfq-status:jx4-old:u:%'), 0, 'colleagues are not told about the private one');
  assert.equal(await mailsFor('jx4-admin@x.in', 'rfq-status:jx4-new:u:%'), 1, 'but are told about the shared one');
  const mem = (await admin.req('GET', `${P}/orgs/me`)).body.members.find(m => m.email === 'jx4-x@x.in'); assert.equal((await admin.req('DELETE', `${P}/orgs/members/${mem.id}`)).status, 200);
  assert.equal((await admin.req('GET', `${P}/rfqs/${old}`)).status, 404, 'removing the member does not reveal the private records'); assert.equal((await admin.req('GET', `${P}/rfqs/${now}`)).status, 200, 'the organisation keeps what was shared');
});

test('bring them with me: the organisation sees earlier records according to role', async () => {
  const admin = await org('jx5'), x = A(); await x.loginCustomer('jx5-x@x.in', 'X Co'); const old = await rfq(x, 'old'); const token = await invite(admin, 'jx5-x@x.in');
  assert.equal((await x.req('POST', `${P}/me/org-invite/accept`, { token, bring_history: true })).status, 200);
  assert.ok((await ids(admin)).includes(old)); assert.equal((await admin.req('GET', `${P}/rfqs/${old}`)).status, 200);
  const tech = A(); await tech.loginCustomer('jx5-t@x.in', 'T Co'); const tt = await invite(admin, 'jx5-t@x.in', 'technical'); await tech.req('POST', `${P}/me/org-invite/accept`, { token: tt, bring_history: true });
  assert.deepEqual(await ids(tech), [], 'a technical contact still cannot read requests: roles apply as before');
});

test('cannot join a second organisation; invitations that were revoked or replaced fail', async () => {
  const a1 = await org('jx6a'), a2 = await org('jx6b'), x = A(); await x.loginCustomer('jx6-x@x.in', 'X Co');
  const t1 = await invite(a1, 'jx6-x@x.in'), t2 = await invite(a2, 'jx6-x@x.in'); assert.equal((await x.req('POST', `${P}/me/org-invite/accept`, { token: t1, bring_history: true })).status, 200);
  assert.equal((await x.req('POST', `${P}/me/org-invite/accept`, { token: t2, bring_history: true })).status, 409);
  assert.equal((await x.req('POST', `${P}/me/org-invite/preview`, { token: t2 })).body.already_in_organisation, true);
  const t3 = await invite(a1, 'jx6-z@x.in'); const t4 = await invite(a1, 'jx6-z@x.in'); const z = A(); await z.loginCustomer('jx6-z@x.in', 'Z Co');
  assert.equal((await z.req('POST', `${P}/me/org-invite/accept`, { token: t3, bring_history: true })).status, 400, 're-inviting replaces the earlier link'); assert.equal((await z.req('POST', `${P}/me/org-invite/accept`, { token: t4, bring_history: true })).status, 200);
});

test('portal: following the link while signed in shows the choice, defaults to private, and joins', async () => {
  const admin = await org('jx7'), x = A(); await x.loginCustomer('jx7-x@x.in', 'X Co'); const old = await rfq(x, 'old'); const token = await invite(admin, 'jx7-x@x.in');
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const { VirtualConsole } = await import('jsdom'); const vc = new VirtualConsole(); const errs = [], calls = []; vc.on('jsdomError', e => errs.push(String(e.message || e))); vc.on('error', e => errs.push(String(e)));
  const dom = new JSDOM(html, { virtualConsole: vc, url: app.base + '/account/#join=' + token, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = async (u, o = {}) => { const r = await fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: x.cookie } }); calls.push(`${o.method || 'GET'} ${u} ${r.status}`); return r; }; w.scrollTo = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; }; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => d.querySelector('#jn-go')).catch(e => { throw new Error('no dialog; page said: ' + errs.join(' | ') + ' | hash=' + dom.window.location.hash + ' | auth hidden=' + d.querySelector('#auth').hidden + ' | calls=' + calls.join(', ') + ' | msg=' + (d.querySelector('#amsg')?.textContent || '')); }); const t = d.querySelector('#dlg').textContent; assert.match(t, /Join jx7 Co|Join X Co|Join/); assert.match(t, /1 request/); assert.match(t, /Keep them private/); assert.match(t, /Bring them with me/);
    assert.equal(d.querySelector('input[name=jn-bh]:checked').value, 'no', 'private is the default');
    d.querySelector('#jn-go').click(); await wait(async () => 0, 0).catch(() => {});
    for (let i = 0; i < 120 && !(await pool.query(`SELECT 1 FROM org_members WHERE user_id=(SELECT id FROM users WHERE email='jx7-x@x.in') AND removed_at IS NULL`)).rowCount; i++) await new Promise(r => setTimeout(r, 50));
    const mrow = (await pool.query(`SELECT history_before FROM org_members WHERE user_id=(SELECT id FROM users WHERE email='jx7-x@x.in')`)).rows[0]; assert.ok(mrow.history_before, 'joined with private history');
    assert.equal((await admin.req('GET', `${P}/rfqs/${old}`)).status, 404); assert.equal(dom.window.location.hash, '', 'the link is cleared after joining');
  } finally { dom.window.close(); }
});

test('portal: signed out, the link asks the person to sign in with the invited address; after signing in the choice appears', async () => {
  const admin = await org('jx8'), x = A(); await x.loginCustomer('jx8-x@x.in', 'X Co'); const token = await invite(admin, 'jx8-x@x.in'); let cookie = '';
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/account/#join=' + token, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), ...(cookie ? { cookie } : {}) } }); w.scrollTo = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; }; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => /already exists\. Sign in with it to join/.test(d.querySelector('#amsg')?.textContent || '')); assert.equal(d.querySelector('#f-join').hidden, true, 'no create-a-login form for an existing account'); assert.equal(d.querySelector('#jn-go'), null, 'nothing to choose until signed in');
    cookie = x.cookie; await dom.window.boot(); await wait(() => d.querySelector('#jn-go')); d.querySelector('#jn-skip').click(); assert.equal(dom.window.location.hash, '', 'Not now clears the link');
    assert.equal((await pool.query(`SELECT 1 FROM org_members WHERE user_id=(SELECT id FROM users WHERE email='jx8-x@x.in')`)).rowCount, 0, 'nothing changed');
  } finally { dom.window.close(); }
});
