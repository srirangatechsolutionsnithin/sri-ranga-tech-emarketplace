// Internal procurement: staff-only, role-gated, validated, audited; nothing about suppliers or purchase cost reaches customers.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const MARK = { vendor: 'LeakVendor Distribution Pvt', sku: 'SUPSKU-LEAKCHECK-77', po: 'PO-LEAKCHECK-2026-9', note: 'internal-secret-note-xyz', cost: 123456789 };
const KEYS = /procure|supplier|purchase_cost|vendor|margin|cost_paise/i;
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
const keysOf = (o, acc = []) => { if (Array.isArray(o)) o.forEach(x => keysOf(x, acc)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { acc.push(k); keysOf(v, acc); } return acc; };

test('procurement rows are role-gated, validated and audited', async () => {
  const s = await sku(), cust = A(), qm = A(), om = A(), fin = A(), aud = A(), sales = A(), eng = A(), pm = A();
  await cust.loginCustomer('pr-c@x.in', 'PR Co'); await qm.loginStaff('pr-q@sri.in', 'quotation_manager'); await om.loginStaff('pr-o@sri.in', 'order_manager'); await fin.loginStaff('pr-f@sri.in', 'finance_manager'); await aud.loginStaff('pr-a@sri.in', 'auditor'); await sales.loginStaff('pr-s@sri.in', 'sales_manager'); await eng.loginStaff('pr-e@sri.in', 'support_engineer'); await pm.loginStaff('pr-p@sri.in', 'product_manager');
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`); await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' });
  const oid = (await pool.query('SELECT id FROM orders WHERE quotation_id=$1', [q.id])).rows[0].id, base = `/api/v1/admin/orders/${oid}/procurement`;
  const vid = (await pool.query(`INSERT INTO vendors(name,kind,status) VALUES($1,'distributor','active') RETURNING id`, [MARK.vendor])).rows[0].id, dead = (await pool.query(`INSERT INTO vendors(name,kind,status) VALUES('Retired Supplier','vendor','inactive') RETURNING id`)).rows[0].id;
  // who may read and write
  for (const c of [cust, qm, sales, eng, pm]) { assert.equal((await c.req('GET', base)).status, 403); assert.equal((await c.req('POST', base, { note: 'x' })).status, 403); }
  assert.equal((await A().req('GET', base)).status, 401);
  for (const c of [fin, aud]) { assert.equal((await c.req('GET', base)).status, 200); assert.equal((await c.req('POST', base, { note: 'x' })).status, 403); }
  // validation
  const bad = [{ purchase_cost_paise: -1 }, { purchase_cost_paise: 12.5 }, { status: 'teleported' }, { vendor_id: 'nope' }, { expected_dispatch_date: '2026-02-31x' }, { surprise: 1 }, { po_reference: '' }];
  for (const b of bad) assert.equal((await om.req('POST', base, b)).status, 400, JSON.stringify(b));
  assert.equal((await om.req('POST', base, { vendor_id: '00000000-0000-0000-0000-000000000000' })).status, 400); assert.equal((await om.req('POST', base, { vendor_id: dead })).status, 400);
  assert.equal((await om.req('POST', '/api/v1/admin/orders/00000000-0000-0000-0000-000000000000/procurement', { note: 'x' })).status, 404);
  // create, read, update
  const c1 = await om.req('POST', base, { vendor_id: vid, supplier_sku: MARK.sku, po_reference: MARK.po, purchase_cost_paise: MARK.cost, expected_dispatch_date: '2026-12-03', note: MARK.note }); assert.equal(c1.status, 201);
  const rd = (await om.req('GET', base)).body; assert.equal(rd.items.length, 1); assert.equal(rd.items[0].vendor_name, MARK.vendor); assert.equal(rd.items[0].purchase_cost_paise, MARK.cost); assert.equal(rd.items[0].status, 'pending'); assert.ok(rd.vendors.some(v => v.id === vid) && !rd.vendors.some(v => v.id === dead));
  const rf = (await fin.req('GET', base)).body; assert.equal(rf.items[0].purchase_cost_paise, MARK.cost); assert.equal(rf.vendors, undefined); // read-only roles get no vendor picker
  const id = c1.body.id, up = (c, b) => c.req('PATCH', `/api/v1/admin/procurement/${id}`, b);
  assert.equal((await up(om, {})).status, 400); assert.equal((await up(om, { status: 'nope' })).status, 400); assert.equal((await up(fin, { status: 'received' })).status, 403); assert.equal((await up(om, { vendor_id: dead })).status, 400);
  assert.equal((await up(om, { status: 'po_created', supplier_confirmed: true, supplier_tracking_number: 'SUP-TRK-1' })).status, 200);
  const r2 = (await om.req('GET', base)).body.items[0]; assert.equal(r2.status, 'po_created'); assert.ok(r2.supplier_confirmed_at); assert.equal(r2.supplier_tracking_number, 'SUP-TRK-1'); assert.equal(r2.purchase_cost_paise, MARK.cost);
  const when1 = r2.supplier_confirmed_at; await up(om, { supplier_confirmed: true }); assert.equal((await om.req('GET', base)).body.items[0].supplier_confirmed_at, when1); // confirming twice keeps the first time
  await up(om, { supplier_confirmed: false }); assert.equal((await om.req('GET', base)).body.items[0].supplier_confirmed_at, null);
  assert.equal((await om.req('PATCH', '/api/v1/admin/procurement/00000000-0000-0000-0000-000000000000', { note: 'x' })).status, 404);
  // audit trail exists and never carries the cost or supplier text
  const au = (await pool.query(`SELECT action, detail::text d FROM audit_log WHERE action LIKE 'procurement.%' ORDER BY id`)).rows; assert.ok(au.length >= 4); for (const a of au) assert.ok(!a.d.includes(String(MARK.cost)) && !a.d.includes(MARK.sku) && !a.d.includes(MARK.note));
  // supplier invoices and payables: staff only, validated, audited, never in customer data
  const sib = `/api/v1/admin/procurement/${id}/invoices`, inv = { invoice_number: 'SUP-INV-9001', invoice_date: '2026-12-01', due_date: '2026-12-05', amount_paise: 11800, gst_paise: 1800 };
  for (const c of [cust, qm, sales, eng, pm]) { assert.equal((await c.req('GET', sib)).status, 403); assert.equal((await c.req('POST', sib, inv)).status, 403); assert.equal((await c.req('GET', '/api/v1/admin/payables')).status, 403); }
  assert.equal((await A().req('GET', '/api/v1/admin/payables')).status, 401); assert.equal((await fin.req('GET', sib)).status, 200); assert.equal((await fin.req('POST', sib, inv)).status, 403); assert.equal((await aud.req('POST', sib, inv)).status, 403);
  for (const b of [{}, { ...inv, amount_paise: -1 }, { ...inv, amount_paise: 1.5 }, { ...inv, gst_paise: 99999 }, { ...inv, due_date: '2026-11-01' }, { ...inv, invoice_date: 'x' }, { ...inv, surprise: 1 }]) assert.equal((await om.req('POST', sib, b)).status, 400, JSON.stringify(b));
  assert.equal((await om.req('POST', '/api/v1/admin/procurement/00000000-0000-0000-0000-000000000000/invoices', inv)).status, 404);
  const si = await om.req('POST', sib, inv); assert.equal(si.status, 201); assert.equal((await om.req('POST', sib, { ...inv, invoice_number: ' sup-inv-9001 ' })).status, 409); // same supplier, same number
  const lst = (await fin.req('GET', sib)).body.items; assert.equal(lst.length, 1); assert.equal(lst[0].overdue, true); assert.equal(lst[0].vendor_name, MARK.vendor);
  assert.equal((await om.req('GET', base)).body.invoices.length, 1);
  const pay = (await fin.req('GET', '/api/v1/admin/payables')).body; assert.ok(pay.items.some(x => x.id === si.body.id)); assert.ok(pay.total_paise >= 11800); assert.ok(pay.overdue_count >= 1);
  const st = (await fin.req('GET', '/api/v1/admin/stats')).body; assert.ok(Number(st.payables_paise) >= 11800); assert.ok(st.payables_overdue >= 1); assert.equal('payables_paise' in (await sales.req('GET', '/api/v1/admin/stats')).body, false);
  const pi = `/api/v1/admin/supplier-invoices/${si.body.id}`; assert.equal((await fin.req('PATCH', pi, { paid_on: '2026-12-02' })).status, 403); assert.equal((await om.req('PATCH', pi, {})).status, 400); assert.equal((await om.req('PATCH', pi, { paid_on: '2026-11-01' })).status, 400);
  assert.equal((await om.req('PATCH', pi, { paid_on: '2026-12-02', payment_reference: 'UTR123' })).status, 200); assert.equal((await fin.req('GET', sib)).body.items[0].overdue, false);
  assert.ok(!(await fin.req('GET', '/api/v1/admin/payables')).body.items.some(x => x.id === si.body.id)); assert.equal((await om.req('PATCH', '/api/v1/admin/supplier-invoices/00000000-0000-0000-0000-000000000000', { note: 'x' })).status, 404);
  const sau = (await pool.query(`SELECT detail::text d FROM audit_log WHERE action LIKE 'supplier_invoice.%'`)).rows; assert.equal(sau.length, 2); for (const a of sau) assert.ok(!a.d.includes('11800') && !a.d.includes('UTR123') && !a.d.includes('SUP-INV'));
  // a cancelled order accepts no new procurement
  await pool.query(`UPDATE orders SET status='cancelled' WHERE id=$1`, [oid]); assert.equal((await om.req('POST', base, { note: 'late' })).status, 409);
  await pool.query(`UPDATE orders SET status='confirmed' WHERE id=$1`, [oid]);
  // supplier purchase order PDF: staff only, needs a supplier, carries purchase cost and no customer data
  const po = `/api/v1/admin/procurement/${id}/po.pdf`, getPo = async c => { const r = await fetch(app.base + po, { headers: c.cookie ? { cookie: c.cookie } : {} }); return { r, buf: Buffer.from(await r.arrayBuffer()) }; };
  for (const c of [cust, qm, sales, eng, pm]) assert.equal((await getPo(c)).r.status, 403); assert.equal((await getPo(A())).r.status, 401);
    const pp = await getPo(fin); assert.equal(pp.r.status, 200); assert.equal(pp.r.headers.get('content-type'), 'application/pdf'); assert.equal(pp.buf.subarray(0, 4).toString(), '%PDF');
  assert.equal((await getPo(om)).r.headers.get('cache-control'), 'private, no-store');
  assert.equal((await om.req('GET', '/api/v1/admin/procurement/00000000-0000-0000-0000-000000000000/po.pdf')).status, 404); assert.equal((await om.req('GET', '/api/v1/admin/procurement/not-a-uuid/po.pdf')).status, 404);
  try { const t = execFileSync('pdftotext', ['-layout', '-', '-'], { input: pp.buf }).toString(); for (const x of ['Purchase Order', MARK.vendor, MARK.po, 'GRAND TOTAL', 'Acknowledgement', '29AVWPN4693B1ZW']) assert.ok(t.includes(x), x); assert.ok(!t.includes('PR Co') && !t.includes('pr-c@x.in'), 'no customer data'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const noV = (await om.req('POST', base, { note: 'no supplier yet' })).body.id; assert.equal((await om.req('GET', `/api/v1/admin/procurement/${noV}/po.pdf`)).status, 409);

  // ---- no supplier or cost data in anything a customer, the public or an uncleared staff role can fetch ----
  const sweep = async (c, paths, label) => { for (const p of paths) { const r = await c.req('GET', p); assert.equal(r.status, 200, `${label} ${p} -> ${r.status}`); const raw = JSON.stringify(r.body ?? ''); for (const m of [MARK.vendor, MARK.sku, MARK.po, MARK.note, String(MARK.cost), 'SUP-TRK-1']) assert.ok(!raw.includes(m), `${label} ${p} leaked ${m}`); assert.ok(!keysOf(r.body).some(k => KEYS.test(k)), `${label} ${p} exposes a supplier/cost key: ${keysOf(r.body).filter(k => KEYS.test(k))}`); } };
  const mine = [`/api/v1/orders`, `/api/v1/orders/${oid}`, '/api/v1/rfqs', `/api/v1/rfqs/${rfq.id}`, '/api/v1/quotations', `/api/v1/quotations/${q.id}`, '/api/v1/invoices', '/api/v1/tickets', '/api/v1/me', '/api/v1/me/export', `/api/v1/catalogue?q=${encodeURIComponent(s)}`, `/api/v1/catalogue/${s}`, '/api/v1/catalogue?limit=50'];
  await sweep(cust, mine, 'customer'); await sweep(A(), ['/api/v1/catalogue?limit=50', `/api/v1/catalogue/${s}`], 'public');
  // staff roles that can read orders but are not cleared for costs: the order endpoints carry no procurement data
  await sweep(om, [`/api/v1/orders/${oid}`, '/api/v1/admin/orders'], 'order_manager order views'); await sweep(qm, [`/api/v1/rfqs/${rfq.id}`, '/api/v1/quotations'], 'quotation_manager');
  await sweep(sales, [`/api/v1/rfqs/${rfq.id}`], 'sales_manager');
  // the customer's quotation PDF carries no supplier or cost text either
  const pdf = await fetch(app.base + `/api/v1/quotations/${q.id}/pdf`, { headers: { cookie: cust.cookie } }); assert.equal(pdf.status, 200); const bytes = Buffer.from(await pdf.arrayBuffer()).toString('latin1'); assert.ok(!bytes.includes(MARK.sku) && !bytes.includes(MARK.vendor));
});

test('overview stats: supplier-side figures only for roles that may read procurement', async () => {
  const om = new Client(app.base), sales = new Client(app.base); await om.loginStaff('pst-o@sri.in', 'order_manager'); await sales.loginStaff('pst-s@sri.in', 'sales_manager');
  const s = (await om.req('GET', '/api/v1/admin/stats')).body; assert.equal(typeof s.procurement_open, 'number'); assert.equal(typeof s.procurement_overdue, 'number'); assert.ok(s.procurement_overdue <= s.procurement_open);
  const t = (await sales.req('GET', '/api/v1/admin/stats')).body; assert.equal('procurement_open' in t, false); assert.equal('procurement_overdue' in t, false);
});
