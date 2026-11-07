'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = p => '₹' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = d => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const TABS = { overview: 'Overview', rfqs: 'RFQs & quotations', orders: 'Orders & invoices', products: 'Products', support: 'Support', audit: 'Audit log' };
const ROLE_TABS = { super_admin: Object.keys(TABS), quotation_manager: ['overview', 'rfqs'], sales_manager: ['overview', 'rfqs', 'support'], support_engineer: ['overview', 'rfqs', 'support'], order_manager: ['overview', 'orders'], finance_manager: ['overview', 'orders'], product_manager: ['overview', 'products'], auditor: ['overview', 'rfqs', 'orders', 'support', 'audit'] };
const NEXT = { pending_payment: ['confirmed', 'cancelled'], confirmed: ['processing', 'cancelled'], processing: ['dispatched'], dispatched: ['delivered'] };
let csrf = '', me = null, tab = 'overview';
const can = (...roles) => roles.includes(me.role) || me.role === 'super_admin'; // UI hint only; the server enforces every permission

async function api(method, path, body) {
  const r = await fetch('/api/v1' + path, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json', ...(csrf ? { 'x-csrf-token': csrf } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch { /* empty body */ }
  if (!r.ok) { if (r.status === 401 && !path.startsWith('/auth')) showLogin(); throw Object.assign(new Error(j?.error || 'error_' + r.status), { detail: j?.detail }); }
  return j;
}
const openDlg = d => { const h = d.querySelector('h3'); if (h) { h.id = 'dlgt'; d.setAttribute('aria-labelledby', 'dlgt'); } d.showModal(); };
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2600); };
const fail = e => toast('Error: ' + e.message + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : ''));
const showLogin = () => { $('#app').hidden = true; $('#login').hidden = false; csrf = ''; me = null; };

async function boot() {
  try {
    me = await api('GET', '/me');
    if (me.role === 'customer') { showLogin(); $('#lmsg').textContent = 'This area is for Sri Ranga staff only.'; $('#lmsg').className = 'msg err'; return; }
    csrf = me.csrfToken; $('#login').hidden = true; $('#app').hidden = false; $('#who').textContent = `${me.email} · ${me.role.replace(/_/g, ' ')}`;
    const tabs = ROLE_TABS[me.role] || ['overview']; $('#nav').innerHTML = tabs.map(t => `<button data-tab="${t}">${TABS[t]}</button>`).join(''); go(tabs.includes(tab) ? tab : 'overview');
  } catch { showLogin(); }
}
$('#lf').addEventListener('submit', async e => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)), m = $('#lmsg'); m.textContent = ''; m.className = 'msg';
  try { await api('POST', '/auth/login', f); e.target.reset(); await boot(); }
  catch (er) { m.className = 'msg err'; m.textContent = { invalid_credentials: 'Email, password or code is incorrect.', account_locked: 'Too many attempts. Try again in 15 minutes.', rate_limited: 'Too many attempts. Please wait.', mfa_not_enrolled: 'MFA is not set up for this account.' }[er.message] || 'Sign-in failed.'; }
});
$('#dlg').addEventListener('click', e => { const d = e.currentTarget, r = d.getBoundingClientRect(); if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close(); }); // click on the dim backdrop closes the dialog
$('#out').onclick = async () => { try { await api('POST', '/auth/logout'); } catch { /* already signed out */ } showLogin(); };
$('#nav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); });
function go(t) { tab = t; document.querySelectorAll('#nav button').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }); $('#view').innerHTML = '<p class="muted loading" role="status">Loading…</p>'; VIEWS[t]().catch(e => { $('#view').innerHTML = `<p class="err">Could not load: ${esc(e.message)}</p>`; }); }
const pill = s => `<span class="pill ${esc(s)}">${esc(String(s).replace(/_/g, ' '))}</span>`;

const VIEWS = {
  async overview() {
    const s = await api('GET', '/admin/stats'), t = [['Pending RFQs', s.pending_rfqs], ['Draft quotations', s.draft_quotations], ['Quotations awaiting customer', s.open_quotations], ['Open orders', s.open_orders], ['Unpaid orders', s.unpaid_orders], ['Invoiced to date', inr(s.invoiced_paise)], ['Customers', s.customers]];
    $('#view').innerHTML = `<h2>Overview</h2><div class="grid">${t.map(([a, b]) => `<div class="glass tile"><b>${esc(b)}</b><span>${a}</span></div>`).join('')}</div><p class="muted panel glass">Figures come straight from the database. Nothing here is estimated.</p>`;
  },
  async rfqs() {
    const { items } = await api('GET', '/admin/rfqs');
    $('#view').innerHTML = `<h2>RFQs & quotations</h2><div class="glass panel tw"><table><tr><th>RFQ</th><th>Customer</th><th>Status</th><th>Received</th><th></th></tr>${items.map(r => `<tr><td>${esc(r.number)}</td><td>${esc(r.organisation || r.email)}</td><td>${pill(r.status)}</td><td>${when(r.created_at)}</td><td><button class="btn s o" data-open="${esc(r.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No RFQs yet.</td></tr>'}</table></div><div id="detail"></div>`;
  },
  async orders() {
    const { items } = await api('GET', '/admin/orders'), ctl = can('order_manager'), inv = can('finance_manager');
    $('#view').innerHTML = `<h2>Orders & invoices</h2><div class="glass panel tw"><table><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Payment</th><th>Invoice</th><th>Purchase order</th></tr>${items.map(o => `<tr><td>${esc(o.id.slice(0, 8))}</td><td>${esc(o.organisation || '')}</td><td>${inr(o.total_paise)}</td>
      <td>${pill(o.status)}${ctl && NEXT[o.status] ? `<div class="row"><select aria-label="New status" data-st="${esc(o.id)}">${NEXT[o.status].map(n => `<option>${n}</option>`).join('')}</select><button class="btn s o" data-apply="${esc(o.id)}">Apply</button></div>` : ''}</td>
      <td>${pill(o.payment_status)}</td><td>${o.invoice_id ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/invoices/${esc(o.invoice_id)}/pdf">${esc(o.invoice_number)}</a>${inv ? ` <button class="btn s o" data-cn="${esc(o.invoice_id)}">Credit note</button>` : ''}` : inv && o.status !== 'cancelled' ? `<button class="btn s" data-inv="${esc(o.id)}">Issue invoice</button>` : '<span class="muted">–</span>'}</td><td>${o.po_file_id ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/files/${esc(o.po_file_id)}">${esc(o.po_number || 'View PO')}</a>` : '<span class="muted">–</span>'}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No orders yet.</td></tr>'}</table></div>`;
  },
  async products() {
    $('#view').innerHTML = `<h2>Products</h2><div class="glass panel"><label>Search<input id="pq" placeholder="name, brand, model or SKU"></label><div id="plist" class="tw"></div></div>`;
    const load = async () => { const { items } = await api('GET', '/catalogue?limit=50&q=' + encodeURIComponent($('#pq').value)); $('#plist').innerHTML = `<table><tr><th>SKU</th><th>Product</th><th>List price (₹)</th><th>Quote only</th><th>Availability</th><th>Datasheet</th><th></th></tr>${items.map(p => `<tr data-sku="${esc(p.sku)}"><td>${esc(p.sku)}</td><td>${esc(p.name)}<div class="muted">${esc(p.brand || '')} ${esc(p.model || '')}</div></td><td><input data-f="price" type="number" min="0" step="0.01" value="${p.list_price_paise == null ? '' : p.list_price_paise / 100}"></td><td><input data-f="q" type="checkbox" ${p.quote_only ? 'checked' : ''}></td><td><input data-f="av" value="${esc(p.availability || '')}"></td><td>${p.has_datasheet ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/catalogue/${encodeURIComponent(p.sku)}/datasheet">View</a> ` : ''}<button class="btn s o" data-ds="${esc(p.sku)}">${p.has_datasheet ? 'Replace' : 'Upload'}</button></td><td><button class="btn s" data-save="${esc(p.sku)}">Save</button></td></tr>`).join('')}</table>`; };
    let h; $('#pq').addEventListener('input', () => { clearTimeout(h); h = setTimeout(load, 300); }); await load();
  },
  async support() {
    const { items } = await api('GET', '/admin/tickets');
    $('#view').innerHTML = `<h2>Support tickets</h2><div class="glass panel tw"><table><tr><th>Ticket</th><th>Customer</th><th>Subject</th><th>Status</th><th>Updated</th><th></th></tr>${items.map(t => `<tr><td>${esc(t.number)}</td><td>${esc(t.organisation || t.email)}</td><td>${esc(t.subject)}${t.priority === 'high' ? ' <span class="pill unpaid">high</span>' : ''}</td><td>${pill(t.status)}</td><td>${when(t.updated_at)}</td><td><button class="btn s o" data-tkt="${esc(t.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No tickets.</td></tr>'}</table></div>`;
  },
  async audit() {
    const { items } = await api('GET', '/admin/audit');
    $('#view').innerHTML = `<h2>Audit log</h2><div class="glass panel tw"><table><tr><th>Time</th><th>Action</th><th>Entity</th><th>Actor</th></tr>${items.map(a => `<tr><td>${when(a.at)}</td><td>${esc(a.action)}</td><td>${esc(a.entity || '')} ${esc(String(a.entity_id || '').slice(0, 13))}</td><td>${esc(String(a.actor || '').slice(0, 8))}</td></tr>`).join('')}</table></div>`;
  },
};

async function openRfq(id) {
  const [r, q] = await Promise.all([api('GET', '/rfqs/' + id), api('GET', `/admin/rfqs/${id}/quotations`)]), w = can('quotation_manager');
  $('#detail').innerHTML = `<div class="glass panel"><h3>${esc(r.number)}</h3><p class="muted">Deliver to: ${esc(r.delivery_location)} · Place of supply: ${esc(r.place_of_supply)} · GSTIN: ${esc(r.gstin || '-')}${r.installation ? ' · Installation requested' : ''}</p>${r.notes ? `<p>${esc(r.notes)}</p>` : ''}
  <h3>Existing quotations</h3><div class="tw"><table><tr><th>Number</th><th>Status</th><th>Total</th><th></th></tr>${q.items.map(x => `<tr><td>${esc(x.number)}</td><td>${pill(x.status)}</td><td>${inr(x.total_paise)}</td><td class="row"><a class="btn s o" target="_blank" rel="noopener" href="/api/v1/quotations/${esc(x.id)}/pdf">PDF</a>${w && x.status === 'draft' ? `<button class="btn s" data-send="${esc(x.id)}">Send to customer</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">None yet.</td></tr>'}</table></div>
  ${w ? `<h3 class="mt-20">Prepare a ${q.items.length ? 'revised ' : ''}quotation</h3><p class="muted">Enter unit prices excluding GST. GST rates and HSN/SAC come from the catalogue and are calculated on the server.</p><div class="tw"><table><tr><th>Item</th><th>Qty</th><th>Unit price (₹)</th></tr>${r.items.map(i => `<tr data-sku="${esc(i.sku)}"><td>${esc(i.name)}<div class="muted">${esc(i.sku)}</div></td><td><input data-f="qty" type="number" min="1" value="${i.qty}"></td><td><input data-f="price" type="number" min="0" step="0.01" value="${i.list_price_paise == null ? '' : i.list_price_paise / 100}" placeholder="required"></td></tr>`).join('')}</table></div>
  <div class="form" id="qf"><label>Discount (₹)<input name="discount" type="number" min="0" step="0.01"></label><label>Installation charge (₹)<input name="install" type="number" min="0" step="0.01"></label><label>Delivery charge (₹)<input name="delivery" type="number" min="0" step="0.01"></label><label>Valid for (days)<input name="valid" type="number" min="1" max="90" value="15"></label><label>Hardware lead time (days)<input name="hw" type="number" min="0"></label><label>Installation time (days)<input name="inst" type="number" min="0"></label><label>Workmanship warranty (months)<input name="wm" type="number" min="0"></label><label>Attention (contact name)<input name="att"></label></div>
  <label class="mt-12">Subject<input id="qs" placeholder="Supply, installation and configuration of …"></label><div class="row mt-16"><button class="btn" data-make="${esc(id)}">Create draft quotation</button></div>` : ''}<div id="qmsg" class="msg" role="alert"></div></div>`;
  $('#detail').scrollIntoView?.({ behavior: 'smooth' });
}
const paise = v => Math.round(parseFloat(v) * 100);
async function makeQuote(id) {
  const lines = [...document.querySelectorAll('#detail tr[data-sku]')].map(tr => ({ sku: tr.dataset.sku, qty: parseInt(tr.querySelector('[data-f=qty]').value, 10), unit_price_paise: paise(tr.querySelector('[data-f=price]').value) }));
  if (lines.some(l => !Number.isFinite(l.unit_price_paise) || !l.qty)) return toast('Enter a quantity and unit price for every item.');
  const v = n => document.querySelector(`#qf [name=${n}]`).value, body = { lines, valid_days: parseInt(v('valid'), 10) || 15 };
  for (const [k, n] of [['discount_paise', 'discount'], ['installation_charge_paise', 'install'], ['delivery_charge_paise', 'delivery']]) if (v(n)) body[k] = paise(v(n));
  for (const [k, n] of [['hardware_days', 'hw'], ['install_days', 'inst'], ['workmanship_months', 'wm']]) if (v(n)) body[k] = parseInt(v(n), 10);
  if (v('att')) body.attention = v('att'); if ($('#qs').value) body.subject = $('#qs').value;
  const c = await api('POST', `/admin/rfqs/${id}/quotations`, body); toast(`Draft ${c.number} created. Total ${inr(c.total_paise)}`); await openRfq(id);
}
function invoiceDialog(id) {
  const d = $('#dlg'); d.innerHTML = `<h3>Issue tax invoice</h3><p class="muted">An issued invoice cannot be edited or deleted.</p><form id="if" class="form"><label>Customer PO number<input name="po_no" maxlength="60"></label><label>PO date<input name="po_date" type="date"></label><label>Mode of transportation<input name="transport_mode" maxlength="60"></label><label>Delivery note / despatch details<input name="despatch_note" maxlength="300"></label></form><div class="row mt-16"><button class="btn" id="iok">Issue invoice</button><button class="btn o" id="ino">Cancel</button></div>`;
  openDlg(d); $('#ino').onclick = () => d.close();
  $('#iok').onclick = async () => { const f = Object.fromEntries([...new FormData($('#if'))].filter(([, v]) => v)); try { const r = await api('POST', `/admin/orders/${id}/invoice`, f); d.close(); toast(`Invoice ${r.number} issued`); go('orders'); } catch (e) { fail(e); } };
}
const nl = s => esc(s).replace(/\n/g, '<br>');
async function ticketDialog(id) {
  const t = await api('GET', '/tickets/' + id), d = $('#dlg'), w = can('support_engineer');
  d.innerHTML = `<h3>${esc(t.number)} ${pill(t.status)}</h3><p class="muted">${esc(t.subject)} · ${esc(t.organisation || '')} · ${esc(t.email)}</p><div>${t.messages.map(m => `<div class="hit"><span><b>${m.staff ? 'Sri Ranga' : 'Customer'}</b> · ${when(m.created_at)}<br>${nl(m.body)}${m.file_id ? `<br><a target="_blank" rel="noopener" href="/api/v1/files/${esc(m.file_id)}">📎 ${esc(m.file_name)}</a>` : ''}</span></div>`).join('')}</div>`
    + (w && t.status !== 'closed' ? `<label class="mt-12">Reply to customer<textarea id="tr" rows="3" maxlength="5000"></textarea></label><div class="row my-12"><button class="btn" data-reply="${esc(id)}">Send reply</button></div><div class="form"><label>Status<select id="tst">${['open', 'pending_customer', 'resolved', 'closed'].map(s => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label><label>Priority<select id="tpr">${['normal', 'high'].map(s => `<option ${s === t.priority ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div><div class="row mt-12"><button class="btn o" data-tset="${esc(id)}">Update ticket</button><button class="btn o" data-close>Close</button></div>` : '<div class="row mt-12"><button class="btn o" data-close>Close</button></div>');
  if (!d.open) openDlg(d);
}
function dsDialog(sku) { const d = $('#dlg'); d.innerHTML = `<h3>Upload datasheet</h3><p class="muted">Official manufacturer PDF for ${esc(sku)}, up to 5 MB. Customers can download it from the product page.</p><label>PDF file<input id="dsf" type="file" accept=".pdf,application/pdf"></label><div class="row mt-16"><button class="btn" data-dsup="${esc(sku)}">Upload</button><button class="btn o" data-close>Close</button></div>`; openDlg(d); }
let curInv = '';
async function creditDialog(invId) {
  curInv = invId; const [inv, cn] = await Promise.all([api('GET', '/invoices/' + invId), api('GET', `/admin/invoices/${invId}/credit-notes`)]), d = $('#dlg'), rem = new Map(cn.remaining.map(r => [r.invoice_line_no, r.remaining_qty]));
  d.innerHTML = `<h3>Credit notes · ${esc(inv.number)}</h3>${cn.items.length ? `<div class="tw"><table><tr><th>Credit note</th><th>Total</th><th>Refund</th><th></th></tr>${cn.items.map(n => `<tr><td>${esc(n.number)}<div class="muted">${esc(n.reason)}</div></td><td>${inr(n.total_paise)}</td><td>${n.refund ? pill(n.refund.status) : n.failed_refund ? '<span class="err">last attempt failed</span>' : '<span class="muted">not refunded</span>'}</td><td><div class="row"><a class="btn s o" target="_blank" rel="noopener" href="/api/v1/credit-notes/${esc(n.id)}/pdf">PDF</a>${n.refund ? '' : `<button class="btn s" data-refund="${esc(n.id)}">Refund ${inr(n.total_paise)}</button>`}</div></td></tr>`).join('')}</table></div>` : '<p class="muted">No credit notes yet.</p>'}
  <h3 class="mt-16">New credit note</h3><p class="muted">Enter the quantity to credit per line. GST is reversed proportionally and the original invoice is not changed.</p><div class="tw"><table><tr><th>Item</th><th>Invoiced</th><th>Left to credit</th><th>Credit qty</th></tr>${inv.lines.map(l => { const left = rem.get(l.line_no) ?? l.qty; return `<tr data-ln="${l.line_no}"><td>${esc(l.description)}</td><td>${l.qty}</td><td>${left}</td><td><input type="number" min="0" max="${left}" value="0" data-f="cq"></td></tr>`; }).join('')}</table></div>
  <label>Reason<input id="cnr" maxlength="300" placeholder="e.g. Goods returned, price correction"></label><div class="row mt-16"><button class="btn" data-cnmk="${esc(invId)}">Issue credit note</button><button class="btn o" data-close>Close</button></div>`;
  if (!d.open) openDlg(d);
}
document.addEventListener('click', async e => {
  const b = e.target.closest('button[data-open],button[data-send],button[data-make],button[data-apply],button[data-inv],button[data-save],button[data-cn],button[data-cnmk],button[data-refund],button[data-close],button[data-tkt],button[data-reply],button[data-tset],button[data-ds],button[data-dsup]'); if (!b) return; b.disabled = true;
  try {
    const d = b.dataset;
    if (d.close !== undefined) $('#dlg').close();
    else if (d.tkt) await ticketDialog(d.tkt);
    else if (d.reply) { const body = $('#tr').value.trim(); if (!body) return toast('Please type a reply.'); await api('POST', `/tickets/${d.reply}/messages`, { body }); toast('Reply sent to the customer'); await ticketDialog(d.reply); }
    else if (d.tset) { await api('PATCH', `/admin/tickets/${d.tset}`, { status: $('#tst').value, priority: $('#tpr').value }); toast('Ticket updated'); await ticketDialog(d.tset); }
    else if (d.ds) dsDialog(d.ds);
    else if (d.dsup) { const f = $('#dsf').files[0]; if (!f) return toast('Choose a PDF first.'); if (f.size > 5 * 1024 * 1024) return toast('File is larger than 5 MB.'); const r = await fetch(`/api/v1/admin/products/${encodeURIComponent(d.dsup)}/datasheet`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-csrf-token': csrf, 'x-filename': encodeURIComponent(f.name) }, body: f }); const jj = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(jj.error || 'upload_failed'), { detail: jj.detail }); $('#dlg').close(); toast('Datasheet uploaded'); go('products'); }
    else if (d.cn) await creditDialog(d.cn);
    else if (d.cnmk) {
      const lines = [...document.querySelectorAll('#dlg tr[data-ln]')].map(tr => ({ invoice_line_no: +tr.dataset.ln, qty: parseInt(tr.querySelector('[data-f=cq]').value, 10) || 0 })).filter(l => l.qty > 0), reason = $('#cnr').value.trim();
      if (!lines.length) return toast('Enter a quantity for at least one line.'); if (reason.length < 3) return toast('Please enter a reason.');
      const r = await api('POST', `/admin/invoices/${d.cnmk}/credit-notes`, { reason, lines }); toast(`Credit note ${r.number} issued (${inr(r.total_paise)})`); await creditDialog(d.cnmk);
    } else if (d.refund) { const r = await api('POST', `/admin/credit-notes/${d.refund}/refund`); toast('Refund ' + r.status); await creditDialog(curInv); }
    else if (d.open) await openRfq(d.open);
    else if (d.make) await makeQuote(d.make);
    else if (d.send) { await api('POST', `/admin/quotations/${d.send}/send`); toast('Quotation sent to the customer'); await openRfq(document.querySelector('[data-make]')?.dataset.make || ''); }
    else if (d.apply) { const s = document.querySelector(`select[data-st="${d.apply}"]`).value; await api('PATCH', `/admin/orders/${d.apply}/status`, { status: s }); toast('Order updated'); go('orders'); }
    else if (d.inv) invoiceDialog(d.inv);
    else if (d.save) { const tr = b.closest('tr'), q = tr.querySelector('[data-f=q]').checked, p = tr.querySelector('[data-f=price]').value; await api('PUT', '/admin/products/' + encodeURIComponent(d.save), { list_price_paise: q || p === '' ? null : paise(p), availability: tr.querySelector('[data-f=av]').value || undefined }); toast('Product saved'); }
  } catch (er) { fail(er); } finally { b.disabled = false; }
});
boot();
