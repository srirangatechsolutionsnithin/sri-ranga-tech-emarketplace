// Live catalogue overlay. The page ships with an embedded copy of the catalogue so it works instantly and offline from the API;
// this script then reads the same products from the server (GET /api/v1/catalogue) and applies what staff maintain there:
// the indicative list price (or "quote only"), availability and warranty text. If the request fails, or a product is not in the
// response, the embedded values stay exactly as they were. Nothing else (names, sections, specifications) is replaced.
(() => {
  if (typeof P === 'undefined' || typeof drawList !== 'function') return;
  const NOTE = 'Indicative list price maintained by Sri Ranga Tech Solutions; the confirmed price is stated on your quotation.';
  (async () => {
    try {
      const live = new Map();
      for (let o = 0; o < 1000; o += 50) {
        const r = await fetch('/api/v1/catalogue?limit=50&offset=' + o, { headers: { accept: 'application/json' } });
        if (!r.ok) return;
        const items = (await r.json()).items || [];
        for (const it of items) live.set(it.sku, it);
        if (items.length < 50) break;
      }
      if (!live.size) return;
      let changed = false;
      for (const x of P) {
        const l = live.get(x.id); if (!l) continue;
        const p = l.list_price_paise == null ? 0 : Math.round(Number(l.list_price_paise)) / 100;
        if (Number.isFinite(p) && (x.p || 0) !== p) { x.p = p; x.pb = p ? NOTE : ''; changed = true; }
        if (l.availability && x.av !== l.availability) { x.av = l.availability; changed = true; }
        if (l.warranty && x.w !== l.warranty) { x.w = l.warranty; changed = true; }
      }
      if (changed) { drawList(); if (typeof drawCart === 'function' && typeof cart === 'object' && Object.keys(cart).length) drawCart(); }
    } catch { /* keep the embedded catalogue */ }
  })();
})();
