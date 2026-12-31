'use strict';
// Staff view of customer organisations (read-only). Loaded after admin.js; adds one tab. The server enforces customer:read; the tab list is a convenience.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  const pl = s => String(s).replace(/_/g, ' ');
  Object.assign(TABS, { organisations: 'Organisations' });
  for (const r of ['super_admin', 'sales_manager', 'quotation_manager', 'support_engineer', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'organisations'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('organisations') && !nv.querySelector('[data-tab="organisations"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="organisations">Organisations</button>'); }
  VIEWS.organisations = async () => {
    const { items } = await api('GET', '/admin/organisations');
    $('#view').innerHTML = `<h2>Organisations</h2><p class="muted">Customer organisations with several contacts. Individual accounts are not listed here.</p>${items.map(o => `<div class="glass panel tw mt-16"><h3>${esc(o.name)}</h3><dl class="stat-strip org-strip"><div><dt>Created</dt><dd>${when(o.created_at)}</dd></div><div><dt>Created by</dt><dd>${esc(o.created_by_email)}</dd></div><div><dt>Members</dt><dd>${o.members.length}</dd></div></dl><table><tr><th>Member</th><th>Role</th><th>Joined</th><th>Status</th></tr>${o.members.map(m => `<tr><td>${esc(m.email)}</td><td>${esc(pl(m.role))}</td><td>${esc(pl(m.joined_via))} · ${when(m.created_at)}</td><td>${m.removed_at ? '<span class="pill cancelled">removed</span>' : '<span class="pill active">active</span>'}</td></tr>`).join('')}${o.pending_invites.map(i => `<tr><td>${esc(i.email)}</td><td>${esc(pl(i.role))}</td><td>invited</td><td><span class="pill pending">pending</span><div class="muted">Until ${when(i.expires_at)}</div></td></tr>`).join('')}</table></div>`).join('') || '<div class="glass panel mt-16"><p class="muted">No organisations yet.</p></div>'}`;
  };
})();
