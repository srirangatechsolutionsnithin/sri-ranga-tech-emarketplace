'use strict';
// Customer "Warranty & AMC" tab. Loaded after account.js; reuses api, esc, pill, table, openDlg, fail/toast, TABS and VIEWS.
// The server returns only this customer's records, without internal notes or staff details.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  const pl = s => String(s).replace(/_/g, ' '), plan = p => p === 'free_first_year' ? 'Free first year (end-to-end package)' : 'Paid plan';
  const profile = TABS.profile; delete TABS.profile; TABS.service = 'Warranty & AMC'; TABS.profile = profile; // keep Profile last
  const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10); // IST date; the server decides for real
  const CMSG = { claim_exists: 'A claim has already been raised for this product.', warranty_expired: 'The warranty for this product has ended.', not_resolved: 'Only a resolved claim can be reopened.', reopen_limit: 'This claim has been reopened the maximum number of times. Please raise a support request.', forbidden: 'Your role cannot raise warranty claims. Ask your organisation administrator or technical contact.' };
  VIEWS.service = async () => {
    const [a, w] = await Promise.all([api('GET', '/amc'), api('GET', '/warranties')]);
    $('#view').innerHTML = '<h2>Warranty &amp; AMC</h2>' + table(['AMC number', 'Plan', 'Period', 'Devices', 'Renewal', ''], a.items.map(x => `<tr><td>${esc(x.number)}</td><td>${esc(plan(x.plan))}</td><td>${esc(x.start_date)} to ${esc(x.end_date)}</td><td>${x.devices}</td><td>${pill(x.renewal_status)}</td><td><button class="btn s o" data-amc="${esc(x.id)}">Details</button></td></tr>`), 'No AMC contract is recorded for your account yet.')
      + table(['Product', 'Serial number', 'Warranty period', 'Claim'], w.items.map(x => `<tr><td>${esc(x.product_name)}${x.manufacturer_info ? `<div class="muted">${esc(x.manufacturer_info)}</div>` : ''}</td><td>${esc(x.serial_number || '')}</td><td>${esc(x.warranty_start)} to ${esc(x.warranty_end)}</td><td>${x.claim_status === 'none' ? (x.warranty_end >= today() ? `<button class="btn s o" data-claim="${esc(x.id)}" data-pn="${esc(x.product_name)}">Raise a claim</button>` : '<span class="muted">Warranty ended</span>') : pill(x.claim_status) + (x.claim_description ? `<div class="muted">${esc(x.claim_description)}</div>` : '') + (x.claim_status === 'resolved' && x.warranty_end >= today() ? `<div><button class="btn s o" data-claim="${esc(x.id)}" data-pn="${esc(x.product_name)}" data-mode="reopen">Reopen claim</button></div>` : '') + `<div><button class="btn s g" data-timeline="${esc(x.id)}" data-pn="${esc(x.product_name)}">Claim history</button></div>`}</td></tr>`), 'No warranty records are recorded for your account yet.');
  };
  document.addEventListener('click', async e => {
    const t = e.target.closest('button[data-timeline]'); if (!t) return; const d = $('#dlg');
    try {
      const r = await api('GET', '/warranties/' + encodeURIComponent(t.dataset.timeline) + '/timeline');
      d.innerHTML = `<h3>Claim history</h3><p class="muted">${esc(t.dataset.pn)}</p>` + (r.items.length ? `<table>${r.items.map(i => `<tr><td>${pill(i.status)}</td><td>${esc(when(i.at))}</td></tr>`).join('')}</table>` : '<p class="muted">No updates yet.</p>') + '<div class="row mt-16"><button class="btn o" data-close>Close</button></div>';
      openDlg(d);
    } catch (err) { toast(err.message || 'Could not load the history', true); }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('button[data-claim]'); if (!b) return; const d = $('#dlg');
    d.innerHTML = `<h3>${b.dataset.mode === 'reopen' ? 'Reopen your warranty claim' : 'Raise a warranty claim'}</h3><p class="muted">${esc(b.dataset.pn)}</p><form id="wc-f"><label>What is wrong? (10 to 1000 characters)<textarea name="description" rows="5" maxlength="1000" minlength="10" required></textarea></label><div class="row mt-12"><button class="btn">${b.dataset.mode === 'reopen' ? 'Reopen claim' : 'Send claim'}</button><button class="btn o" type="button" data-close>Cancel</button></div></form><p class="muted mt-12">Our team will review it and update the status here. For a repeat problem on a closed claim, raise a support request.</p>`;
    openDlg(d); d.querySelector('#wc-f').onsubmit = async ev => { ev.preventDefault(); const f = ev.target; f.querySelector('button').disabled = true; try { await api('POST', '/warranties/' + encodeURIComponent(b.dataset.claim) + (b.dataset.mode === 'reopen' ? '/reopen' : '/claim'), { description: f.description.value }); d.close(); toast(b.dataset.mode === 'reopen' ? 'Claim reopened' : 'Claim sent'); await VIEWS.service(); } catch (er) { toast(CMSG[er.message] || ('Error: ' + er.message)); f.querySelector('button').disabled = false; } };
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-amc]'); if (!b) return; b.disabled = true;
    try {
      const a = await api('GET', '/amc/' + encodeURIComponent(b.dataset.amc)), d = $('#dlg');
      d.innerHTML = `<h3>${esc(a.number)} ${pill(a.renewal_status)}</h3><p>${esc(plan(a.plan))} · ${esc(a.start_date)} to ${esc(a.end_date)}</p><p class="muted">Services: ${a.services.map(pl).map(esc).join(', ')}</p>
        <p><strong>Scope:</strong> ${esc(a.scope || '–')}</p><p><strong>Exclusions:</strong> ${esc(a.exclusions || '–')}</p><p><strong>Installation:</strong> ${esc(a.installation_details || '–')}</p>
        <h3 class="mt-20">Covered devices</h3><div class="tw"><table><tr><th>Device</th><th>Serial</th><th>Location</th></tr>${a.devices.map(x => `<tr><td>${esc(x.description)}</td><td>${esc(x.serial_number || '')}</td><td>${esc(x.location || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No devices listed.</td></tr>'}</table></div>
        <h3 class="mt-20">Service visits</h3><div class="tw"><table><tr><th>Date</th><th>Status</th><th>Summary</th></tr>${a.visits.map(v => `<tr><td>${esc(v.visit_date)}</td><td>${pill(v.status)}</td><td>${esc(v.summary || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No visits yet.</td></tr>'}</table></div><div class="row mt-16"><button class="btn o" data-close>Close</button></div>`;
      openDlg(d);
    } catch (er) { toast('Error: ' + er.message); } finally { b.disabled = false; }
  });
})();
