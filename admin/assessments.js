'use strict';
// Staff view of customers' network assessments (read-only): a table with a View button, and a detail screen split into sub-tabs. Loaded after admin.js; adds one tab. The server enforces customer:read; the tab list is a convenience.
// The summary shown is the one the customer saw: their own answers, assumptions, a planning estimate and survey items. It is not a survey result.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  Object.assign(TABS, { assessments: 'Assessments' });
  for (const r of ['super_admin', 'sales_manager', 'quotation_manager', 'support_engineer', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'assessments'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('assessments') && !nv.querySelector('[data-tab="assessments"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="assessments">Assessments</button>'); }
  const li = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  let cur = null, items = [];
  const NOTE = "The estimates are planning figures from the customer's own answers, not survey results.";
  const list = () => {
    cur = null;
    $('#view').innerHTML = `<h2>Network assessments</h2><p class="muted">Assessments customers completed in their account. ${NOTE}</p>
      ${items.length ? `<div class="glass panel tw"><table><thead><tr><th scope="col">Reference</th><th scope="col">Organisation</th><th scope="col">Customer</th><th scope="col">Budget</th><th scope="col">Created</th><th scope="col" class="act"></th></tr></thead><tbody>${items.map(a => `<tr><td>${esc(a.number)}</td><td>${esc(a.org_name)}</td><td>${esc(a.customer_email)}</td><td>${esc(a.summary.budget.stated)}</td><td>${esc(when(a.created_at))}</td><td class="act"><button class="btn s o" type="button" data-asv="${esc(a.id)}">View</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="glass panel mt-16"><p class="muted">No assessments yet.</p></div>'}`;
  };
  const detail = a => {
    cur = a.id; const s = a.summary;
    $('#view').innerHTML = `<h2>${esc(a.number)} · ${esc(a.org_name)}</h2><p class="muted">${esc(a.customer_email)} · ${esc(when(a.created_at))}. ${NOTE}</p>
      <div class="row nt-tools"><button class="btn s o" type="button" data-asb>Back to assessments</button></div>
      <div class="glass panel"><h3>Customer's answers</h3><dl class="kv">${s.provided.map(p => `<div><dt>${esc(p.label)}</dt><dd>${esc(p.value)}</dd></div>`).join('')}</dl></div>
      <div class="glass panel"><h3>Recommendations</h3>${li(s.recommendations)}</div>
      <div class="glass panel"><h3>Equipment (planning estimate)</h3><div class="tw"><table><thead><tr><th scope="col">Item</th><th scope="col">Estimate</th><th scope="col">Based on</th></tr></thead><tbody>${s.equipment.map(e => `<tr><td>${esc(e.item)}</td><td>${esc(e.quantity)}</td><td>${esc(e.basis)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="glass panel"><h3>Budget</h3><p>${esc(s.budget.stated)}</p></div>
      <div class="glass panel"><h3>To confirm at a site survey</h3>${li(s.survey)}</div><i data-set="assessdetail" hidden></i>`;
  };
  VIEWS.assessments = async () => {
    items = (await api('GET', '/admin/assessments')).items; const a = cur && items.find(x => x.id === cur);
    if (a) detail(a); else list();
  };
  $('#view').addEventListener('click', e => {
    const v = e.target.closest('[data-asv]'), back = e.target.closest('[data-asb]');
    if (v) { const a = items.find(x => x.id === v.dataset.asv); if (a) { detail(a); window.scrollTo(0, 0); } } else if (back) list();
  });
})();
