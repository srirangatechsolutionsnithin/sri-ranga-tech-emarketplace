'use strict';
// Staff customer directory (read-only). Loaded after admin.js; adds one tab. The server enforces customer:read; the tab list is a convenience.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  const tp = s => `<span class="pill ${esc(String(s).toLowerCase())}">${esc(String(s).replace(/_/g, ' ').toLowerCase())}</span>`;
  Object.assign(TABS, { customers: 'Customers' });
  for (const r of ['super_admin', 'sales_manager', 'quotation_manager', 'support_engineer', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'customers'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('customers') && !nv.querySelector('[data-tab="customers"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="customers">Customers</button>'); }
  const PAGE = 50;
  const rows = items => items.map(c => `<tr><td>${esc(c.organisation || '—')}<div class="muted">${esc(c.full_name || '')}</div></td><td>${esc(c.email)}${c.email_verified ? '' : ' <span class="pill pending">unverified</span>'}<div class="muted">${esc(c.phone || '')}</div></td><td>${esc(c.gstin || '—')}${c.gst_status ? `<div>${tp(c.gst_status)}</div>` : ''}</td><td>${c.rfq_count}</td><td>${c.order_count}</td><td>${when(c.created_at)}</td><td><button class="btn s o" data-cx="open" data-id="${esc(c.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No customers found.</td></tr>';
  VIEWS.customers = async () => {
    const q = window.__cQ || '', off = window.__cOff || 0;
    const { items } = await api('GET', `/admin/customers?q=${encodeURIComponent(q)}&limit=${PAGE}&offset=${off}`);
    $('#view').innerHTML = `<h2>Customers</h2><div class="glass panel"><label>Search<input id="cq" placeholder="name, organisation, email or phone" value="${esc(q)}" maxlength="100"></label></div>
      <div class="glass panel tw"><table><tr><th>Organisation</th><th>Contact</th><th>GSTIN (masked)</th><th>RFQs</th><th>Orders</th><th>Joined</th><th></th></tr>${rows(items)}</table></div>
      <div class="row mt-12">${off ? '<button class="btn o s" data-cx="prev">Previous</button>' : ''}${items.length === PAGE ? '<button class="btn o s" data-cx="next">Next</button>' : ''}</div>`;
    const i = $('#cq'); if (window.__cFocus) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  let h; document.addEventListener('input', e => { if (e.target.id !== 'cq') return; clearTimeout(h); const v = e.target.value.trim(); h = setTimeout(() => { window.__cQ = v; window.__cOff = 0; window.__cFocus = true; go('customers'); }, 350); });
  const list = (title, arr, f) => `<h3 class="mt-16">${title}</h3>${arr.length ? `<ul>${arr.map(f).join('')}</ul>` : '<p class="muted">None.</p>'}`;
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-cx]'); if (!b) return; const x = b.dataset.cx;
    if (x === 'prev' || x === 'next') { window.__cOff = Math.max(0, (window.__cOff || 0) + (x === 'next' ? PAGE : -PAGE)); window.__cFocus = false; return go('customers'); }
    if (x !== 'open') return; b.disabled = true;
    try {
      const c = await api('GET', '/admin/customers/' + encodeURIComponent(b.dataset.id)), d = $('#dlg');
      d.innerHTML = `<h3>${esc(c.organisation || c.email)}</h3><p class="muted">${esc(c.full_name || '')} · ${esc(c.email)} ${c.email_verified ? '' : '(unverified)'} · ${esc(c.phone || 'no phone')} · joined ${when(c.created_at)}</p>
        <p>GSTIN: ${esc(c.gstin || '—')}<br>Billing: ${esc([c.billing_address, c.billing_pincode].filter(Boolean).join(', ') || '—')}</p>
        ${list('GST verification', c.verifications, v => `<li>${esc(v.gstin)} ${tp(v.verification_status)} ${esc(v.legal_name || '')}</li>`)}
        ${list('Recent RFQs', c.rfqs, r => `<li>${esc(r.number)} ${tp(r.status)} · ${when(r.created_at)}</li>`)}
        ${list('Recent orders', c.orders, o => `<li>${esc(String(o.id).slice(0, 8))} ${tp(o.status)} · ${inr(o.total_paise)} · ${when(o.created_at)}</li>`)}
        ${list('Support', c.tickets, t => `<li>${esc(t.number)} · ${esc(t.category)} · ${esc(t.subject)} ${tp(t.status)}</li>`)}
        <div class="row mt-16"><button class="btn o" data-close>Close</button></div>`; openDlg(d);
    } catch (er) { toast(er.message === 'forbidden' ? 'Your role cannot view this.' : er.message); } finally { b.disabled = false; }
  });
})();
