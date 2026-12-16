// Network assessments are shared READ-ONLY inside an organisation (members who can read requests); editing and deleting stay with the author; private history stays private.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const P = '/api/v1', ANS = { org_name: 'Rao Textiles', users_count: 30, locations: 1, floors: 2, cctv_cameras: 0, budget_range: 'not_sure' };
const mk = async (c, name) => { const r = await c.req('POST', `${P}/me/assessments`, { ...ANS, org_name: name }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id; };
const invite = async (admin, email, role) => { assert.equal((await admin.req('POST', `${P}/orgs/invites`, { email, role })).status, 201); return (await pool.query(`SELECT link FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1`, [email])).rows[0].link.split('#join=')[1]; };
const join = async (admin, tag, role, bring = true) => { const c = new Client(app.base); await c.loginCustomer(`${tag}@x.in`, `${tag} Co`); return { c, token: await invite(admin, `${tag}@x.in`, role), accept: () => c.req('POST', `${P}/me/org-invite/accept`, { token: undefined, bring_history: bring }) }; };
async function team(tag) {
  const admin = new Client(app.base); await admin.loginCustomer(`${tag}-admin@x.in`, `${tag} Co`); assert.equal((await admin.req('POST', `${P}/orgs`, {})).status, 201);
  const add = async (n, role, bring = true, before) => { const c = new Client(app.base); await c.loginCustomer(`${tag}-${n}@x.in`, `${tag} ${n}`); const old = before ? await mk(c, before) : null; const token = await invite(admin, `${tag}-${n}@x.in`, role);
    assert.equal((await c.req('POST', `${P}/me/org-invite/accept`, { token, bring_history: bring })).status, 200); return { c, old }; };
  return { admin, add };
}

test('members who can read requests see each other\'s assessments read-only; others do not; outsiders never', async () => {
  const { admin, add } = await team('as1'), buyer = (await add('buyer', 'purchaser')).c, tech = (await add('tech', 'technical')).c, outsider = new Client(app.base); await outsider.loginCustomer('as1-out@x.in', 'Out Co');
  const a = await mk(admin, 'Admin made this'), b = await mk(buyer, 'Buyer made this'), o = await mk(outsider, 'Outsider made this');
  const names = async c => (await c.req('GET', `${P}/me/assessments`)).body.items;
  const forAdmin = await names(admin); assert.deepEqual(forAdmin.map(i => i.org_name).sort(), ['Admin made this', 'Buyer made this']);
  assert.equal(forAdmin.find(i => i.id === a).mine, true); assert.equal(forAdmin.find(i => i.id === a).by, null); assert.equal(forAdmin.find(i => i.id === b).mine, false); assert.ok(forAdmin.find(i => i.id === b).by, 'a colleague\'s is labelled with who made it');
  assert.deepEqual((await names(buyer)).map(i => i.org_name).sort(), ['Admin made this', 'Buyer made this']);
  assert.deepEqual(await names(tech), [], 'a technical contact has no request access and so sees none');
  assert.equal((await tech.req('GET', `${P}/me/assessments/${a}`)).status, 404); assert.deepEqual((await names(outsider)).map(i => i.id), [o]);
  const d = await buyer.req('GET', `${P}/me/assessments/${a}`); assert.equal(d.status, 200); assert.equal(d.body.mine, false); assert.ok(d.body.summary && d.body.plan_text);
  assert.equal((await admin.req('GET', `${P}/me/assessments/${a}`)).body.mine, true);
  assert.equal((await outsider.req('GET', `${P}/me/assessments/${a}`)).status, 404, 'another organisation cannot open it');
});

test('only the author can edit or delete; a colleague gets 404 and nothing changes', async () => {
  const { admin, add } = await team('as2'), buyer = (await add('buyer', 'purchaser')).c, id = await mk(admin, 'Original');
  assert.equal((await buyer.req('PUT', `${P}/me/assessments/${id}`, { ...ANS, org_name: 'Hijacked' })).status, 404); assert.equal((await buyer.req('DELETE', `${P}/me/assessments/${id}`)).status, 404);
  assert.equal((await admin.req('GET', `${P}/me/assessments/${id}`)).body.org_name, 'Original');
  assert.equal((await admin.req('PUT', `${P}/me/assessments/${id}`, { ...ANS, org_name: 'Edited' })).status, 200); assert.equal((await buyer.req('GET', `${P}/me/assessments/${id}`)).body.org_name, 'Edited', 'the colleague sees the author\'s edit');
  assert.equal((await admin.req('DELETE', `${P}/me/assessments/${id}`)).status, 204); assert.equal((await buyer.req('GET', `${P}/me/assessments/${id}`)).status, 404);
});

test('a member who kept earlier records private does not expose earlier assessments, but shares later ones', async () => {
  const { admin, add } = await team('as3'), m = await add('late', 'purchaser', false, 'Made before joining'), later = await mk(m.c, 'Made after joining');
  assert.deepEqual((await admin.req('GET', `${P}/me/assessments`)).body.items.map(i => i.org_name), ['Made after joining']); assert.equal((await admin.req('GET', `${P}/me/assessments/${m.old}`)).status, 404);
  assert.deepEqual((await m.c.req('GET', `${P}/me/assessments`)).body.items.map(i => i.org_name).sort(), ['Made after joining', 'Made before joining'], 'the author still sees both');
  assert.equal((await admin.req('GET', `${P}/me/assessments/${later}`)).status, 200);
  const { admin: a2, add: add2 } = await team('as4'), m2 = await add2('late', 'purchaser', true, 'Brought along'); assert.equal((await a2.req('GET', `${P}/me/assessments/${m2.old}`)).status, 200, 'bringing history along shares it');
});

test('portal: a colleague\'s assessment is listed with who made it and has no Edit or Delete', async () => {
  const { admin, add } = await team('as5'), buyer = (await add('buyer', 'purchaser')).c; await mk(admin, 'Shared plan');
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/account/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: buyer.cookie } }); w.scrollTo = () => {}; w.confirm = () => true; w.Element.prototype.scrollIntoView = () => {}; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    (await wait(() => d.querySelector('#nav [data-tab=assessment]'))).click(); (await wait(() => d.querySelector('[data-st=list]'))).click(); await wait(() => d.querySelector('[data-as]')); assert.match(d.querySelector('#view').textContent, /Shared plan.*by /s);
    d.querySelector('[data-as]').click(); await wait(() => d.querySelector('#as-quote')); assert.equal(d.querySelector('#as-edit'), null); assert.equal(d.querySelector('#as-del'), null); assert.ok(d.querySelector('#as-quote'), 'a colleague can still start a quote from it');
  } finally { dom.window.close(); }
});
