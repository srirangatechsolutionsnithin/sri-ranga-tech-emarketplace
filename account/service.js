'use strict';
// Customer "Warranty & AMC" tab. Loaded after account.js; reuses api, esc, pill, table, openDlg, fail/toast, TABS and VIEWS.
// The server returns only this customer's records, without internal notes or staff details.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  const pl = s => String(s).replace(/_/g, ' '), plan = p => p === 'free_first_year' ? 'Free first year (end-to-end package)' : 'Paid plan';
  const profile = TABS.profile; delete TABS.profile; TABS.service = 'Warranty & AMC'; TABS.profile = profile; // keep Profile last
  VIEWS.service = async () => {
    const [a, w] = await Promise.all([api('GET', '/amc'), api('GET', '/warranties')]);
    $('#view').innerHTML = '<h2>Warranty &amp; AMC</h2>' + table(['AMC number', 'Plan', 'Period', 'Devices', 'Renewal', ''], a.items.map(x => `<tr><td>${esc(x.number)}</td><td>${esc(plan(x.plan))}</td><td>${esc(x.start_date)} to ${esc(x.end_date)}</td><td>${x.devices}</td><td>${pill(x.renewal_status)}</td><td><button class="btn s o" data-amc="${esc(x.id)}">Details</button></td></tr>`), 'No AMC contract is recorded for your account yet.')
      + table(['Product', 'Serial number', 'Warranty period', 'Claim'], w.items.map(x => `<tr><td>${esc(x.product_name)}${x.manufacturer_info ? `<div class="muted">${esc(x.manufacturer_info)}</div>` : ''}</td><td>${esc(x.serial_number || '')}</td><td>${esc(x.warranty_start)} to ${esc(x.warranty_end)}</td><td>${pill(x.claim_status)}</td></tr>`), 'No warranty records are recorded for your account yet.');
  };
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
