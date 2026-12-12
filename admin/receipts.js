'use strict';
// Staff screen for goods receipts (GRN): what physically arrived from a supplier. Loaded after admin.js; reuses api, esc, when, toast, openDlg, go, TABS, ROLE_TABS and VIEWS.
// Flexible on purpose: with or without an order, partial, over or short, accepted and rejected quantities, catalogue or free-text items. The server enforces every permission and rule.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  const canWrite = () => ['order_manager', 'super_admin'].includes(me.role), pl = s => String(s || '').replace(/_/g, ' ');
  const ERR = { unknown_sku: 'That SKU is not in the catalogue. Pick one from the list, or leave the SKU blank and describe the item.', unknown_procurement: 'That order purchase was not found.', procurement_cancelled: 'That purchase was cancelled.', unknown_vendor: 'That supplier was not found.', future_date: 'The received date cannot be in the future.',
    insufficient_stock: 'Voiding would take stock below zero because some of it has already been issued. Adjust stock first.', already_voided: 'This receipt is already voided.', validation_error: 'Check the quantities and that each line has a SKU or a description.' };
  const bad = e => toast((ERR[e.message] || e.message) + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : ''));
  Object.assign(TABS, { receipts: 'Goods receipts' });
  for (const r of ['super_admin', 'order_manager', 'finance_manager', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'receipts'])];
  const nv = typeof me !== 'undefined' && me && $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('receipts') && !nv.querySelector('[data-tab="receipts"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="receipts">Goods receipts</button>');
  const filter = { status: '', q: '' };
  VIEWS.receipts = async () => {
    const qs = new URLSearchParams(); if (filter.status) qs.set('status', filter.status); if (filter.q) qs.set('q', filter.q);
    const r = await api('GET', '/admin/goods-receipts' + (qs.toString() ? '?' + qs : ''));
    $('#view').innerHTML = `<div class="row"><h2>Goods receipts</h2>${canWrite() ? '<button class="btn s" type="button" data-gr="new">New goods receipt</button>' : ''}</div>
      <p class="muted">Record what actually arrived from a supplier. It can be against an order's purchase or on its own (a stock purchase), partial or more than ordered. Items you accept are added to stock; rejected ones are recorded but not added. A mistaken receipt is voided, not deleted.</p>
      <div class="form row"><label>Status<select id="gr-fs"><option value="">All</option><option value="posted"${filter.status === 'posted' ? ' selected' : ''}>Posted</option><option value="voided"${filter.status === 'voided' ? ' selected' : ''}>Voided</option></select></label>
      <label>Search<input id="gr-fq" maxlength="80" value="${esc(filter.q)}" placeholder="Number, delivery note, PO, SKU"></label><button class="btn s o" type="button" data-gr="filter">Search</button></div>
      <div class="glass panel tw"><table><tr><th>Number</th><th>Received</th><th>Supplier</th><th>Against</th><th>Accepted</th><th>Rejected</th><th>Status</th><th></th></tr>${r.items.map(x => `<tr><td>${esc(x.number)}</td><td>${esc(x.received_on)}</td><td>${esc(x.vendor_name || '–')}</td>
        <td>${x.quotation_number ? esc(x.quotation_number) + (x.po_reference ? '<br><span class="muted">PO ' + esc(x.po_reference) + '</span>' : '') : '<span class="muted">Stock purchase</span>'}${x.delivery_note ? '<br><span class="muted">Note ' + esc(x.delivery_note) + '</span>' : ''}</td><td>${x.accepted}</td><td>${x.rejected || '–'}</td>
        <td><span class="pill ${x.status === 'voided' ? 'no' : ''}">${esc(x.status)}</span></td><td><button class="btn s o" type="button" data-gr="view" data-id="${esc(x.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted">No goods receipts yet.</td></tr>'}</table></div>`;
  };
  const lineRow = (l = {}) => `<div class="gr-line"><input class="gr-sku" list="gr-skus" maxlength="40" placeholder="SKU" aria-label="SKU" value="${esc(l.sku || '')}"><input class="gr-desc" maxlength="200" placeholder="Description (if not in catalogue)" aria-label="Description" value="${esc(l.description || '')}">
    <input class="gr-ok" type="number" min="0" max="1000000" step="1" placeholder="0" aria-label="Accepted quantity" value="${l.ok ?? ''}"><input class="gr-rej" type="number" min="0" max="1000000" step="1" placeholder="0" aria-label="Rejected quantity" value="${l.rej ?? ''}">
    <input class="gr-ser" maxlength="2000" placeholder="Serial numbers (optional)" aria-label="Serial numbers" value="${esc(l.ser || '')}"><button type="button" class="btn s o" data-gr="rm" aria-label="Remove line">×</button></div>`;
  async function newDialog() {
    const F = await api('GET', '/admin/goods-receipts/form'), d = $('#dlg');
    d.innerHTML = `<h3>New goods receipt</h3><datalist id="gr-skus">${F.products.map(p => `<option value="${esc(p.sku)}">${esc([p.brand, p.name].filter(Boolean).join(' '))}</option>`).join('')}</datalist>
      <form id="gr-f" class="form gr-form"><label class="gr-wide">Against<select id="gr-p"><option value="">No order (stock purchase or other)</option>${F.procurements.map(p => `<option value="${esc(p.id)}">${esc(p.quotation_number)} · ${esc(p.vendor_name || 'no supplier')} · ${esc(p.po_reference ? 'PO ' + p.po_reference : 'no PO number')} · ${esc(pl(p.status))}</option>`).join('')}</select></label>
      <p class="muted" id="gr-hint"></p>
      <label>Supplier<select id="gr-v"><option value="">Not recorded</option>${F.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></label>
      <div class="row"><label>Supplier delivery note / invoice number<input id="gr-dn" maxlength="120"></label><label>Received on<input id="gr-d" type="date" value="${esc(F.today)}" max="${esc(F.today)}" required></label></div>
      <div class="gr-head"><span>SKU</span><span>Description</span><span>Accepted</span><span>Rejected</span><span>Serial numbers</span><span></span></div><div id="gr-lines">${lineRow()}</div>
      <div class="row"><button type="button" class="btn s o" data-gr="addline">Add line</button></div>
      <label class="gr-wide">Note<textarea id="gr-n" maxlength="1000" rows="2"></textarea></label>
      <label class="row" id="gr-mk-l" hidden><input type="checkbox" id="gr-mk"> Mark this order's purchase as received</label>
      <div class="row"><button class="btn" type="submit">Record receipt</button><button class="btn o" type="button" data-gr="close">Cancel</button></div></form>`;
    openDlg(d);
    const lines = d.querySelector('#gr-lines'), sel = d.querySelector('#gr-p');
    sel.onchange = () => { const p = F.procurements.find(x => x.id === sel.value); d.querySelector('#gr-mk-l').hidden = !p; d.querySelector('#gr-mk').checked = !!p;
      if (!p) { d.querySelector('#gr-hint').textContent = ''; return; }
      if (p.vendor_id) d.querySelector('#gr-v').value = p.vendor_id;
      lines.innerHTML = (p.items.length ? p.items : [{}]).map(i => lineRow({ sku: i.sku, ok: i.sku ? Math.max((i.ordered || 0) - (i.accepted || 0), 0) : '' })).join('');
      d.querySelector('#gr-hint').textContent = p.items.length ? 'On the order: ' + p.items.map(i => `${i.ordered} × ${i.sku}${i.accepted ? ` (${i.accepted} already received)` : ''}`).join(', ') + '. Change the quantities to what actually arrived; you can add other items or leave a line out.' : 'This order has no catalogue products listed. Add the lines that arrived.'; };
    d.querySelector('#gr-f').onsubmit = async ev => { ev.preventDefault(); const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true;
      // A line with no quantity did not arrive, so it is left out (that is how a pre-filled line is dropped).
      const out = []; for (const r of lines.querySelectorAll('.gr-line')) { const sku = r.querySelector('.gr-sku').value.trim(), desc = r.querySelector('.gr-desc').value.trim(), ok = Number(r.querySelector('.gr-ok').value || 0), rej = Number(r.querySelector('.gr-rej').value || 0), ser = r.querySelector('.gr-ser').value.trim();
        if (!ok && !rej) continue; const l = { qty_accepted: ok, qty_rejected: rej }; if (sku) l.sku = sku; if (desc) l.description = desc; if (ser) l.serial_numbers = ser; out.push(l); }
      if (!out.length) { toast('Add at least one line with a quantity.'); btn.disabled = false; return; }
      const body = { received_on: d.querySelector('#gr-d').value, lines: out }; const p = sel.value, v = d.querySelector('#gr-v').value, dn = d.querySelector('#gr-dn').value.trim(), n = d.querySelector('#gr-n').value.trim();
      if (p) { body.procurement_id = p; body.mark_procurement_received = d.querySelector('#gr-mk').checked; } if (v) body.vendor_id = v; if (dn) body.delivery_note = dn; if (n) body.note = n;
      try { const r = await api('POST', '/admin/goods-receipts', body); d.close(); const w = r.warnings || []; toast(`Receipt ${r.number} recorded.` + (w.length ? ' Check: ' + w.map(x => x.type === 'over' ? `${x.sku} more than ordered (${x.received_total} of ${x.ordered})` : `${x.sku} was not on the order`).join('; ') : '')); await VIEWS.receipts(); }
      catch (er) { bad(er); btn.disabled = false; } };
  }
  async function viewDialog(id) {
    const g = await api('GET', '/admin/goods-receipts/' + encodeURIComponent(id)), d = $('#dlg');
    d.innerHTML = `<h3>${esc(g.number)} <span class="pill ${g.status === 'voided' ? 'no' : ''}">${esc(g.status)}</span></h3>
      <p class="muted">Received ${esc(g.received_on)}${g.vendor_name ? ' from ' + esc(g.vendor_name) : ''}${g.quotation_number ? ' · order ' + esc(g.quotation_number) : ' · stock purchase'}${g.po_reference ? ' · PO ' + esc(g.po_reference) : ''}${g.delivery_note ? ' · delivery note ' + esc(g.delivery_note) : ''}${g.created_by_name ? ' · by ' + esc(g.created_by_name) : ''}</p>${g.note ? `<p>${esc(g.note)}</p>` : ''}
      <div class="tw"><table><tr><th>SKU / item</th><th>Accepted</th><th>Rejected</th><th>Serial numbers</th></tr>${g.lines.map(l => `<tr><td>${l.sku ? esc(l.sku) + '<br><span class="muted">' + esc(l.description) + '</span>' : esc(l.description) + '<br><span class="muted">not in catalogue, no stock change</span>'}</td><td>${l.qty_accepted}</td><td>${l.qty_rejected || '–'}</td><td>${esc(l.serial_numbers || '–')}</td></tr>`).join('')}</table></div>
      ${g.stock_movements.length ? `<p class="muted">Stock: ${g.stock_movements.map(m => `${esc(m.sku)} ${m.delta > 0 ? '+' : ''}${m.delta} (now ${m.balance_after})`).join(', ')}</p>` : ''}
      ${g.status === 'posted' && canWrite() ? '<label>Void this receipt (it was recorded in error)<input id="gr-vr" maxlength="500" placeholder="Reason (required)"></label><div class="row"><button class="btn o" type="button" data-gr="void" data-id="' + esc(g.id) + '">Void receipt</button><button class="btn" type="button" data-gr="close">Close</button></div>' : '<div class="row"><button class="btn" type="button" data-gr="close">Close</button></div>'}`;
    openDlg(d);
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-gr]'); if (!b) return; const k = b.dataset.gr, d = $('#dlg');
    try {
      if (k === 'new') await newDialog(); else if (k === 'view') await viewDialog(b.dataset.id); else if (k === 'close') d.close();
      else if (k === 'addline') d.querySelector('#gr-lines').insertAdjacentHTML('beforeend', lineRow());
      else if (k === 'rm') { const ls = d.querySelectorAll('.gr-line'); if (ls.length > 1) b.closest('.gr-line').remove(); else b.closest('.gr-line').querySelectorAll('input').forEach(i => { i.value = ''; }); }
      else if (k === 'filter') { filter.status = $('#gr-fs').value; filter.q = $('#gr-fq').value.trim(); await VIEWS.receipts(); }
      else if (k === 'void') { const reason = d.querySelector('#gr-vr').value.trim(); if (reason.length < 3) { toast('Please give a reason.'); return; } b.disabled = true; try { await api('POST', `/admin/goods-receipts/${encodeURIComponent(b.dataset.id)}/void`, { reason }); d.close(); toast('Receipt voided and stock taken back.'); await VIEWS.receipts(); } catch (er) { b.disabled = false; throw er; } }
    } catch (er) { bad(er); }
  });
})();
