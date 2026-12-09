// Live catalogue overlay. The page ships with an embedded copy of the catalogue so it works instantly and offline from the API;
// this script then reads the same products from the server (GET /api/v1/catalogue) and applies what staff maintain there:
// the indicative list price (or "quote only"), availability, warranty text and minimum order quantity. If the request fails, or a product is not in the
// response, the embedded values stay exactly as they were. Nothing else (names, sections, specifications) of an embedded product is replaced.
// Products staff add in the admin console that the embedded copy does not know are added to the list from the server's own fields only (nothing is invented).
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
      if (typeof ALL === 'object' && typeof byId === 'object') for (const l of live.values()) { // new products staff added: shown as ordinary cards
        if (l.kind !== 'product' || byId[l.sku] || !l.name || !l.section) continue;
        const gst = Number(l.gst_bps) / 10000, p = l.list_price_paise == null ? 0 : Math.round(Number(l.list_price_paise)) / 100;
        const x = { id: String(l.sku), sec: String(l.section), br: l.brand || 'Other', m: l.model || '', n: String(l.name), d: l.description || '', hsn: l.hsn_sac || '', gst: Number.isFinite(gst) ? gst : 0.18, p: Number.isFinite(p) ? p : 0, pb: p ? NOTE : '', av: l.availability || '', w: l.warranty || '', mq: Math.max(1, Math.floor(Number(l.min_order_qty) || 1)) };
        P.push(x); ALL.push(x); byId[x.id] = x; changed = true;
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
