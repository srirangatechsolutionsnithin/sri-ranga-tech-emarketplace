// GSTR-1 working papers endpoint: permissions, validation, content types and audit. The table logic itself is covered in gstr1.test.js.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const get = (c, q) => fetch(app.base + '/api/v1/admin/reports/gstr1' + q, { headers: c ? { cookie: c.cookie } : {} });

test('GSTR-1 export: finance and order roles only, valid month required, CSV and PDF, audited', async () => {
  const fin = A(), sales = A(), cust = A(); await fin.loginStaff('g1-f@sri.in', 'finance_manager'); await sales.loginStaff('g1-s@sri.in', 'sales_manager'); await cust.loginCustomer('g1-c@x.in', 'G1 Co');
  assert.equal((await get(null, '?month=2026-12')).status, 401); assert.equal((await get(cust, '?month=2026-12')).status, 403); assert.equal((await get(sales, '?month=2026-12')).status, 403);
  for (const bad of ['', '?month=2026-13', '?month=2026-1', '?month=2026-12&format=xlsx', '?month=2026-12&x=1']) assert.equal((await get(fin, bad)).status, 400, bad);
  const c = await get(fin, '?month=2026-12'); assert.equal(c.status, 200); assert.match(c.headers.get('content-type'), /text\/csv/); assert.match(c.headers.get('content-disposition'), /filename="Sri-Ranga-Tech-Emarket_GSTR-1-Working-Papers_2026-12\.csv"/); assert.equal(c.headers.get('cache-control'), 'no-store');
  const t = await c.text(); for (const x of ['GSTR-1 working papers', '4A/4B B2B invoices', '12 HSN / SAC summary', '13 Documents issued', 'not a filed return']) assert.ok(t.includes(x), x);
  const p = await get(fin, '?month=2026-12&format=pdf'); assert.equal(p.status, 200); assert.match(p.headers.get('content-type'), /application\/pdf/); assert.equal(Buffer.from(await p.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  assert.ok(Number((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='report.export' AND detail->>'format' LIKE 'gstr1-%'`)).rows[0].n) >= 2);
});
