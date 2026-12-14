'use strict';
// Staff screen for warranty records and AMC contracts. Loaded after admin.js; it reuses api, esc, when, toast, openDlg, go, TABS, ROLE_TABS and VIEWS.
// The server enforces every permission (service:read / service:write); the lists below are a convenience.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  const SV = ['supply', 'installation', 'configuration', 'security', 'support'], WS = ['none', 'claimed', 'in_progress', 'approved', 'rejected', 'resolved'], RS = ['active', 'renewal_due', 'renewed', 'lapsed', 'cancelled'];
  const pl = s => String(s).replace(/_/g, ' '), canWrite = () => ['support_engineer', 'super_admin'].includes(me.role), ymd = d => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const ERR = { order_required: 'A free first-year AMC must be linked to an order.', not_eligible_for_free_amc: 'Free first-year AMC is only for customers who take the full package: supply, installation, configuration, security and support.', free_amc_max_one_year: 'A free first-year AMC cannot run longer than one year.', free_amc_already_recorded: 'This order already has a free first-year AMC.', order_cancelled: 'This order was cancelled, so it cannot carry a free AMC.', customer_mismatch: 'The order belongs to a different customer.', unknown_customer: 'No active customer has that email.', unknown_order: 'That order was not found.', customer_required: 'Enter the customer email or an order.', bad_dates: 'The end date must be after the start date.', forbidden: 'Your role cannot do this.', not_found: 'That record no longer exists.' };
  const bad = e => toast(ERR[e.message] || e.message + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : ''));
  const plan = p => p === 'free_first_year' ? 'Free first year (end-to-end package)' : 'Paid plan';
  const opts = (a, sel) => a.map(s => `<option value="${s}"${s === sel ? ' selected' : ''}>${esc(pl(s))}</option>`).join('');
  Object.assign(TABS, { service: 'Warranty & AMC' });
  for (const r of ['super_admin', 'support_engineer', 'sales_manager', 'order_manager', 'finance_manager', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'service'])];
  const nv = typeof me !== 'undefined' && me && $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('service') && !nv.querySelector('[data-tab="service"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="service">Warranty &amp; AMC</button>');

  VIEWS.service = async () => {
    const [a, w] = await Promise.all([api('GET', '/admin/service/amc'), api('GET', '/admin/service/warranties')]), wr = canWrite();
    $('#view').innerHTML = `<h2>Warranty &amp; AMC</h2>${wr ? '<div class="row"><button class="btn" data-sv="newamc">Record AMC</button><button class="btn o" data-sv="newwar">Record warranty</button></div>' : ''}
      <div class="glass panel tw mt-16"><h3>AMC contracts</h3><table><tr><th>Number</th><th>Customer</th><th>Plan</th><th>Period</th><th>Devices</th><th>Renewal</th><th></th></tr>${a.items.map(x => `<tr><td>${esc(x.number)}</td><td>${esc(x.customer)}</td><td>${esc(plan(x.plan))}</td><td>${esc(x.start_date)} to ${esc(x.end_date)}</td><td>${x.devices}</td><td>${pill(x.renewal_status)}</td><td><button class="btn s o" data-sv="amc" data-id="${esc(x.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No AMC contracts recorded yet.</td></tr>'}</table></div>
      <div class="glass panel tw mt-16"><h3>Warranty records</h3><table><tr><th>Customer</th><th>Product</th><th>Serial</th><th>Warranty</th><th>Claim</th><th></th></tr>${w.items.map(x => `<tr><td>${esc(x.customer)}</td><td>${esc(x.product_name)}${x.verified === false ? ' <span class="pill pending">Unverified</span>' : ''}</td><td>${esc(x.serial_number || '')}</td><td>${esc(x.warranty_start)} to ${esc(x.warranty_end)}</td><td>${pill(x.claim_status)}</td><td><button class="btn s o" data-sv="war" data-id="${esc(x.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No warranty records yet.</td></tr>'}</table></div>`;
  };

  const amcForm = () => `<div class="form"><label>Customer email<input id="sa-e" type="email" maxlength="254"></label><label>Order ID (required for the free first year)<input id="sa-o" maxlength="40"></label>
    <label>Plan<select id="sa-p"><option value="free_first_year">Free first year (end-to-end package)</option><option value="paid">Paid plan</option></select></label><label>Start date<input id="sa-s" type="date"></label><label>End date<input id="sa-n" type="date"></label></div>
    <fieldset class="mt-12"><legend>Services covered</legend>${SV.map(s => `<label><input type="checkbox" name="sa-sv" value="${s}"> ${pl(s)}</label>`).join(' ')}</fieldset>
    <p class="muted">The free first year applies only when all five services are included, the contract is linked to an order, and it runs for at most one year.</p>
    <label>Scope<textarea id="sa-c" rows="2" maxlength="2000"></textarea></label><label>Exclusions<textarea id="sa-x" rows="2" maxlength="2000"></textarea></label><label>Installation details<textarea id="sa-i" rows="2" maxlength="2000"></textarea></label>`;
  const warForm = () => `<div class="form"><label>Customer email<input id="sw-e" type="email" maxlength="254"></label><label>Order ID (optional)<input id="sw-o" maxlength="40"></label><label>Product<input id="sw-n" maxlength="200"></label><label>SKU<input id="sw-k" maxlength="60"></label><label>Serial number<input id="sw-r" maxlength="120"></label>
    <label>Purchase date<input id="sw-d" type="date"></label><label>Warranty start<input id="sw-s" type="date"></label><label>Warranty end<input id="sw-t" type="date"></label></div><label class="mt-12">Manufacturer warranty details<textarea id="sw-m" rows="2" maxlength="1000"></textarea></label>`;
  const val = id => document.getElementById(id).value.trim(), put = (o, k, v) => { if (v) o[k] = v; };

  const amcDetail = async id => {
    const a = await api('GET', '/admin/service/amc/' + encodeURIComponent(id)), d = $('#dlg'), wr = canWrite();
    d.innerHTML = `<div class="cd-hd"><div class="cd-t"><h3>${esc(a.number)}</h3><p class="muted">${esc(a.customer)}</p><p class="cd-chips"><span class="chip">${esc(plan(a.plan))}</span><span class="chip">${esc(a.start_date)} to ${esc(a.end_date)}</span>${pill(a.renewal_status)}</p></div></div>
      <section class="dl-sec"><h4>Contract</h4><dl class="kv"><div><dt>Services</dt><dd>${a.services.map(pl).map(esc).join(', ') || '–'}</dd></div><div><dt>Scope</dt><dd>${esc(a.scope || '–')}</dd></div><div><dt>Exclusions</dt><dd>${esc(a.exclusions || '–')}</dd></div><div><dt>Installation</dt><dd>${esc(a.installation_details || '–')}</dd></div></dl></section>
      ${wr ? `<section class="dl-sec"><h4>Renewal</h4><div class="form"><label>Renewal status<select id="sa-rs">${opts(RS, a.renewal_status)}</select></label><div class="row"><button class="btn s" data-sv="rs" data-id="${esc(a.id)}">Update renewal status</button></div></div></section>` : ''}
      <section class="dl-sec"><h4>Covered devices</h4><div class="tw"><table><tr><th>Device</th><th>SKU</th><th>Serial</th><th>Location</th></tr>${a.device_list.map(x => `<tr><td>${esc(x.description)}</td><td>${esc(x.sku || '')}</td><td>${esc(x.serial_number || '')}</td><td>${esc(x.location || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No devices recorded.</td></tr>'}</table></div>
      ${wr ? `<div class="form mt-12"><label>Device<input id="sd-d" maxlength="300"></label><label>SKU<input id="sd-k" maxlength="60"></label><label>Serial<input id="sd-s" maxlength="120"></label><label>Location<input id="sd-l" maxlength="200"></label></div><div class="row mt-12"><button class="btn s o" data-sv="dev" data-id="${esc(a.id)}">Add device</button></div>` : ''}</section>
      <section class="dl-sec"><h4>Visits</h4><div class="tw"><table><tr><th>Date</th><th>Status</th><th>Summary (customer sees)</th><th>Internal note</th><th>By</th><th></th></tr>${a.visits.map(v => `<tr><td>${esc(v.visit_date)}</td><td>${pill(v.status)}</td><td>${esc(v.summary || '')}</td><td>${esc(v.internal_note || '')}</td><td>${esc(v.performed_by || '')}</td><td>${wr && v.status === 'scheduled' ? `<button class="btn s o" data-sv="vdone" data-id="${esc(v.id)}" data-amc="${esc(a.id)}">Mark completed</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No visits recorded.</td></tr>'}</table></div>
      ${wr ? `<div class="form mt-12"><label>Visit date<input id="sv-d" type="date"></label><label>Summary (shown to the customer)<input id="sv-s" maxlength="2000"></label><label>Internal note (staff only)<input id="sv-i" maxlength="2000"></label></div><div class="row mt-12"><button class="btn s o" data-sv="visit" data-id="${esc(a.id)}">Schedule visit</button></div>` : ''}</section>
      <div class="row mt-16"><button class="btn o" data-close>Close</button></div>`;
    if (!d.open) openDlg(d);
  };
  const warDetail = async id => {
    const x = (await api('GET', '/admin/service/warranties')).items.find(i => i.id === id); if (!x) throw new Error('not_found'); const d = $('#dlg'), wr = canWrite();
    let ph = []; if (x.claim_status !== 'none') { try { ph = (await api('GET', '/admin/service/warranties/' + id + '/claim-photos')).items; } catch { ph = []; } }
    d.innerHTML = `<h3>${esc(x.product_name)}</h3><p>${esc(x.customer)} · serial ${esc(x.serial_number || '–')} · ${esc(x.warranty_start)} to ${esc(x.warranty_end)}</p><p class="muted">${esc(x.manufacturer_info || '')}</p>
      ${x.verified === false ? `<p><span class="pill pending">Registered by the customer, not yet verified</span>${wr ? ` <button class="btn s" data-sv="verify" data-id="${esc(x.id)}">Mark as verified</button>` : ''}</p>` : ''}
      ${ph.length ? `<p><strong>Customer photos:</strong> ${ph.map(f => `<a target="_blank" rel="noopener" href="/api/v1/files/${esc(f.id)}">${esc(f.name)}</a>`).join(' · ')}</p>` : ''}
      ${x.claim_description ? `<p><strong>Customer's claim${x.claimed_at ? ' (' + esc(new Date(x.claimed_at).toLocaleDateString('en-IN')) + ')' : ''}:</strong> ${esc(x.claim_description)}</p>` : ''}
      ${wr ? `<div class="form"><label>Claim status<select id="sw-cs">${opts(WS, x.claim_status)}</select></label><label>Internal claim note (staff only)<input id="sw-cn" maxlength="2000" value="${esc(x.claim_note || '')}"></label></div><div class="row mt-12"><button class="btn s" data-sv="wsave" data-id="${esc(x.id)}">Save</button></div>` : `<p>Claim: ${pill(x.claim_status)} ${esc(x.claim_note || '')}</p>`}<div class="row mt-16"><button class="btn o" data-close>Close</button></div>`;
    if (!d.open) openDlg(d);
  };

  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-sv]'); if (!b) return; const x = b.dataset.sv, id = b.dataset.id, d = $('#dlg'); b.disabled = true;
    try {
      if (x === 'newamc') { d.innerHTML = `<h3>Record AMC contract</h3>${amcForm()}<div class="row mt-16"><button class="btn" data-sv="mkamc">Create</button><button class="btn o" data-close>Cancel</button></div>`; openDlg(d); }
      else if (x === 'newwar') { d.innerHTML = `<h3>Record warranty</h3>${warForm()}<div class="row mt-16"><button class="btn" data-sv="mkwar">Create</button><button class="btn o" data-close>Cancel</button></div>`; openDlg(d); }
      else if (x === 'mkamc') {
        const o = { plan: val('sa-p'), services: [...document.querySelectorAll('input[name="sa-sv"]:checked')].map(i => i.value), start_date: val('sa-s'), end_date: val('sa-n'), scope: val('sa-c') };
        put(o, 'customer_email', val('sa-e')); put(o, 'order_id', val('sa-o')); put(o, 'exclusions', val('sa-x')); put(o, 'installation_details', val('sa-i'));
        if (!ymd(o.start_date) || !ymd(o.end_date)) toast('Enter the start and end dates.'); else if (!o.services.length) toast('Choose at least one service.'); else if (!o.scope) toast('Describe the scope.');
        else { const r = await api('POST', '/admin/service/amc', o); d.close(); toast('AMC ' + r.number + ' recorded'); go('service'); }
      } else if (x === 'mkwar') {
        const o = { product_name: val('sw-n'), warranty_start: val('sw-s'), warranty_end: val('sw-t') }; put(o, 'customer_email', val('sw-e')); put(o, 'order_id', val('sw-o')); put(o, 'sku', val('sw-k')); put(o, 'serial_number', val('sw-r')); put(o, 'purchase_date', val('sw-d')); put(o, 'manufacturer_info', val('sw-m'));
        if (!o.product_name) toast('Enter the product.'); else if (!ymd(o.warranty_start) || !ymd(o.warranty_end)) toast('Enter the warranty dates.'); else { await api('POST', '/admin/service/warranties', o); d.close(); toast('Warranty recorded'); go('service'); }
      }
      else if (x === 'amc') await amcDetail(id);
      else if (x === 'war') await warDetail(id);
      else if (x === 'rs') { await api('PATCH', '/admin/service/amc/' + id, { renewal_status: val('sa-rs') }); toast('Renewal status updated'); await amcDetail(id); }
      else if (x === 'dev') { const o = { description: val('sd-d') }; put(o, 'sku', val('sd-k')); put(o, 'serial_number', val('sd-s')); put(o, 'location', val('sd-l')); if (!o.description) toast('Describe the device.'); else { await api('POST', `/admin/service/amc/${id}/devices`, o); await amcDetail(id); } }
      else if (x === 'visit') { const o = { visit_date: val('sv-d') }; put(o, 'summary', val('sv-s')); put(o, 'internal_note', val('sv-i')); if (!ymd(o.visit_date)) toast('Enter the visit date.'); else { await api('POST', `/admin/service/amc/${id}/visits`, o); await amcDetail(id); } }
      else if (x === 'vdone') { await api('PATCH', '/admin/service/visits/' + id, { status: 'completed' }); await amcDetail(b.dataset.amc); }
      else if (x === 'verify') { await api('POST', '/admin/service/warranties/' + id + '/verify'); toast('Marked as verified'); await warDetail(id); }
      else if (x === 'wsave') { await api('PATCH', '/admin/service/warranties/' + id, { claim_status: val('sw-cs'), claim_note: val('sw-cn') }); toast('Warranty updated'); await warDetail(id); }
    } catch (er) { bad(er); } finally { b.disabled = false; }
  });

  // Overview figure and Reports section, added without changing the existing views.
  const ov = VIEWS.overview, rp = VIEWS.reports;
  VIEWS.overview = async () => { await ov(); if (!(ROLE_TABS[me.role] || []).includes('service')) return; try { const s = await api('GET', '/admin/stats'), g = document.querySelector('#view .grid.ov'); if (g && s.amc_due_30d != null) g.insertAdjacentHTML('beforeend', `<div class="glass tile"><b>${esc(s.amc_due_30d)}</b><span>AMC renewals due in 30 days</span></div>`); } catch { /* the tile is optional */ } };
  VIEWS.reports = async () => { await rp(); try { const r = await api('GET', '/admin/reports'), s = r.service, v = $('#view'); if (!s || !v) return; v.insertAdjacentHTML('beforeend', `<div class="glass panel mt-16"><h3>Service: AMC renewals and warranties</h3><p>${s.amc_active} active AMC contract(s), ${s.free_first_year_active} on the free first year. ${s.warranties_expiring_60_days} warranty record(s) end within 60 days.</p><div class="tw"><table><tr><th>Number</th><th>Customer</th><th>Ends</th><th>Status</th></tr>${s.amc_due_60_days.map(x => `<tr><td>${esc(x.number)}</td><td>${esc(x.customer)}</td><td>${esc(x.end_date)}</td><td>${pill(x.renewal_status)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No AMC contracts end within 60 days.</td></tr>'}</table></div></div>`); } catch { /* the section is optional */ } };
})();
