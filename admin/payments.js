'use strict';
// Staff "Payments" tab: customers pay by UPI QR or bank transfer, then submit the bank reference (UTR). Finance checks it against the bank statement and approves
// (the order becomes paid and the GST invoice can be issued in the same step) or rejects with a reason. Super admin also keeps the receiving details here.
// Refunds are recorded from the credit-note dialog once the money has been sent from the bank. The server enforces every permission; the tab list is a convenience.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  Object.assign(TABS, { payments: 'Payments' });
  for (const r of ['super_admin', 'finance_manager']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'payments'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('payments') && !nv.querySelector('[data-tab="payments"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="payments">Payments</button>'); }
  const M = { upi: 'UPI', bank_transfer: 'Bank transfer' }, ST = { submitted: 'Awaiting check', approved: 'Approved', rejected: 'Rejected' };
  const spill = s => `<span class="pill ${s === 'submitted' ? 'pending' : s === 'approved' ? 'paid' : 'cancelled'}">${esc(ST[s] || s)}</span>`;
  const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const kv = (k, v) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
  let filter = 'submitted', all = [];

  const settingsForm = s => {
    const f = (id, label, v, extra = '') => `<label>${label}<input id="ps-${id}" value="${esc(v || '')}" ${extra}></label>`, ro = !can('super_admin');
    return `<section class="glass panel mt-16" aria-label="Receiving details"><h3>Receiving details</h3><p class="muted">Customers see these on the pay screen. They also see the business QR code (a file in assets/payments).${ro ? ' Only a super admin can change them.' : ''}</p>
      <div class="form">${f('payee', 'Name shown to customers', s.payee_name, 'maxlength="120"')}${f('upi', 'UPI ID', s.upi_id, 'maxlength="100" placeholder="name@bank"')}${f('holder', 'Account holder', s.account_holder, 'maxlength="120"')}${f('bank', 'Bank', s.bank_name, 'maxlength="120"')}${f('acc', 'Account number', s.account_number, 'maxlength="20" inputmode="numeric"')}${f('type', 'Account type', s.account_type, 'maxlength="60"')}${f('ifsc', 'IFSC', s.ifsc, 'maxlength="11"')}${f('branch', 'Branch', s.branch, 'maxlength="120"')}</div>
      <label class="mt-12">Instructions shown to the customer (optional)<textarea id="ps-ins" rows="2" maxlength="600">${esc(s.instructions || '')}</textarea></label>
      ${ro ? '' : '<div class="row mt-12"><button class="btn s" id="ps-save" type="button">Save details</button></div>'}</section>`;
  };
  const rows = items => items.map(m => `<tr><td>${when(m.created_at)}</td><td>${esc(m.quotation_number)}<div class="muted">${window.SRTSRefs?.html(m.order_id, String(m.order_id).slice(0, 8), "order ID") ?? esc(String(m.order_id).slice(0, 8))}</div></td><td>${esc(m.organisation || m.email)}</td><td>${esc(M[m.method] || m.method)}</td><td><code>${esc(m.reference)}</code><div class="muted">paid ${esc(m.paid_on)}</div></td><td class="num">${inr(m.amount_paise)}</td><td>${spill(m.status)}${m.status !== 'submitted' && m.review_note ? `<div class="muted">${esc(m.review_note)}</div>` : ''}${m.invoice_number ? `<div class="muted">${esc(m.invoice_number)}</div>` : ''}</td><td>${m.status === 'submitted' ? `<div class="row"><button class="btn s" data-pm="approve" data-id="${esc(m.id)}">Check &amp; approve</button><button class="btn s o" data-pm="reject" data-id="${esc(m.id)}">Reject</button></div>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nothing here.</td></tr>';

  VIEWS.payments = async () => {
    const [d, s] = await Promise.all([paged('/admin/payments?status=' + encodeURIComponent(filter), 'admin-payments'), api('GET', '/admin/payment-settings')]); all = d.items;
    $('#view').innerHTML = `<h2>Payments</h2><p class="muted">Customers pay by UPI or bank transfer and submit the bank reference. Compare each one with your bank statement before approving. ${d.open ? `<b>${d.open} waiting for your check.</b>` : 'Nothing is waiting.'}</p>
      ${d.configured ? '' : '<div class="glass panel" role="alert"><p class="err">No receiving details are set, so customers cannot pay yet. Add them below.</p></div>'}
      <div class="glass panel mt-16"><div class="form"><label>Show<select id="pm-f">${[['submitted', 'Awaiting check'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']].map(([v, t]) => `<option value="${v}"${v === filter ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div></div>
      <div class="glass panel tw mt-16"><table><tr><th>Submitted</th><th>Order</th><th>Customer</th><th>Method</th><th>Bank reference</th><th>Amount</th><th>Status</th><th></th></tr>${rows(d.items)}</table></div>${settingsForm(s)}`;
    bindPaged(d, () => refreshPage('payments'));
  };
  const dlg = html => { const d = $('#dlg'); d.innerHTML = html; if (!d.open) openDlg(d); else { const h = d.querySelector('h3'); if (h) h.id = 'dlgt'; } };
  const approveDialog = m => dlg(`<h3>Approve payment</h3><p class="muted">Open your bank statement and find this credit before you approve.</p>
    <section class="dl-sec"><h4>What the customer says</h4><dl class="kv">${kv('Customer', esc(m.organisation || m.email))}${kv('Order', esc(m.quotation_number))}${kv('Method', esc(M[m.method] || m.method))}${kv('Bank reference', `<code>${esc(m.reference)}</code>`)}${kv('Paid on', esc(m.paid_on))}${kv('Order total', inr(m.total_paise))}${m.payer_note ? kv('Note', esc(m.payer_note)) : ''}</dl></section>
    <section class="dl-sec"><h4>What your bank shows</h4><div class="form"><label>Amount received (₹)<input id="pa-amt" inputmode="decimal" value="${(m.total_paise / 100).toFixed(2)}"></label></div><p class="muted">It must equal the order total. If it does not, reject the payment and tell the customer what is short.</p>
    ${can('finance_manager') ? '<label class="chk"><input type="checkbox" id="pa-inv" checked> Issue the GST invoice now</label>' : ''}</section>
    <div class="row mt-16"><button class="btn" data-pmgo="approve" data-id="${esc(m.id)}">Approve payment</button><button class="btn o" data-close>Cancel</button></div>`);
  const rejectDialog = m => dlg(`<h3>Reject payment</h3><p class="muted">${esc(m.quotation_number)} · ${esc(m.reference)} · ${inr(m.amount_paise)}. The customer is emailed this reason and can submit again.</p>
    <label>Reason<textarea id="pr-why" rows="3" maxlength="300" placeholder="e.g. Not found in the bank statement, or amount received was lower"></textarea></label><div class="row mt-16"><button class="btn" data-pmgo="reject" data-id="${esc(m.id)}">Reject payment</button><button class="btn o" data-close>Cancel</button></div>`);

  // refund recording (opened from the credit-note dialog)
  const refundDialog = id => dlg(`<h3>Record refund sent</h3><p class="muted">Send the money from your bank or UPI app first, then record the transfer reference here. The customer is emailed.</p>
    <section class="dl-sec"><div class="form"><label>Sent by<select id="rf-m"><option value="bank_transfer">Bank transfer (NEFT / IMPS / RTGS)</option><option value="upi">UPI</option></select></label><label>Bank reference (UTR)<input id="rf-r" maxlength="40"></label><label>Sent on<input id="rf-d" type="date" value="${today()}" max="${today()}"></label><label>Note (optional)<input id="rf-n" maxlength="300"></label></div></section>
    <div class="row mt-16"><button class="btn" data-pmgo="refund" data-id="${esc(id)}">Mark refund sent</button><button class="btn o" data-pmgo="back">Back</button></div>`);

  document.addEventListener('change', e => { if (e.target.id === 'pm-f') { filter = e.target.value; VIEWS.payments(); } });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-pm],button[data-pmgo],button[data-rfrec],button[data-rfcan],#ps-save'); if (!b) return;
    try {
      if (b.id === 'ps-save') {
        b.disabled = true; const v = id => $('#ps-' + id).value.trim();
        await api('PUT', '/admin/payment-settings', { payee_name: v('payee'), upi_id: v('upi'), account_holder: v('holder'), bank_name: v('bank'), account_number: v('acc'), account_type: v('type'), ifsc: v('ifsc').toUpperCase(), branch: v('branch'), instructions: v('ins') }); toast('Receiving details saved'); return VIEWS.payments();
      }
      const m = all.find(x => x.id === b.dataset.id);
      if (b.dataset.pm === 'approve' && m) return approveDialog(m);
      if (b.dataset.pm === 'reject' && m) return rejectDialog(m);
      b.disabled = true;
      if (b.dataset.rfrec) return refundDialog(b.dataset.rfrec);
      if (b.dataset.rfcan) { if (!confirm('Cancel this refund request? You can request it again later.')) return; await api('POST', `/admin/refunds/${b.dataset.rfcan}/cancel`); toast('Refund request cancelled'); return creditDialog(curInv); }
      const g = b.dataset.pmgo, id = b.dataset.id;
      if (g === 'back') return creditDialog(curInv);
      if (g === 'approve') { const amt = Math.round(parseFloat($('#pa-amt').value) * 100); if (!(amt > 0)) return toast('Enter the amount received.'); const r = await api('POST', `/admin/payments/${id}/approve`, { amount_paise: amt, issue_invoice: !!$('#pa-inv')?.checked }); $('#dlg').close(); toast(r.invoice ? `Payment approved. Invoice ${r.invoice.number} issued.` : 'Payment approved'); return VIEWS.payments(); }
      if (g === 'reject') { const reason = $('#pr-why').value.trim(); if (reason.length < 3) return toast('Please give a reason.'); await api('POST', `/admin/payments/${id}/reject`, { reason }); $('#dlg').close(); toast('Payment rejected and the customer was told'); return VIEWS.payments(); }
      if (g === 'refund') { const reference = $('#rf-r').value.trim(); if (reference.length < 6) return toast('Enter the bank reference (6 or more characters).'); await api('POST', `/admin/refunds/${id}/complete`, { method: $('#rf-m').value, reference, paid_on: $('#rf-d').value, ...($('#rf-n').value.trim() ? { note: $('#rf-n').value.trim() } : {}) }); toast('Refund recorded and the customer was told'); return creditDialog(curInv); }
    } catch (er) { fail(er); } finally { if (b.isConnected) b.disabled = false; }
  });
})();
