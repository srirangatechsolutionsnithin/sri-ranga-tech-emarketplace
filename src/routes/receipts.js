// Goods receipt notes (GRN): staff record what physically arrived from a supplier. Flexible by design:
//  - against an order's procurement row, or standalone (a stock purchase);
//  - partial, over or short: nothing is blocked, the response lists warnings (over-received, not on the order);
//  - each line is accepted (added to stock) and/or rejected (damaged or wrong: recorded, not added);
//  - a line may be a catalogue product (stock moves) or free text (recorded only);
//  - a mistake is voided (stock is taken back), never deleted.
// Stock changes use the same product_stock / stock_movements tables as the Stock screen, with reason 'receipt' (or 'adjustment' when voided) and the receipt id. Staff only.
const MAX_LINES = 50;
export function mountReceiptRoutes(app, { need, fail, parse, ah, z, V, pool, tx, audit, nextNo, ymd }) {
  const isId = s => z.string().uuid().safeParse(s).success;
  const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // India date
  const line = z.object({ sku: z.string().trim().min(1).max(40).optional(), description: z.string().trim().min(1).max(200).optional(), qty_accepted: z.number().int().min(0).max(1_000_000), qty_rejected: z.number().int().min(0).max(1_000_000).default(0),
    serial_numbers: z.string().trim().max(2000).optional(), note: z.string().trim().max(500).optional() }).strict()
    .refine(l => l.qty_accepted + l.qty_rejected > 0, { message: 'quantity_required' }).refine(l => l.sku || l.description, { message: 'sku_or_description' });
  const createZ = z.object({ procurement_id: z.string().uuid().optional(), vendor_id: z.string().uuid().optional(), delivery_note: z.string().trim().max(120).optional(), received_on: ymd.optional(), note: z.string().trim().max(1000).optional(),
    lines: z.array(line).min(1).max(MAX_LINES), mark_procurement_received: z.boolean().optional() }).strict();

  // What each order line asked for on a procurement row, and what has already been received against it (posted receipts only).
  const expected = async (db, procIds) => {
    if (!procIds.length) return new Map();
    const ord = (await db.query(`SELECT p.id pid, l.sku, coalesce(pr.name, l.sku) name, sum(l.qty)::int ordered FROM order_procurement p JOIN orders o ON o.id=p.order_id JOIN quotation_lines l ON l.quotation_id=o.quotation_id JOIN products pr ON pr.sku=l.sku AND pr.kind='product' WHERE p.id=ANY($1::uuid[]) GROUP BY p.id, l.sku, pr.name ORDER BY l.sku`, [procIds])).rows;
    const got = (await db.query(`SELECT r.procurement_id pid, l.sku, sum(l.qty_accepted)::int accepted, sum(l.qty_rejected)::int rejected FROM goods_receipt_lines l JOIN goods_receipts r ON r.id=l.receipt_id WHERE r.status='posted' AND r.procurement_id=ANY($1::uuid[]) AND l.sku IS NOT NULL GROUP BY 1,2`, [procIds])).rows;
    const m = new Map(procIds.map(id => [id, new Map()]));
    for (const o of ord) m.get(o.pid).set(o.sku, { sku: o.sku, name: o.name, ordered: o.ordered, accepted: 0, rejected: 0 });
    for (const g of got) { const e = m.get(g.pid); if (!e.has(g.sku)) e.set(g.sku, { sku: g.sku, name: g.sku, ordered: 0, accepted: 0, rejected: 0 }); Object.assign(e.get(g.sku), { accepted: g.accepted, rejected: g.rejected }); }
    return m;
  };
  const SUMMARY = `SELECT r.id, r.number, r.status, r.received_on::text received_on, r.delivery_note, r.note, r.created_at, r.vendor_id, v.name vendor_name, r.procurement_id, p.po_reference, r.order_id, q.number quotation_number,
    coalesce((SELECT sum(qty_accepted) FROM goods_receipt_lines WHERE receipt_id=r.id),0)::int accepted, coalesce((SELECT sum(qty_rejected) FROM goods_receipt_lines WHERE receipt_id=r.id),0)::int rejected, (SELECT count(*) FROM goods_receipt_lines WHERE receipt_id=r.id)::int line_count, u.full_name created_by_name
    FROM goods_receipts r LEFT JOIN vendors v ON v.id=r.vendor_id LEFT JOIN order_procurement p ON p.id=r.procurement_id LEFT JOIN orders o ON o.id=r.order_id LEFT JOIN quotations q ON q.id=o.quotation_id LEFT JOIN users u ON u.id=r.created_by`;

  app.get(`${V}/admin/goods-receipts`, need('procurement:read'), ah(async (req, res) => {
    const q = parse(z.object({ status: z.enum(['posted', 'voided']).optional(), vendor_id: z.string().uuid().optional(), q: z.string().trim().max(80).optional() }).strict(), req.query, res); if (!q) return;
    const w = [], p = []; if (q.status) { p.push(q.status); w.push(`r.status=$${p.length}`); } if (q.vendor_id) { p.push(q.vendor_id); w.push(`r.vendor_id=$${p.length}`); }
    if (q.q) { p.push('%' + q.q.replace(/[\\%_]/g, '\\$&') + '%'); w.push(`(r.number ILIKE $${p.length} OR r.delivery_note ILIKE $${p.length} OR p.po_reference ILIKE $${p.length} OR q.number ILIKE $${p.length} OR EXISTS (SELECT 1 FROM goods_receipt_lines l WHERE l.receipt_id=r.id AND (l.sku ILIKE $${p.length} OR l.description ILIKE $${p.length})))`); }
    res.json({ items: (await pool.query(`${SUMMARY} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY r.created_at DESC LIMIT 200`, p)).rows });
  }));

  // Everything the "new receipt" form needs in one call: open procurement rows with what was ordered and already received, suppliers, and catalogue products to pick from.
  app.get(`${V}/admin/goods-receipts/form`, need('procurement:read'), ah(async (req, res) => {
    const open = (await pool.query(`SELECT p.id, p.status, p.po_reference, p.supplier_sku, p.vendor_id, v.name vendor_name, p.order_id, q.number quotation_number FROM order_procurement p LEFT JOIN vendors v ON v.id=p.vendor_id JOIN orders o ON o.id=p.order_id JOIN quotations q ON q.id=o.quotation_id WHERE p.status NOT IN ('received','cancelled') ORDER BY p.created_at DESC LIMIT 200`)).rows;
    const exp = await expected(pool, open.map(o => o.id));
    res.json({ procurements: open.map(o => ({ ...o, items: [...exp.get(o.id).values()] })), vendors: (await pool.query(`SELECT id,name FROM vendors WHERE status<>'inactive' ORDER BY name LIMIT 500`)).rows,
      products: (await pool.query(`SELECT sku, name, brand FROM products WHERE kind='product' AND active ORDER BY brand NULLS LAST, name LIMIT 3000`)).rows, today: today() });
  }));

  app.get(`${V}/admin/goods-receipts/:id`, need('procurement:read'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = (await pool.query(`${SUMMARY} WHERE r.id=$1`, [req.params.id])).rows[0]; if (!r) return fail(res, 404, 'not_found');
    const lines = (await pool.query(`SELECT l.id::int id, l.sku, l.description, l.qty_accepted, l.qty_rejected, l.serial_numbers, l.note FROM goods_receipt_lines l WHERE l.receipt_id=$1 ORDER BY l.id`, [r.id])).rows;
    const moves = (await pool.query(`SELECT m.sku, m.delta, m.balance_after, m.reason, m.created_at FROM stock_movements m WHERE m.receipt_id=$1 ORDER BY m.id`, [r.id])).rows;
    res.json({ ...r, lines, stock_movements: moves });
  }));

  // One stock movement under a row lock, exactly as the Stock screen does it. Returns false when it would take the stock below zero.
  const move = async (c, { sku, delta, reason, note, userId, receiptId, orderId }) => {
    await c.query('INSERT INTO product_stock(sku) VALUES($1) ON CONFLICT DO NOTHING', [sku]);
    const cur = (await c.query('SELECT on_hand FROM product_stock WHERE sku=$1 FOR UPDATE', [sku])).rows[0].on_hand, next = cur + delta; if (next < 0) return false;
    await c.query('UPDATE product_stock SET on_hand=$2, updated_at=now(), updated_by=$3 WHERE sku=$1', [sku, next, userId]);
    await c.query('INSERT INTO stock_movements(sku,delta,balance_after,reason,order_id,note,created_by,receipt_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [sku, delta, next, reason, orderId ?? null, note, userId, receiptId]); return true;
  };

  app.post(`${V}/admin/goods-receipts`, need('procurement:write'), ah(async (req, res) => {
    const b = parse(createZ, req.body, res); if (!b) return;
    const r = await tx(async c => {
      let proc = null; if (b.procurement_id) { proc = (await c.query(`SELECT id, order_id, vendor_id, status FROM order_procurement WHERE id=$1 FOR UPDATE`, [b.procurement_id])).rows[0]; if (!proc) return { code: 400, error: 'unknown_procurement' }; if (proc.status === 'cancelled') return { code: 409, error: 'procurement_cancelled' }; }
      const vendorId = b.vendor_id ?? proc?.vendor_id ?? null; if (vendorId && !(await c.query('SELECT 1 FROM vendors WHERE id=$1', [vendorId])).rowCount) return { code: 400, error: 'unknown_vendor' };
      const on = b.received_on ?? today(); if (on > today()) return { code: 400, error: 'future_date' };
      const skus = [...new Set(b.lines.map(l => l.sku).filter(Boolean))], prods = new Map((await c.query(`SELECT sku, name FROM products WHERE sku=ANY($1::text[]) AND kind='product'`, [skus])).rows.map(p => [p.sku, p.name]));
      const unknown = skus.find(s => !prods.has(s)); if (unknown) return { code: 400, error: 'unknown_sku', detail: unknown };
      const number = `SRTS-GRN-${on.slice(0, 4)}-${await nextNo(c, 'grn-' + on.slice(0, 4), 5)}`;
      const id = (await c.query(`INSERT INTO goods_receipts(number,vendor_id,procurement_id,order_id,delivery_note,received_on,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [number, vendorId, proc?.id ?? null, proc?.order_id ?? null, b.delivery_note ?? null, on, b.note ?? null, req.user.id])).rows[0].id;
      const warnings = [], exp = proc ? (await expected(c, [proc.id])).get(proc.id) : null, add = new Map();
      for (const l of b.lines) {
        await c.query(`INSERT INTO goods_receipt_lines(receipt_id,sku,description,qty_accepted,qty_rejected,serial_numbers,note) VALUES($1,$2,$3,$4,$5,$6,$7)`, [id, l.sku ?? null, (l.description ?? prods.get(l.sku)).slice(0, 200), l.qty_accepted, l.qty_rejected, l.serial_numbers ?? null, l.note ?? null]);
        if (l.sku) add.set(l.sku, (add.get(l.sku) || 0) + l.qty_accepted);
        if (l.sku && l.qty_accepted > 0) await move(c, { sku: l.sku, delta: l.qty_accepted, reason: 'receipt', note: `GRN ${number}${b.delivery_note ? ' (' + b.delivery_note + ')' : ''}`, userId: req.user.id, receiptId: id, orderId: proc?.order_id });
      }
      if (exp) for (const [sku, q] of add) { const e = exp.get(sku); if (!e || e.ordered === 0) warnings.push({ sku, type: 'unexpected' }); else if (e.accepted + q > e.ordered) warnings.push({ sku, type: 'over', ordered: e.ordered, received_total: e.accepted + q }); }
      if (proc && b.mark_procurement_received && proc.status !== 'received') await c.query(`UPDATE order_procurement SET status='received', received_on=COALESCE(received_on,$2), actual_dispatch_date=COALESCE(actual_dispatch_date,received_on,$2), updated_at=now() WHERE id=$1`, [proc.id, on]);
      await audit(c, req.user.id, 'goods_receipt.create', 'goods_receipt', id, { number, lines: b.lines.length, procurement: proc?.id ?? null, marked_received: !!(proc && b.mark_procurement_received) });
      return { code: 201, body: { id, number, warnings } };
    });
    r.code === 201 ? res.status(201).json(r.body) : fail(res, r.code, r.error, r.detail);
  }));

  // Void: for a receipt made in error. Takes the accepted quantities back out of stock (refused if that would go below zero) and keeps the record. The order's procurement status is not changed.
  app.post(`${V}/admin/goods-receipts/:id/void`, need('procurement:write'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const b = parse(z.object({ reason: z.string().trim().min(3).max(500) }).strict(), req.body, res); if (!b) return;
    const r = await tx(async c => {
      const g = (await c.query('SELECT id, number, status, order_id FROM goods_receipts WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!g) return { code: 404, error: 'not_found' }; if (g.status === 'voided') return { code: 409, error: 'already_voided' };
      const take = (await c.query(`SELECT sku, sum(qty_accepted)::int n FROM goods_receipt_lines WHERE receipt_id=$1 AND sku IS NOT NULL AND qty_accepted>0 GROUP BY sku ORDER BY sku`, [g.id])).rows;
      for (const t of take) if (!(await move(c, { sku: t.sku, delta: -t.n, reason: 'adjustment', note: `Void GRN ${g.number}: ${b.reason}`.slice(0, 500), userId: req.user.id, receiptId: g.id, orderId: g.order_id }))) return { code: 409, error: 'insufficient_stock', detail: t.sku };
      await c.query(`UPDATE goods_receipts SET status='voided', void_reason=$2, voided_at=now(), voided_by=$3 WHERE id=$1`, [g.id, b.reason, req.user.id]);
      await audit(c, req.user.id, 'goods_receipt.void', 'goods_receipt', g.id, { number: g.number }); return { code: 200 };
    });
    r.code === 200 ? res.json({ ok: true }) : fail(res, r.code, r.error, r.detail);
  }));
}
