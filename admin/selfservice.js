'use strict';
// Staff: AMC requests that customers send from their account. Loaded after service.js; adds a panel under Warranty & AMC.
// A request is not a contract: "Accepted" links an AMC contract that staff have recorded for the same customer (the free first-year rules still apply where contracts are created).
(() => {
  if (typeof VIEWS === 'undefined' || typeof api !== 'function' || !VIEWS.service) return;
  const canWrite = () => ['support_engineer', 'super_admin'].includes(me.role), M = { response_required: 'Please write a reply for the customer.', contract_required: 'Choose the contract that was recorded for this customer.', contract_not_for_customer: 'That contract belongs to a different customer.', already_decided: 'This request was already decided.' };
  const bad = e => toast(M[e.message] || e.message);
  const base = VIEWS.service; let items = [];
  const panel = rows => `<div class="glass panel tw mt-16" id="ar-panel"><h3>AMC requests from customers</h3><table><tr><th>Request</th><th>Customer</th><th>Equipment</th><th>Preferred start</th><th>Status</th><th></th></tr>${rows.map(r => `<tr><td>${esc(r.number)}<div class="muted">${esc(when(r.created_at))}</div></td><td>${esc(r.customer)}</td><td>${esc(r.devices)}${r.location ? `<div class="muted">${esc(r.location)}</div>` : ''}</td><td>${esc(r.preferred_start || '')}</td><td>${pill(r.status)}${r.contract_number ? `<div class="muted">${esc(r.contract_number)}</div>` : ''}</td><td>${['open', 'in_review'].includes(r.status) && canWrite() ? `<button class="btn s o" type="button" data-ar="review" data-id="${esc(r.id)}">Review</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No AMC requests yet.</td></tr>'}</table></div>`;
  VIEWS.service = async () => { await base(); try { items = (await api('GET', '/admin/service/amc-requests')).items; $('#view').insertAdjacentHTML('beforeend', panel(items)); } catch { /* the panel is optional */ } };
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-ar]'); if (!b) return; const k = b.dataset.ar, d = $('#dlg'); b.disabled = true;
    try {
      if (k === 'review') {
        const r = items.find(x => x.id === b.dataset.id); if (!r) throw new Error('not_found'); const amcs = (await api('GET', '/admin/service/amc')).items.filter(a => a.customer === r.customer);
        d.innerHTML = `<h3>${esc(r.number)}</h3><p>${esc(r.customer)} · ${esc(r.customer_email)}</p><p><strong>Equipment:</strong> ${esc(r.devices)}</p>${r.location ? `<p><strong>Location:</strong> ${esc(r.location)}</p>` : ''}${r.notes ? `<p><strong>Notes:</strong> ${esc(r.notes)}</p>` : ''}
          <p class="muted">This is a request, not a contract. Record the contract under "Record AMC" first, then choose Accepted and link it. The free first year needs the full end-to-end package.</p>
          <div class="form"><label>Decision<select id="ar-s"><option value="in_review">In review (no email)</option><option value="converted">Accepted: contract recorded</option><option value="declined">Not taken forward</option></select></label>
          <label>Contract (for Accepted)<select id="ar-a"><option value="">Choose…</option>${amcs.map(a => `<option value="${esc(a.id)}">${esc(a.number)} · ${esc(a.start_date)} to ${esc(a.end_date)}</option>`).join('')}</select></label>
          <label>Message to the customer (required if not taken forward)<textarea id="ar-m" rows="3" maxlength="1000">${esc(r.response || '')}</textarea></label></div>
          <div class="row mt-16"><button class="btn" type="button" data-ar="save" data-id="${esc(r.id)}">Save</button><button class="btn o" type="button" data-close>Close</button></div>`; openDlg(d);
      } else if (k === 'save') {
        const o = { status: document.getElementById('ar-s').value }, m = document.getElementById('ar-m').value.trim(), a = document.getElementById('ar-a').value; if (m) o.response = m; if (o.status === 'converted' && a) o.amc_id = a;
        await api('PATCH', '/admin/service/amc-requests/' + encodeURIComponent(b.dataset.id), o); d.close(); toast('Request updated'); go('service');
      }
    } catch (er) { bad(er); b.disabled = false; }
  });
})();
