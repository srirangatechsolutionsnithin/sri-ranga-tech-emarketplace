// Organisations with several contacts: roles, invitations, last-admin protection, and cross-organisation isolation (IDOR).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), PW = 'Correct-Horse-Battery-9';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const up = (c, p, body) => fetch(app.base + '/api/v1' + p, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', cookie: c.cookie, 'x-csrf-token': c.csrf, 'x-filename': 'f.pdf' } });
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
const U = '00000000-0000-0000-0000-000000000000';

// invite -> accept -> sign in, returning a signed-in client
async function join(admin, email, role) {
  const r = await admin.req('POST', '/api/v1/orgs/invites', { email, role }); assert.equal(r.status, 201, JSON.stringify(r.body));
  const m = (await pool.query(`SELECT link FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1`, [email])).rows[0]; const token = m.link.split('#join=')[1];
  const c = A(); assert.equal((await c.req('POST', '/api/v1/auth/org-invite/accept', { token, password: PW, full_name: role })).status, 201);
  const l = await c.req('POST', '/api/v1/auth/login', { email, password: PW }); assert.equal(l.status, 200); c.csrf = l.body.csrfToken; return c;
}
async function team(tag) {
  const admin = A(); await admin.loginCustomer(`${tag}-admin@x.in`, `${tag} Co`);
  assert.equal((await admin.req('POST', '/api/v1/orgs', {})).status, 201);
  return { admin, buyer: await join(admin, `${tag}-buyer@x.in`, 'purchaser'), tech: await join(admin, `${tag}-tech@x.in`, 'technical'), acct: await join(admin, `${tag}-acct@x.in`, 'accounts') };
}
// a full chain created BY THE PURCHASER: rfq -> quotation -> order -> po file -> ticket -> invoice
async function chain(t, qm, fin, s) {
  const rfq = (await t.buyer.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body; assert.ok(rfq.id, 'purchaser can raise an RFQ');
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  const acc = await t.buyer.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' }); assert.equal(acc.status, 200); const orderId = acc.body.order_id;
  const po = await up(t.buyer, `/orders/${orderId}/po?po_number=PO-1`, PDF); assert.equal(po.status, 201); const poFile = (await po.json()).id;
  const tk = (await t.tech.req('POST', '/api/v1/tickets', { subject: 'Org ticket', body: 'help', order_id: orderId })).body; assert.ok(tk.id, 'technical can raise a ticket on the org order');
  const inv = (await fin.req('POST', `/api/v1/admin/orders/${orderId}/invoice`, {})).body;
  return { rfq: rfq.id, quote: q.id, orderId, poFile, ticket: tk.id, invoice: inv.id };
}

test('individual accounts are unchanged: no organisation, full access to their own records, none to anyone else', async () => {
  const s = await sku(), solo = A(), qm = A(); await solo.loginCustomer('og-solo@x.in', 'Solo Ltd'); await qm.loginStaff('og-q0@sri.in', 'quotation_manager');
  const me = await solo.req('GET', '/api/v1/orgs/me'); assert.equal(me.status, 200); assert.equal(me.body.organisation, null);
  const rfq = (await solo.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  assert.equal((await solo.req('GET', '/api/v1/rfqs')).body.items.length, 1); assert.equal((await solo.req('GET', `/api/v1/quotations/${q.id}`)).status, 200);
  assert.equal((await solo.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).status, 200); assert.equal((await solo.req('GET', '/api/v1/orders')).body.items.length, 1);
  assert.equal((await new Client(app.base).req('GET', '/api/v1/orgs/me')).status, 401, 'signed-out callers are refused');
  assert.equal((await qm.req('GET', '/api/v1/orgs/me')).status, 403, 'staff do not use customer organisations');
});

test('roles: each contact sees only what their role allows; the administrator sees everything', async () => {
  const s = await sku(), qm = A(), fin = A(); await qm.loginStaff('og-q1@sri.in', 'quotation_manager'); await fin.loginStaff('og-f1@sri.in', 'finance_manager');
  const t = await team('r1'), c = await chain(t, qm, fin, s);
  const ids = async (cl, p) => (await cl.req('GET', p)).body.items.map(x => x.id);
  // administrator: all areas
  for (const [p, id] of [['/api/v1/rfqs', c.rfq], ['/api/v1/quotations', c.quote], ['/api/v1/orders', c.orderId], ['/api/v1/invoices', c.invoice], ['/api/v1/tickets', c.ticket]]) assert.ok((await ids(t.admin, p)).includes(id), 'admin sees ' + p);
  // purchaser: rfq, quotation, order; not invoices
  assert.ok((await ids(t.buyer, '/api/v1/orders')).includes(c.orderId)); assert.deepEqual(await ids(t.buyer, '/api/v1/invoices'), []); assert.equal((await t.buyer.req('GET', `/api/v1/invoices/${c.invoice}`)).status, 404);
  // accounts: invoices, orders, quotations (read); not RFQs or tickets of others
  assert.ok((await ids(t.acct, '/api/v1/invoices')).includes(c.invoice)); assert.ok((await ids(t.acct, '/api/v1/orders')).includes(c.orderId)); assert.deepEqual(await ids(t.acct, '/api/v1/rfqs'), []); assert.ok(!(await ids(t.acct, '/api/v1/tickets')).includes(c.ticket));
  assert.equal((await t.acct.req('GET', `/api/v1/invoices/${c.invoice}/pdf`)).status, 200); assert.equal((await t.acct.req('GET', `/api/v1/rfqs/${c.rfq}`)).status, 404);
  // technical: orders, tickets; not invoices, RFQs, quotations
  assert.ok((await ids(t.tech, '/api/v1/tickets')).includes(c.ticket)); assert.ok((await ids(t.tech, '/api/v1/orders')).includes(c.orderId));
  for (const p of ['/api/v1/invoices', '/api/v1/rfqs', '/api/v1/quotations']) assert.deepEqual(await ids(t.tech, p), [], p);
  assert.equal((await t.tech.req('GET', `/api/v1/quotations/${c.quote}`)).status, 404); assert.equal((await t.tech.req('GET', `/api/v1/quotations/${c.quote}/pdf`)).status, 404);
  // write rules
  const R = { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' };
  assert.equal((await t.tech.req('POST', '/api/v1/rfqs', R)).status, 403); assert.equal((await t.acct.req('POST', '/api/v1/rfqs', R)).status, 403);
  assert.equal((await t.acct.req('POST', `/api/v1/quotations/${U}/respond`, { decision: 'accept' })).status, 403); assert.equal((await t.tech.req('POST', `/api/v1/orders/${c.orderId}/po`, PDF)).status, 403);
  assert.equal((await t.buyer.req('POST', `/api/v1/orders/${c.orderId}/pay`, {})).status === 403 || (await t.buyer.req('POST', `/api/v1/orders/${c.orderId}/pay`, {})).status === 503, true, 'purchaser cannot start a payment');
  // files: PO visible to org members who may see orders, hidden from those who may not
  const dl = (cl) => cl.req('GET', `/api/v1/files/${c.poFile}`);
  assert.equal((await dl(t.admin)).status, 200); assert.equal((await dl(t.acct)).status, 200); assert.equal((await dl(t.tech)).status, 200);
  // warranty / AMC visible to technical + admin, not purchaser
  await pool.query(`INSERT INTO warranty_records(user_id,product_name,warranty_start,warranty_end,created_by) SELECT user_id,'Switch',current_date,current_date+365,user_id FROM orders WHERE id=$1`, [c.orderId]);
  assert.equal((await t.tech.req('GET', '/api/v1/warranties')).body.items.length, 1); assert.equal((await t.admin.req('GET', '/api/v1/warranties')).body.items.length, 1); assert.equal((await t.buyer.req('GET', '/api/v1/warranties')).body.items.length, 0);
});

test('IDOR: another organisation or individual can never reach an organisation\'s documents by ID', async () => {
  const s = await sku(), qm = A(), fin = A(); await qm.loginStaff('og-q2@sri.in', 'quotation_manager'); await fin.loginStaff('og-f2@sri.in', 'finance_manager');
  const a = await team('i1'), b = await team('i2'), solo = A(); await solo.loginCustomer('i3-solo@x.in', 'Solo');
  const c = await chain(a, qm, fin, s);
  const paths = [`/api/v1/rfqs/${c.rfq}`, `/api/v1/quotations/${c.quote}`, `/api/v1/quotations/${c.quote}/pdf`, `/api/v1/orders/${c.orderId}`, `/api/v1/invoices/${c.invoice}`, `/api/v1/invoices/${c.invoice}/pdf`, `/api/v1/tickets/${c.ticket}`, `/api/v1/files/${c.poFile}`];
  for (const who of [b.admin, b.buyer, b.acct, b.tech, solo]) for (const p of paths) assert.equal((await who.req('GET', p)).status, 404, p);
  for (const who of [b.admin, solo]) { // writes by ID
    assert.equal((await who.req('POST', `/api/v1/quotations/${c.quote}/respond`, { decision: 'reject' })).status, 404); assert.equal((await who.req('POST', `/api/v1/tickets/${c.ticket}/messages`, { body: 'x' })).status, 404);
    assert.equal((await up(who, `/orders/${c.orderId}/po`, PDF)).status, 404); assert.equal((await who.req('POST', `/api/v1/tickets`, { subject: 'steal', body: 'x', order_id: c.orderId })).status, 404);
    for (const l of ['/api/v1/rfqs', '/api/v1/quotations', '/api/v1/orders', '/api/v1/invoices', '/api/v1/tickets', '/api/v1/credit-notes', '/api/v1/warranties', '/api/v1/amc']) assert.equal(JSON.stringify((await who.req('GET', l)).body).includes(c.orderId), false, l);
  }
  // the other organisation cannot manage this organisation's team either
  const mem = (await pool.query(`SELECT user_id FROM org_members WHERE org_id=(SELECT org_id FROM org_members WHERE user_id=(SELECT id FROM users WHERE email='i1-buyer@x.in'))`)).rows;
  for (const m of mem) { assert.equal((await b.admin.req('PATCH', `/api/v1/orgs/members/${m.user_id}`, { role: 'org_admin' })).status, 404); assert.equal((await b.admin.req('DELETE', `/api/v1/orgs/members/${m.user_id}`)).status, 404); }
  const inv = (await a.admin.req('POST', '/api/v1/orgs/invites', { email: 'i1-new@x.in', role: 'purchaser' })).body; assert.equal((await b.admin.req('DELETE', `/api/v1/orgs/invites/${inv.id}`)).status, 404);
  // role changes in one organisation never grant access in another
  assert.equal((await a.buyer.req('GET', `/api/v1/orders/${c.orderId}`)).status, 200);
});

test('team management: admin-only, last-admin protected, removal and role change apply at once', async () => {
  const s = await sku(), qm = A(), fin = A(); await qm.loginStaff('og-q3@sri.in', 'quotation_manager'); await fin.loginStaff('og-f3@sri.in', 'finance_manager');
  const t = await team('m1'), c = await chain(t, qm, fin, s);
  for (const x of [t.buyer, t.tech, t.acct]) { assert.equal((await x.req('POST', '/api/v1/orgs/invites', { email: 'z@x.in', role: 'purchaser' })).status, 403); assert.equal((await x.req('PATCH', `/api/v1/orgs/members/${U}`, { role: 'org_admin' })).status, 403); assert.equal((await x.req('GET', '/api/v1/orgs/me')).body.members, undefined, 'non-admins do not get the member list'); }
  const me = (await t.admin.req('GET', '/api/v1/orgs/me')).body; assert.equal(me.members.length, 4); const adminId = me.members.find(m => m.email === 'm1-admin@x.in').id, techId = me.members.find(m => m.email === 'm1-tech@x.in').id, buyerId = me.members.find(m => m.email === 'm1-buyer@x.in').id;
  assert.equal((await t.admin.req('PATCH', `/api/v1/orgs/members/${adminId}`, { role: 'purchaser' })).body.error, 'last_admin'); assert.equal((await t.admin.req('DELETE', `/api/v1/orgs/members/${adminId}`)).body.error, 'cannot_remove_self');
  assert.equal((await t.admin.req('PATCH', `/api/v1/orgs/members/${buyerId}`, { role: 'bogus' })).status, 400); assert.equal((await t.admin.req('POST', '/api/v1/orgs/invites', { email: 'm1-tech@x.in', role: 'purchaser' })).body.error, 'already_member');
  // role change is immediate: technical -> accounts loses tickets of others, gains invoices
  assert.ok((await t.tech.req('GET', '/api/v1/tickets')).body.items.length === 1); assert.equal((await t.admin.req('PATCH', `/api/v1/orgs/members/${techId}`, { role: 'accounts' })).status, 200);
  assert.equal((await t.tech.req('GET', '/api/v1/invoices')).body.items.length, 1); assert.equal((await t.tech.req('GET', `/api/v1/tickets/${c.ticket}`)).status === 200, true, 'still sees a ticket they raised themselves');
  // a second admin makes demoting the first possible
  assert.equal((await t.admin.req('PATCH', `/api/v1/orgs/members/${buyerId}`, { role: 'org_admin' })).status, 200); assert.equal((await t.buyer.req('PATCH', `/api/v1/orgs/members/${adminId}`, { role: 'purchaser' })).status, 200);
  assert.equal((await t.admin.req('GET', '/api/v1/orgs/me')).body.members, undefined, 'a demoted admin loses management at once');
  // removal: sessions end, invited account is switched off, history stays with the organisation
  assert.equal((await t.buyer.req('DELETE', `/api/v1/orgs/members/${techId}`)).status, 200);
  assert.equal((await t.tech.req('GET', '/api/v1/orgs/me')).status, 401, 'removed member session revoked');
  assert.equal((await A().req('POST', '/api/v1/auth/login', { email: 'm1-tech@x.in', password: PW })).status, 401);
  assert.ok((await t.buyer.req('GET', '/api/v1/tickets')).body.items.some(x => x.id === c.ticket), 'records they created remain visible to the organisation');
  // a pending invite can be cancelled and then no longer works
  const inv = await t.buyer.req('POST', '/api/v1/orgs/invites', { email: 'm1-late@x.in', role: 'technical' }); const tok = (await pool.query(`SELECT link FROM outbox WHERE to_email='m1-late@x.in'`)).rows[0].link.split('#join=')[1];
  assert.equal((await t.buyer.req('DELETE', `/api/v1/orgs/invites/${inv.body.id}`)).status, 200); assert.equal((await A().req('POST', '/api/v1/auth/org-invite', { token: tok })).status, 400);
});

test('invitations: single use, expiring, hashed at rest, existing accounts cannot be hijacked, weak passwords refused', async () => {
  const t = A(); await t.loginCustomer('iv-admin@x.in', 'Iv Co'); await t.req('POST', '/api/v1/orgs', {});
  const mk = async e => { await t.req('POST', '/api/v1/orgs/invites', { email: e, role: 'purchaser' }); return (await pool.query(`SELECT link FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1`, [e])).rows[0].link.split('#join=')[1]; };
  const tok = await mk('iv-a@x.in'); assert.equal((await pool.query(`SELECT count(*)::int n FROM org_invites WHERE token_hash=$1`, [tok])).rows[0].n, 0, 'only a hash is stored');
  const prev = await A().req('POST', '/api/v1/auth/org-invite', { token: tok }); assert.equal(prev.status, 200); assert.equal(prev.body.email, 'iv-a@x.in'); assert.equal(prev.body.organisation, 'Iv Co');
  assert.equal((await A().req('POST', '/api/v1/auth/org-invite/accept', { token: tok, password: 'short' })).status, 400);
  assert.equal((await A().req('POST', '/api/v1/auth/org-invite/accept', { token: tok, password: PW })).status, 201); assert.equal((await A().req('POST', '/api/v1/auth/org-invite/accept', { token: tok, password: PW })).status, 400, 'single use');
  assert.equal((await A().req('POST', '/api/v1/auth/org-invite', { token: 'nonsense-token-value' })).status, 400);
  const u = (await pool.query(`SELECT email_verified, organisation FROM users WHERE email='iv-a@x.in'`)).rows[0]; assert.equal(u.email_verified, true); assert.equal(u.organisation, 'Iv Co');
  const ex = A(); await ex.loginCustomer('iv-existing@x.in', 'Existing'); const t2 = await mk('iv-existing@x.in'); const r = await A().req('POST', '/api/v1/auth/org-invite/accept', { token: t2, password: PW }); assert.equal(r.status, 409); assert.equal(r.body.error, 'account_exists');
  assert.equal((await pool.query(`SELECT count(*)::int n FROM org_members m JOIN users u ON u.id=m.user_id WHERE u.email='iv-existing@x.in'`)).rows[0].n, 0, 'the existing account was not pulled into the organisation');
  const t3 = await mk('iv-exp@x.in'); await pool.query(`UPDATE org_invites SET expires_at=now()-interval '1 hour' WHERE lower(email)='iv-exp@x.in'`); assert.equal((await A().req('POST', '/api/v1/auth/org-invite', { token: t3 })).status, 400);
  const t4 = await mk('iv-re@x.in'), t5 = await mk('iv-re@x.in'); assert.equal((await A().req('POST', '/api/v1/auth/org-invite', { token: t4 })).status, 400, 're-inviting replaces the older link'); assert.equal((await A().req('POST', '/api/v1/auth/org-invite', { token: t5 })).status, 200);
  assert.equal((await t.req('POST', '/api/v1/orgs', {})).status, 409, 'cannot create a second organisation');
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action IN ('org.create','org.invite','org.join')`)).rows[0].n >= 3, true);
});
