'use strict';
// Staff screen for stock on hand. Loaded after admin.js; it reuses api, esc, when, toast, openDlg, go, TABS, ROLE_TABS and VIEWS.
// The server enforces every permission (procurement:read / procurement:write); the lists below are a convenience. Stock is informational and never blocks an order.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  const canWrite = () => ['order_manager', 'super_admin'].includes(me.role), pl = s => String(s).replace(/_/g, ' ');
  const ERR = { insufficient_stock: 'Not enough stock: this would take it below zero.', unknown_order: 'That order was not found.' };
  const bad = e => toast(ERR[e.message] || e.message + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : ''));
  Object.assign(TABS, { stock: 'Stock' });
  for (const r of ['super_admin', 'order_manager', 'finance_manager', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'stock'])];
  const nv = typeof me !== 'undefined' && me && $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('stock') && !nv.querySelector('[data-tab="stock"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="stock">Stock</button>');
  let lowOnly = false;
  VIEWS.stock = async () => {
    const r = await paged('/admin/stock' + (lowOnly ? '?low=1' : ''), 'admin-stock'), wr = canWrite();
    $('#view').innerHTML = `<div class="row"><h2>Stock</h2><label class="row"><input type="checkbox" id="st-low"${lowOnly ? ' checked' : ''}> Low stock only</label></div>
      <p class="muted">Stock on hand is kept for your own planning. It is not shown to customers and does not stop a quotation or an order. "On open orders" counts units on orders that are not cancelled or dispatched and have no stock issue recorded against them; issue stock with the order selected to release them. ${r.short_count ? `<strong>${r.short_count} product${r.short_count === 1 ? ' has' : 's have'} more on open orders than on hand.</strong> ` : ''}${r.low_count ? `<strong>${r.low_count} product${r.low_count === 1 ? ' is' : 's are'} at or below the reorder level.</strong>` : ''}</p>
      <div class="glass panel tw"><table><tr><th>SKU</th><th>Product</th><th>On hand</th><th>On open orders</th><th>Available</th><th>Reorder at</th><th>Status</th><th></th></tr>${r.items.map(x => `<tr><td>${esc(x.sku)}</td><td>${esc([x.brand, x.name].filter(Boolean).join(' '))}</td><td>${x.on_hand}</td><td>${x.committed || '–'}</td><td>${x.short ? `<span class="pill overdue">${x.available}</span>` : x.available}</td><td>${x.reorder_level || '–'}</td><td>${x.short ? '<span class="pill overdue">Short for orders</span> ' : ''}${x.low ? '<span class="pill overdue">Low</span>' : x.on_hand ? '<span class="pill paid">In stock</span>' : '<span class="muted">None</span>'}</td><td><div class="row">${wr ? `<button class="btn s o" data-st="receipt" data-sku="${esc(x.sku)}">Receive</button><button class="btn s o" data-st="issue" data-sku="${esc(x.sku)}">Issue</button><button class="btn s o" data-st="adjustment" data-sku="${esc(x.sku)}">Adjust</button><button class="btn s o" data-st="level" data-sku="${esc(x.sku)}" data-lv="${x.reorder_level}">Reorder level</button>` : ''}<button class="btn s g" data-st="history" data-sku="${esc(x.sku)}">History</button></div></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No products to show.</td></tr>'}</table></div>`;
    bindPaged(r, () => refreshPage('stock'));
  };
  document.addEventListener('change', e => { if (e.target.id === 'st-low') { lowOnly = e.target.checked; go('stock'); } });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-st][data-sku]'); if (!b) return; const d = $('#dlg'), sku = b.dataset.sku, k = b.dataset.st;
    try {
      if (k === 'history') {
        const r = await api('GET', '/admin/stock/' + encodeURIComponent(sku) + '/movements');
        d.innerHTML = `<h3>Stock history</h3><p class="muted">${esc(sku)}</p>${r.items.length ? `<div class="tw"><table><tr><th>When</th><th>Change</th><th>Balance</th><th>Reason</th><th>By</th></tr>${r.items.map(m => `<tr><td>${esc(when(m.created_at))}</td><td>${m.delta > 0 ? '+' : ''}${m.delta}</td><td>${m.balance_after}</td><td>${esc(pl(m.reason))}${m.note ? `<div class="muted">${esc(m.note)}</div>` : ''}</td><td>${esc(m.by || '')}</td></tr>`).join('')}</table></div>` : '<p class="muted">No movements yet.</p>'}<div class="row mt-16"><button class="btn o" data-close>Close</button></div>`; return openDlg(d);
      }
      const ords = k === 'issue' ? (await api('GET', '/admin/stock/' + encodeURIComponent(sku) + '/orders')).items : [];
      const title = { receipt: 'Receive stock', issue: 'Issue stock', adjustment: 'Adjust stock', level: 'Reorder level' }[k];
      d.innerHTML = `<h3>${title}</h3><p class="muted">${esc(sku)}</p><form id="st-f">${k === 'level' ? `<label>Warn when on hand falls to (0 = no warning)<input name="lv" type="number" min="0" step="1" value="${esc(b.dataset.lv || 0)}" required></label>` : k === 'adjustment' ? '<label>Change (use a minus sign to reduce)<input name="delta" type="number" step="1" required></label><label>Reason (required)<input name="note" maxlength="500" required></label>' : `<label>Quantity<input name="qty" type="number" min="1" step="1" required></label>${k === 'issue' ? `<label>For order (optional)<select name="ord"><option value="">Not linked to an order</option>${ords.map(o => `<option value="${esc(o.id)}">${esc(o.quotation_number)} · ${esc(o.organisation || 'customer')} · ${o.qty} unit${o.qty === 1 ? '' : 's'}</option>`).join('')}</select></label>` : ''}<label>Note (optional)<input name="note" maxlength="500"></label>`}<div class="row mt-12"><button class="btn">Save</button><button class="btn o" type="button" data-close>Cancel</button></div></form>`;
      openDlg(d);
      d.querySelector('#st-f').onsubmit = async ev => { ev.preventDefault(); const f = ev.target; f.querySelector('button').disabled = true;
        try {
          if (k === 'level') await api('PATCH', '/admin/stock/' + encodeURIComponent(sku), { reorder_level: Number(f.lv.value) });
          else { const body = { reason: k }; if (k === 'adjustment') body.delta = Number(f.delta.value); else { body.qty = Number(f.qty.value); if (f.ord && f.ord.value) body.order_id = f.ord.value; } if (f.note.value.trim()) body.note = f.note.value.trim(); await api('POST', '/admin/stock/' + encodeURIComponent(sku) + '/movements', body); }
          d.close(); toast('Stock updated'); await VIEWS.stock();
        } catch (er) { bad(er); f.querySelector('button').disabled = false; } };
    } catch (er) { bad(er); }
  });
  const ov0 = VIEWS.overview; VIEWS.overview = async () => { await ov0(); if (!(ROLE_TABS[me.role] || []).includes('stock')) return; try { const s = await api('GET', '/admin/stats'), g = document.querySelector('#view .grid.ov'); if (g && s.stock_low > 0) g.insertAdjacentHTML('beforeend', `<div class="glass tile"><b>${s.stock_low}</b><span>Products low on stock</span></div>`); } catch { /* the tile is optional */ } };
})();
