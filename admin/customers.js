'use strict';
// Staff customer directory (read-only). Loaded after admin.js; adds one tab. The server enforces customer:read; the tab list is a convenience.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  const tp = s => `<span class="pill ${esc(String(s).toLowerCase())}">${esc(String(s).replace(/_/g, ' ').toLowerCase())}</span>`;
  Object.assign(TABS, { customers: 'Customers' });
  for (const r of ['super_admin', 'sales_manager', 'quotation_manager', 'support_engineer', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'customers'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('customers') && !nv.querySelector('[data-tab="customers"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="customers">Customers</button>'); }
  const SIZES = [10, 20, 50];
  let pageSize = 10;
  const rows = items => items.map(c => `<tr><td>${esc(c.organisation || '—')}<div class="muted">${esc(c.full_name || '')}</div></td><td>${esc(c.email)}${c.email_verified ? '' : ' <span class="pill pending">unverified</span>'}<div class="muted">${esc(c.phone || '')}</div></td><td>${esc(c.gstin || '—')}${c.gst_status ? `<div>${tp(c.gst_status)}</div>` : ''}</td><td>${c.rfq_count}</td><td>${c.order_count}</td><td>${when(c.created_at)}</td><td><button class="btn s o" data-cx="open" data-id="${esc(c.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No customers found.</td></tr>';
  VIEWS.customers = async () => {
    const q = window.__cQ || '', off = window.__cOff || 0, size = pageSize;
    const result = await api('GET', `/admin/customers?q=${encodeURIComponent(q)}&limit=${size + 1}&offset=${off}`), items = result.items.slice(0, size), hasNext = result.items.length > size;
    $('#view').innerHTML = `<h2>Customers</h2><div class="glass panel"><label>Search<input id="cq" placeholder="name, organisation, email or phone" value="${esc(q)}" maxlength="100"></label></div>
      <div class="glass panel tw"><table data-sr-server-page><tr><th>Organisation</th><th>Contact</th><th>GSTIN (masked)</th><th>RFQs</th><th>Orders</th><th>Joined</th><th></th></tr>${rows(items)}</table></div>
      <div class="sr-pages" aria-label="Customer pagination"><span role="status">${items.length ? (off + 1) + "–" + (off + items.length) : "No records"} · Page ${Math.floor(off / size) + 1}</span><div class="sr-pages-controls"><label class="sr-page-size">Rows per page <select id="cx-size" data-page-size data-ui="native" aria-label="Rows per page">${SIZES.map(n => `<option value="${n}"${n === size ? ' selected' : ''}>${n}</option>`).join('')}</select></label><button class="btn o s" type="button" data-cx="prev"${off ? '' : ' disabled'}>Previous</button><button class="btn o s" type="button" data-cx="next"${hasNext ? '' : ' disabled'}>Next</button></div></div>`;
    const i = $('#cq'); if (window.__cFocus) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  let h; document.addEventListener('input', e => { if (e.target.id !== 'cq') return; clearTimeout(h); const v = e.target.value.trim(); h = setTimeout(() => { window.__cQ = v; window.__cOff = 0; window.__cFocus = true; go('customers'); }, 350); });
  document.addEventListener('change', e => {
    if (e.target.id !== 'cx-size') return;
    const size = Number(e.target.value);
    if (!SIZES.includes(size) || size === pageSize) return;
    pageSize = size; window.__cOff = 0; window.__cFocus = false; go('customers');
  });
  const list = (title, arr, f) => `<section class="cd-sec"><h4>${title}<span class="cd-n">${arr.length}</span></h4>${arr.length ? `<ul class="cd-list">${arr.map(f).join('')}</ul>` : '<p class="muted">None yet.</p>'}</section>`;
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-cx]'); if (!b || b.disabled) return; const x = b.dataset.cx;
    if (x === 'prev' || x === 'next') { b.disabled = true; window.__cOff = Math.max(0, (window.__cOff || 0) + (x === 'next' ? pageSize : -pageSize)); window.__cFocus = false; return go('customers'); }
    if (x !== 'open') return; b.disabled = true;
    try {
      const c = await api('GET', '/admin/customers/' + encodeURIComponent(b.dataset.id)), d = $('#dlg');
      const nm = c.organisation || c.email, ini = String(nm).split(/[^A-Za-z0-9]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?', kv = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
      d.innerHTML = `<div class="cd-hd"><span class="cd-av" aria-hidden="true">${esc(ini)}</span><div class="cd-t"><h3>${esc(nm)}</h3><p class="muted">${esc(c.full_name || 'No contact name')}</p><p class="cd-chips"><span class="chip">${c.email_verified ? 'Email verified' : 'Email unverified'}</span><span class="chip">GSTIN ${esc(c.gstin || 'not added')}</span><span class="chip">Joined ${when(c.created_at)}</span></p></div><button class="btn o s cd-x" data-close aria-label="Close">Close</button></div>
        <dl class="kv cd-kv">${kv('Email', esc(c.email))}${kv('Phone', esc(c.phone || 'Not added'))}${kv('Billing address', esc([c.billing_address, c.billing_pincode].filter(Boolean).join(', ') || 'Not added'))}</dl>
        <div class="cd-grid">
        ${list('GST verification', c.verifications, v => `<li><b>${esc(v.gstin)}</b>${tp(v.verification_status)}<span class="when">${esc(v.legal_name || '')}</span></li>`)}
        ${list('Recent RFQs', c.rfqs, r => `<li><b>${esc(r.number)}</b>${tp(r.status)}<span class="when">${when(r.created_at)}</span></li>`)}
        ${list('Recent orders', c.orders, o => `<li><b>${window.SRTSRefs?.html(o.id, String(o.id).slice(0, 8), "order ID") ?? esc(String(o.id).slice(0, 8))}</b>${tp(o.status)}<span class="when">${inr(o.total_paise)} · ${when(o.created_at)}</span></li>`)}
        ${list('Support', c.tickets, t => `<li><b>${esc(t.number)}</b>${tp(t.status)}<span class="when">${esc(t.category)} · ${esc(t.subject)}</span></li>`)}
        </div>`; openDlg(d);
    } catch (er) { toast(er.message === 'forbidden' ? 'Your role cannot view this.' : er.message); } finally { b.disabled = false; }
  });
})();
