// Supplier price history (staff only): what we paid each supplier for a supplier SKU over time, from the purchase costs already recorded on procurement rows
// (order_procurement). Read-only, same permission as the procurement rows (procurement:read); cancelled rows and rows without a cost or supplier SKU are left out.
// Nothing here is customer-facing and no new data is stored.
export function mountPriceHistoryRoutes(app, { need, fail, parse, ah, z, V, pool }) {
  const q = z.object({ vendor_id: z.string().uuid().optional(), q: z.string().trim().max(120).optional() }).strict();
  app.get(`${V}/admin/procurement-price-history`, need('procurement:read'), ah(async (req, res) => {
    const f = parse(q, req.query, res); if (!f) return;
    const like = f.q ? '%' + f.q.replace(/[\\%_]/g, '\\$&') + '%' : null;
    const rows = (await pool.query(`SELECT p.vendor_id, v.name AS vendor_name, p.supplier_sku, p.purchase_cost_paise, p.created_at, p.po_reference, p.status
      FROM order_procurement p LEFT JOIN vendors v ON v.id=p.vendor_id
      WHERE p.purchase_cost_paise IS NOT NULL AND p.supplier_sku IS NOT NULL AND p.status<>'cancelled' AND ($1::uuid IS NULL OR p.vendor_id=$1) AND ($2::text IS NULL OR p.supplier_sku ILIKE $2)
      ORDER BY p.created_at DESC, p.id LIMIT 2000`, [f.vendor_id ?? null, like])).rows;
    const groups = new Map();
    for (const r of rows) {
      const key = `${r.vendor_id ?? ''}|${r.supplier_sku}`, g = groups.get(key) ?? { vendor_id: r.vendor_id, vendor_name: r.vendor_name ?? 'Unknown supplier', supplier_sku: r.supplier_sku, entries: [] };
      g.entries.push({ at: r.created_at, cost_paise: Number(r.purchase_cost_paise), po_reference: r.po_reference, status: r.status }); groups.set(key, g);
    }
    const items = [...groups.values()].slice(0, 200).map(g => { // entries are newest first
      const costs = g.entries.map(e => e.cost_paise), latest = costs[0], previous = costs.length > 1 ? costs[1] : null;
      return { ...g, entries: g.entries.slice(0, 20), count: costs.length, latest_paise: latest, previous_paise: previous, min_paise: Math.min(...costs), max_paise: Math.max(...costs), change_paise: previous === null ? null : latest - previous };
    });
    res.json({ items });
  }));
}
