// Staff read-only view of customer organisations: permission, content, no secrets.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);

test('staff see organisations with members and pending invites; others cannot', async () => {
  const admin = A(); await admin.loginCustomer('ao-admin@x.in', 'Ao Co');
  assert.equal((await admin.req('POST', '/api/v1/orgs', {})).status, 201);
  assert.equal((await admin.req('POST', '/api/v1/orgs/invites', { email: 'ao-new@x.in', role: 'purchaser' })).status, 201);
  const sales = A(), order = A(), anon = A(); await sales.loginStaff('ao-s@sri.in', 'sales_manager'); await order.loginStaff('ao-o@sri.in', 'order_manager');
  const r = await sales.req('GET', '/api/v1/admin/organisations'); assert.equal(r.status, 200);
  const o = r.body.items.find(x => x.created_by_email === 'ao-admin@x.in'); assert.ok(o);
  assert.equal(o.members.length, 1); assert.equal(o.members[0].role, 'org_admin');
  assert.equal(o.pending_invites.length, 1); assert.equal(o.pending_invites[0].email, 'ao-new@x.in');
  assert.ok(!JSON.stringify(r.body).match(/token|password|hash/i));
  assert.equal((await order.req('GET', '/api/v1/admin/organisations')).status, 403);
  assert.equal((await admin.req('GET', '/api/v1/admin/organisations')).status, 403);
  assert.equal((await anon.req('GET', '/api/v1/admin/organisations')).status, 401);
});
