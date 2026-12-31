'use strict';
// Customer "Pay now" for UPI / bank transfer (used when no card gateway is configured). The customer scans the QR (the amount is already filled in) or uses the bank details,
// pays in their own banking app, then submits the bank reference (UTR). Finance checks it against the bank statement and confirms by email.
// Card and bank logins are never entered here. Loaded after account.js; reuses api, esc, inr, $, openDlg, toast, go.
(() => {
  if (typeof api === 'undefined' || typeof openDlg === 'undefined') return;
  const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const SUB = { submitted: ['pending', 'Waiting for our check'], approved: ['paid', 'Confirmed'], rejected: ['cancelled', 'Not confirmed'] };
  const row = (k, v, copy) => `<div><dt>${esc(k)}</dt><dd><span>${esc(v)}</span>${copy ? `<button type="button" class="btn s o mp-copy" data-mp-copy="${esc(copy)}" aria-label="Copy ${esc(k)}">Copy</button>` : ''}</dd></div>`;
  window.manualPay = async id => {
    const g = await api('GET', `/orders/${encodeURIComponent(id)}/pay/manual`), d = $('#dlg'), open = g.submissions.find(s => s.status === 'submitted');
    d.innerHTML = `<h3>Pay for order ${window.SRTSRefs?.html(id, g.order_ref.replace('Order ', ''), "order ID") ?? esc(g.order_ref.replace('Order ', ''))}</h3>
      <div class="mp-amt"><span>Amount to pay</span><b>${inr(g.amount_paise)}</b><small>Please pay exactly this amount, including GST.</small></div>
      ${g.instructions ? `<p class="dlg-msg">${esc(g.instructions)}</p>` : ''}
      <div class="mp-grid">
        ${g.qr_image || g.qr_svg ? `<section class="dl-sec mp-qr"><h4>Option 1 · Scan with any UPI app</h4><div class="mp-code">${g.qr_image ? `<img src="${g.qr_image}" alt="UPI QR code of ${esc(g.payee_name || 'Sri Ranga')}" width="224" height="224">` : g.qr_svg}</div><p class="muted">PhonePe, Google Pay, Paytm, BHIM or your bank app. ${g.qr_image ? `Enter <b>${inr(g.amount_paise)}</b> as the amount and add <b>${esc(g.order_ref)}</b> as the remark.` : 'The amount and order reference are filled in for you.'}</p><dl class="kv">${g.upi_id ? row('UPI ID', g.upi_id, g.upi_id) : ''}${row('Amount', inr(g.amount_paise), (g.amount_paise / 100).toFixed(2))}</dl></section>` : ''}
        ${g.bank ? `<section class="dl-sec"><h4>${g.qr_svg ? 'Option 2 · ' : ''}Bank transfer</h4><dl class="kv">${row('Account name', g.bank.account_holder || g.payee_name || '', g.bank.account_holder || g.payee_name || '')}${g.bank.bank_name ? row('Bank', g.bank.bank_name) : ''}${g.bank.account_type ? row('Account type', g.bank.account_type) : ''}${row('Account number', g.bank.account_number, g.bank.account_number)}${g.bank.ifsc ? row('IFSC', g.bank.ifsc, g.bank.ifsc) : ''}${g.bank.branch ? row('Branch', g.bank.branch) : ''}${row('Remark', g.order_ref, g.order_ref)}</dl></section>` : ''}
      </div>
      ${g.submissions.length ? `<section class="dl-sec"><h4>Your submissions</h4><ul class="cd-list">${g.submissions.map(s => `<li><b>${window.SRTSRefs?.html(s.reference, s.reference, "payment reference") ?? esc(s.reference)}</b><span class="pill ${SUB[s.status][0]}">${SUB[s.status][1]}</span>${s.review_note && s.status === 'rejected' ? `<span class="when">${esc(s.review_note)}</span>` : ''}</li>`).join('')}</ul></section>` : ''}
      ${open ? '<p class="dlg-msg">We have your payment details and our team is checking them. You will get an email once it is confirmed.</p>' : `<section class="dl-sec"><h4>After you have paid</h4><p class="muted">Enter the reference shown in your banking app (UTR / transaction ID) so we can match your payment.</p>
        <div class="form"><label>Paid by<select id="mp-m"><option value="upi">UPI</option><option value="bank_transfer">Bank transfer (NEFT / IMPS / RTGS)</option></select></label><label>Bank reference (UTR)<input id="mp-r" maxlength="40" autocomplete="off" placeholder="e.g. 412345678901"></label><label>Date of payment<input id="mp-d" type="date" value="${today()}" max="${today()}"></label><label>Note (optional)<input id="mp-n" maxlength="300"></label></div></section>`}
      <div class="row mt-16">${open ? '' : `<button class="btn" data-mp-send="${esc(id)}">I have paid: submit details</button>`}<button class="btn o" data-close>Close</button></div>`;
    openDlg(d); d.addEventListener('close', () => document.querySelectorAll('[data-pay]').forEach(x => { x.disabled = false; }), { once: true });
  };
  document.addEventListener('click', async e => {
    const c = e.target.closest('[data-mp-copy]'), b = e.target.closest('[data-mp-send]');
    if (c) { try { await navigator.clipboard.writeText(c.dataset.mpCopy); const t = c.textContent; c.textContent = 'Copied'; setTimeout(() => { c.textContent = t; }, 1500); } catch { toast('Could not copy. Please select the text and copy it.'); } return; }
    if (!b) return; b.disabled = true;
    try {
      const reference = $('#mp-r').value.trim(); if (!/^[A-Za-z0-9-]{6,40}$/.test(reference)) return toast('Enter the bank reference: 6 to 40 letters, digits or dashes.');
      await api('POST', `/orders/${encodeURIComponent(b.dataset.mpSend)}/pay/manual`, { method: $('#mp-m').value, reference, paid_on: $('#mp-d').value, ...($('#mp-n').value.trim() ? { note: $('#mp-n').value.trim() } : {}) });
      $('#dlg').close(); toast('Thank you. We will check your payment and email you.'); go('orders');
    } catch (er) { toast({ reference_in_use: 'That reference has already been used.', already_submitted: 'You have already submitted this payment.', not_payable: 'This order is not waiting for payment.' }[er.message] || 'Could not submit: ' + (er.message || 'error')); } finally { if (b.isConnected) b.disabled = false; }
  });
})();
