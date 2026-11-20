'use strict';
// Staff screen for the vendor and distributor register. Loaded after admin.js; it reuses api, esc, when, toast, openDlg, go, TABS, ROLE_TABS and VIEWS and only adds a tab.
// The server enforces every permission (vendor:read / vendor:write); the tab lists below are a convenience.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  const tp = s => `<span class="pill ${esc(String(s).toLowerCase())}">${esc(String(s).toLowerCase())}</span>`;
  const ERR = { duplicate_gstin: 'Another vendor already uses this GSTIN.', forbidden: 'Your role cannot do this.', not_found: 'That record no longer exists.' };
  const bad = e => toast(ERR[e.message] || e.message + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : ''));
  const canWrite = () => ['product_manager', 'super_admin'].includes(me.role);
  Object.assign(TABS, { vendors: 'Vendors' });
  for (const r of ['super_admin', 'product_manager', 'sales_manager', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'vendors'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('vendors') && !nv.querySelector('[data-tab="vendors"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="vendors">Vendors</button>'); }

  const form = (v = {}) => `<div class="form">
    <label>Name<input id="vn" maxlength="200" value="${esc(v.name || '')}"></label>
    <label>Type<select id="vk"><option value="vendor" ${v.kind === 'vendor' ? 'selected' : ''}>Vendor</option><option value="distributor" ${v.kind === 'distributor' ? 'selected' : ''}>Distributor</option></select></label>
    <label>Status<select id="vs">${['pending', 'active', 'inactive'].map(s => `<option value="${s}" ${(v.status || 'pending') === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label>Contact name<input id="vc" maxlength="200" value="${esc(v.contact_name || '')}"></label>
    <label>Email<input id="ve" type="email" maxlength="254" value="${esc(v.email || '')}"></label>
    <label>Phone<input id="vp" maxlength="30" value="${esc(v.phone || '')}"></label>
    <label>GSTIN<input id="vg" maxlength="15" value="${esc(v.gstin || '')}"></label>
    <label>City<input id="vcity" maxlength="100" value="${esc(v.city || '')}"></label>
    <label>State<input id="vst" maxlength="100" value="${esc(v.state || '')}"></label></div>
    <label class="mt-12">Notes<textarea id="vnotes" rows="3" maxlength="2000">${esc(v.notes || '')}</textarea></label>`;
  const read = () => { const g = id => document.getElementById(id).value.trim(), o = { name: g('vn'), kind: g('vk'), status: g('vs') };
    for (const [k, id] of [['contact_name', 'vc'], ['email', 've'], ['phone', 'vp'], ['gstin', 'vg'], ['city', 'vcity'], ['state', 'vst'], ['notes', 'vnotes']]) { const x = g(id); if (x) o[k] = x; }
    return o; };

  VIEWS.vendors = async () => {
    const kind = window.__vKind || '', status = window.__vStatus || '';
    const { items } = await api('GET', `/admin/vendors?kind=${encodeURIComponent(kind)}&status=${encodeURIComponent(status)}`);
    $('#view').innerHTML = `<h2>Vendors &amp; distributors</h2><div class="glass panel"><div class="form">
      <label>Type<select id="vf-k"><option value="">All</option><option value="vendor" ${kind === 'vendor' ? 'selected' : ''}>Vendors</option><option value="distributor" ${kind === 'distributor' ? 'selected' : ''}>Distributors</option></select></label>
      <label>Status<select id="vf-s"><option value="">All</option>${['pending', 'active', 'inactive'].map(s => `<option value="${s}" ${status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
      ${canWrite() ? '<div class="row mt-12"><button class="btn" data-vx="new">Add vendor</button></div>' : ''}</div>
      <div class="glass panel tw"><table><tr><th>Name</th><th>Type</th><th>Status</th><th>Contact</th><th>Items</th><th>Updated</th><th></th></tr>${items.map(v => `<tr><td>${esc(v.name)}<div class="muted">${esc([v.city, v.state].filter(Boolean).join(', '))}</div></td><td>${esc(v.kind)}</td><td>${tp(v.status)}</td><td>${esc(v.contact_name || '—')}<div class="muted">${esc(v.email || v.phone || '')}</div></td><td>${v.product_count}</td><td>${when(v.updated_at)}</td><td><button class="btn s o" data-vx="open" data-id="${esc(v.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No vendors yet.</td></tr>'}</table></div>`;
  };

  const detail = async id => {
    const v = await api('GET', '/admin/vendors/' + encodeURIComponent(id)), d = $('#dlg'), w = canWrite();
    d.innerHTML = `<h3>${esc(v.name)}</h3>${w ? form(v) + `<div class="row mt-12"><button class="btn" data-vx="save" data-id="${esc(v.id)}">Save changes</button></div>` : `<p class="muted">${esc(v.kind)} · ${esc(v.status)} · ${esc(v.contact_name || '')} ${esc(v.email || '')} ${esc(v.phone || '')}</p>${v.notes ? `<p>${esc(v.notes)}</p>` : ''}`}
      <h3 class="mt-20">Items supplied</h3><div class="tw"><table><tr><th>SKU</th><th>Product</th><th>Lead time (days)</th><th>Note</th><th></th></tr>${v.products.map(p => `<tr><td>${esc(p.sku)}</td><td>${esc(p.name)}</td><td>${p.lead_time_days ?? '—'}</td><td>${esc(p.note || '')}</td><td>${w ? `<button class="btn s o" data-vx="rm" data-id="${esc(v.id)}" data-sku="${esc(p.sku)}">Remove</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No items linked yet.</td></tr>'}</table></div>
      ${w ? `<div class="form mt-12"><label>SKU<input id="vsku" maxlength="40"></label><label>Lead time (days)<input id="vlt" type="number" min="0" max="365"></label></div><div class="row mt-12"><button class="btn o" data-vx="add" data-id="${esc(v.id)}">Link item</button></div>` : ''}
      <div class="row mt-16"><button class="btn o" data-close>Close</button></div>`;
    if (!d.open) openDlg(d);
  };

  document.addEventListener('change', e => { if (e.target.id === 'vf-k') { window.__vKind = e.target.value; go('vendors'); } if (e.target.id === 'vf-s') { window.__vStatus = e.target.value; go('vendors'); } });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-vx]'); if (!b) return; const x = b.dataset.vx, id = b.dataset.id; b.disabled = true;
    try {
      if (x === 'new') { const d = $('#dlg'); d.innerHTML = `<h3>Add vendor or distributor</h3>${form()}<div class="row mt-16"><button class="btn" data-vx="create">Create</button><button class="btn o" data-close>Cancel</button></div>`; openDlg(d); }
      else if (x === 'create') { const o = read(); if (o.name.length < 2) { toast('Please enter a name.'); } else { await api('POST', '/admin/vendors', o); $('#dlg').close(); toast('Vendor added.'); go('vendors'); } }
      else if (x === 'open') await detail(id);
      else if (x === 'save') { const o = read(); if (o.name.length < 2) toast('Please enter a name.'); else { for (const k of ['contact_name', 'email', 'phone', 'gstin', 'city', 'state', 'notes']) if (!(k in o)) o[k] = null; await api('PATCH', '/admin/vendors/' + encodeURIComponent(id), o); toast('Saved.'); await detail(id); go('vendors'); } }
      else if (x === 'add') { const sku = document.getElementById('vsku').value.trim(), lt = document.getElementById('vlt').value; if (!sku) toast('Enter a SKU.'); else { await api('PUT', `/admin/vendors/${encodeURIComponent(id)}/products/${encodeURIComponent(sku)}`, lt === '' ? {} : { lead_time_days: parseInt(lt, 10) }); await detail(id); } }
      else if (x === 'rm') { await api('DELETE', `/admin/vendors/${encodeURIComponent(id)}/products/${encodeURIComponent(b.dataset.sku)}`); await detail(id); }
    } catch (er) { bad(er); } finally { b.disabled = false; }
  });
})();
