// Live catalogue overlay. The page ships with an embedded copy of the catalogue so it works instantly and offline from the API;
// this script then reads the same products from the server (GET /api/v1/catalogue) and applies what staff maintain there:
// the indicative list price (or "quote only"), availability, warranty text and minimum order quantity. If the request fails, or a product is not in the
// response, the embedded values stay exactly as they were. Nothing else (names, sections, specifications) is replaced.
(() => {
  if (typeof P === 'undefined' || typeof drawList !== 'function') return;
  const NOTE = 'Indicative list price maintained by Sri Ranga Tech Solutions; the confirmed price is stated on your quotation.';
  const counts = () => { // the category chips and the headline figure are drawn once at start-up, outside init()
    for (const b of document.querySelectorAll('#chips button[data-c]')) { const n = b.querySelector('span'); if (n) n.textContent = b.dataset.c ? P.filter(x => x.sec === b.dataset.c).length : P.length; }
    const st = document.querySelector('#stats .stat b'); if (st && /^\d+$/.test(st.textContent)) st.textContent = P.length;
  };
  const redraw = () => { try { init(); } catch { drawList(); } counts(); if (typeof drawCart === 'function' && typeof cart === 'object' && Object.keys(cart).length) drawCart(); };
  (async () => {
    let changed = false;
    try { // products staff withdrew are no longer listed (they stay known to saved baskets, which only read them by id)
      const r = await fetch('/api/v1/catalogue-withdrawn', { headers: { accept: 'application/json' } });
      if (r.ok) { const gone = new Set(((await r.json()).skus || []).map(String)); for (let i = P.length - 1; i >= 0; i--) if (gone.has(P[i].id)) { P.splice(i, 1); changed = true; } }
    } catch { /* keep listing everything */ }
    try {
      const live = new Map();
      for (let o = 0; o < 1000; o += 50) {
        const r = await fetch('/api/v1/catalogue?limit=50&offset=' + o, { headers: { accept: 'application/json' } });
        if (!r.ok) break;
        const items = (await r.json()).items || [];
        for (const it of items) live.set(it.sku, it);
        if (items.length < 50) break;
      }
      for (const x of P) {
        const l = live.get(x.id); if (!l) continue;
        const p = l.list_price_paise == null ? 0 : Math.round(Number(l.list_price_paise)) / 100;
        if (Number.isFinite(p) && (x.p || 0) !== p) { x.p = p; x.pb = p ? NOTE : ''; changed = true; }
        if (l.availability && x.av !== l.availability) { x.av = l.availability; changed = true; }
        if (l.warranty && x.w !== l.warranty) { x.w = l.warranty; changed = true; }
        const mq = Math.max(1, Math.floor(Number(l.min_order_qty) || 1)); if ((x.mq || 1) !== mq) { x.mq = mq; changed = true; } // minimum order quantity: used when adding to the list
      }
    } catch { /* keep the embedded values */ }
    if (changed) redraw();
  })();
})();
