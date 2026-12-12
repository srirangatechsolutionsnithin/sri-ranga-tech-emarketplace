'use strict';
// Staff "Supplier prices" tab: what we paid each supplier for a supplier SKU over time, from recorded procurement costs. Internal only (procurement:read);
// the server enforces it, the tab list is a convenience. Loaded after admin.js; reuses api, esc, when, inr, TABS, ROLE_TABS, VIEWS.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  Object.assign(TABS, { pricehistory: 'Supplier prices' });
  for (const r of ['super_admin', 'order_manager', 'finance_manager', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'pricehistory'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('pricehistory') && !nv.querySelector('[data-tab="pricehistory"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="pricehistory">Supplier prices</button>'); }
  const delta = g => g.change_paise === null ? '<span class="muted">first record</span>' : g.change_paise === 0 ? 'no change' : `${g.change_paise > 0 ? 'up' : 'down'} ${esc(inr(Math.abs(g.change_paise)))}`;
  VIEWS.pricehistory = async () => {
    const q = window.__phQ || '', { items } = await api('GET', `/admin/procurement-price-history?q=${encodeURIComponent(q)}`);
    $('#view').innerHTML = `<h2>Supplier prices</h2><p class="muted">What we paid each supplier for a supplier SKU, from the purchase costs recorded on procurement. Internal: never shown to customers. Cancelled records are left out.</p>
      <div class="glass panel"><div class="form"><label>Supplier SKU contains<input id="ph-q" maxlength="120" value="${esc(q)}"></label><div class="row"><button class="btn s" id="ph-go" type="button">Search</button></div></div></div>
      ${items.map(g => `<div class="glass panel tw mt-16"><h3>${esc(g.vendor_name)} · ${esc(g.supplier_sku)}</h3><dl class="stat-strip"><div><dt>Latest</dt><dd>${esc(inr(g.latest_paise))}<small>${delta(g)}</small></dd></div><div><dt>Lowest</dt><dd>${esc(inr(g.min_paise))}</dd></div><div><dt>Highest</dt><dd>${esc(inr(g.max_paise))}</dd></div><div><dt>Records</dt><dd>${g.count}</dd></div></dl>
        <table><thead><tr><th scope="col">Date</th><th scope="col">Cost</th><th scope="col">PO reference</th><th scope="col">Status</th></tr></thead><tbody>${g.entries.map(e => `<tr><td>${esc(when(e.at))}</td><td>${esc(inr(e.cost_paise))}</td><td>${esc(e.po_reference || '')}</td><td>${esc(String(e.status).replace(/_/g, ' '))}</td></tr>`).join('')}</tbody></table></div>`).join('') || '<div class="glass panel mt-16"><p class="muted">No recorded purchase costs match.</p></div>'}`;
    $('#ph-go').addEventListener('click', () => { window.__phQ = $('#ph-q').value.trim(); VIEWS.pricehistory(); });
  };
})();
