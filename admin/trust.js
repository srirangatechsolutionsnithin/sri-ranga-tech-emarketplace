'use strict';
// Staff screens for GST review, agreements and eSign review, audit search and 4-hour log requests, and compliance monitoring.
// Loaded after admin.js; it reuses api, esc, when, toast, fail, openDlg, go, TABS, ROLE_TABS and VIEWS, and only adds tabs.
// The server enforces every permission; the tab lists below are a convenience.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return; // not the page this file expects: do nothing
  const $$ = s => [...document.querySelectorAll(s)];
  const tp = s => `<span class="pill ${esc(String(s).toLowerCase().replace(/\s+/g, '_'))}">${esc(String(s).replace(/_/g, ' ').toLowerCase())}</span>`;
  const note = (k, h) => `<div class="msg ${k}" role="status">${h}</div>`;
  const tbl = (head, rows, empty) => `<div class="glass panel tw"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.join('') || `<tr><td colspan="${head.length}" class="muted">${empty}</td></tr>`}</table></div>`;
  const ERR = { forbidden: 'Your role cannot do this.', note_required: 'Please write a note of at least 5 characters.', not_in_review: 'This item is no longer waiting for review.', agreement_kind_not_approved: 'This agreement type has not been approved for eSign yet (see Compliance decisions).',
    integration_not_enabled: 'This integration is not switched on.', invalid_pdf: 'Choose a valid PDF file.', second_approver_required: 'A different person must approve this step.', invalid_transition: 'That step is not allowed in the current state.', too_large: 'The file is too large.' };
  const msg = e => ERR[e.message] || e.message + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : '');
  const bad = e => toast(msg(e));
  const soft = p => p.catch(e => ({ __err: e.message === 'forbidden' ? 'Not available for your role.' : e.message }));
  const denied = x => x && x.__err ? `<p class="muted">${esc(x.__err)}</p>` : '';
  const hrs = (a, b) => ((new Date(b) - new Date(a)) / 36e5).toFixed(2);

  Object.assign(TABS, { trust_verify: 'GST review', trust_agree: 'Agreements & eSign', trust_evidence: 'Audit & log requests', trust_compliance: 'Compliance' });
  const add = (role, ...t) => { ROLE_TABS[role] = [...new Set([...(ROLE_TABS[role] || ['overview']), ...t])]; };
  add('super_admin', 'trust_verify', 'trust_agree', 'trust_evidence', 'trust_compliance'); add('auditor', 'trust_verify', 'trust_evidence', 'trust_compliance'); add('sales_manager', 'trust_verify');
  const nav = () => { const tabs = ROLE_TABS[me.role] || ['overview']; $('#nav').innerHTML = tabs.map(t => `<button data-tab="${t}">${TABS[t]}</button>`).join(''); $$('#nav button').forEach(b => { if (b.dataset.tab === tab) { b.classList.add('on'); b.setAttribute('aria-current', 'page'); } }); };
  if (typeof me !== 'undefined' && me) nav();

  const noteDialog = (title, intro, action) => {
    const d = $('#dlg'); d.innerHTML = `<h3>${esc(title)}</h3><p class="muted">${intro}</p><label>Note (required, kept in the audit trail)<textarea id="t-note" rows="3" maxlength="500"></textarea></label><div class="row"><button class="btn" data-x="go">Confirm</button><button class="btn o" data-close>Cancel</button></div>`;
    d.querySelector('[data-x="go"]').addEventListener('click', async ev => { const n = d.querySelector('#t-note').value.trim(); if (n.length < 5) return toast(ERR.note_required); ev.currentTarget.disabled = true; try { await action(n); d.close(); } catch (er) { bad(er); ev.currentTarget.disabled = false; } });
    openDlg(d);
  };

  // ---------- GST review + eSign review ----------
  VIEWS.trust_verify = async () => {
    const st = window.__tvStatus || 'REQUIRES_MANUAL_REVIEW';
    const q = await soft(api('GET', '/admin/verifications?status=' + encodeURIComponent(st)));
    const rows = (q.items || []).map(v => `<tr><td>${esc(v.organisation || '—')}<div class="muted">${esc(v.email)}</div></td><td>${esc(v.gstin)}</td><td>${esc(v.legal_name || '—')}${v.trade_name ? `<div class="muted">${esc(v.trade_name)}</div>` : ''}</td>
      <td>${tp(v.verification_status)}<div class="muted">${esc(String(v.failure_code || (v.name_match === false ? 'name_mismatch' : '')).replace(/_/g, ' '))}</div></td><td>${when(v.updated_at)}</td>
      <td>${v.verification_status === 'REQUIRES_MANUAL_REVIEW' ? `<button class="btn s" data-x="gst-ok" data-id="${esc(v.id)}">Approve</button> <button class="btn o s" data-x="gst-no" data-id="${esc(v.id)}">Reject</button>` : ''}</td></tr>`);
    $('#view').innerHTML = `<h2>GST verification review</h2><p class="muted">Items land here when the GST system's answer did not exactly match, for example a proprietor's personal name against the business name. Approving records that you checked it yourself; it does not unlock any privilege. GSTINs are masked.</p>
      <label>Show<select id="t-st">${['REQUIRES_MANUAL_REVIEW', 'VERIFIED', 'FAILED', 'PENDING', 'EXPIRED', 'CANCELLED'].map(s => `<option value="${s}" ${s === st ? 'selected' : ''}>${s.replace(/_/g, ' ').toLowerCase()}</option>`).join('')}</select></label>${denied(q)}
      ${tbl(['Customer', 'GSTIN', 'Registered name', 'Status', 'Updated', ''], rows, 'Nothing here.')}`;
  };
  document.addEventListener('change', e => { if (e.target.id === 't-st') { window.__tvStatus = e.target.value; go('trust_verify'); } });

  // ---------- agreements + eSign review ----------
  VIEWS.trust_agree = async () => {
    const [rv, dc] = await Promise.all([soft(api('GET', '/admin/esign/review')), soft(api('GET', '/admin/compliance/decisions'))]);
    const kinds = (dc.esignAllowedKinds || []);
    const rows = (rv.items || []).map(r => `<tr><td>${esc(r.title)}</td><td>${esc(String(r.error_code || '').replace(/_/g, ' '))}</td><td>${when(r.updated_at)}</td>
      <td class="row"><a class="btn o s" href="/api/v1/agreements/${esc(r.agreement_id)}/document?which=review" rel="noopener">Open signed copy</a><button class="btn s" data-x="es-ok" data-id="${esc(r.id)}">Approve</button><button class="btn o s" data-x="es-no" data-id="${esc(r.id)}">Reject</button></td></tr>`);
    $('#view').innerHTML = `<h2>Agreements and eSign</h2>
    <div class="glass panel"><h3>Send an agreement for signing</h3>${kinds.length ? '' : note('err', 'No agreement type is approved for eSign yet. Your advocate must decide which types may be signed electronically; then list them in <code>ESIGN_ALLOWED_AGREEMENT_KINDS</code>.')}
      <form id="t-ag" class="form" novalidate><label>Customer (search by email or organisation)<input id="t-cq" autocomplete="off" placeholder="type 3+ characters"></label><div id="t-cr" class="row"></div><input type="hidden" id="t-uid">
      <label>Agreement type<select id="t-kind" ${kinds.length ? '' : 'disabled'}>${kinds.map(k => `<option>${esc(k)}</option>`).join('')}</select></label><label>Title<input id="t-title" maxlength="200"></label>
      <label>PDF (up to 5 MB)<input id="t-pdf" type="file" accept="application/pdf"></label><div class="row"><button class="btn" ${kinds.length ? '' : 'disabled'}>Create agreement</button></div></form></div>
    <div class="glass panel"><h3>Signed copies waiting for your check</h3><p class="muted">The system could not fully confirm the signature (for example, no signature verifier is connected). Open the signed copy and check it in a PDF reader that validates signatures before you approve.</p>${denied(rv)}
      ${tbl(['Agreement', 'Why', 'Updated', ''], rows, 'Nothing waiting.')}</div>`;
  };
  let tmr = 0;
  document.addEventListener('input', e => {
    if (e.target.id !== 't-cq') return; clearTimeout(tmr); const v = e.target.value.trim(); const out = $('#t-cr'); if (v.length < 3) { out.innerHTML = ''; return; }
    tmr = setTimeout(async () => { try { const r = await api('GET', '/admin/customers/lookup?q=' + encodeURIComponent(v)); out.innerHTML = r.items.map(c => `<button type="button" class="btn o s" data-x="pick" data-id="${esc(c.id)}">${esc(c.email)}${c.organisation ? ' · ' + esc(c.organisation) : ''}</button>`).join('') || '<span class="muted">No match.</span>'; } catch (er) { out.innerHTML = `<span class="muted">${esc(msg(er))}</span>`; } }, 250);
  });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 't-ag') return; e.preventDefault();
    const uid = $('#t-uid').value, kind = $('#t-kind').value, title = $('#t-title').value.trim(), f = $('#t-pdf').files[0];
    if (!uid) return toast('Pick a customer first.'); if (title.length < 3) return toast('Add a title.'); if (!f) return toast('Choose a PDF.'); if (f.size > 5 * 1024 * 1024) return toast(ERR.too_large);
    const b = e.target.querySelector('button.btn:not([disabled])'); if (b) b.disabled = true;
    try {
      const r = await fetch(`/api/v1/admin/agreements?kind=${encodeURIComponent(kind)}&userId=${encodeURIComponent(uid)}&title=${encodeURIComponent(title)}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/pdf', 'x-csrf-token': csrf }, body: await f.arrayBuffer() });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'error_' + r.status), { detail: j.detail });
      toast('Agreement created. The customer can now review and sign it in their portal.'); go('trust_agree');
    } catch (er) { bad(er); if (b) b.disabled = false; }
  });

  // ---------- audit search + log requests ----------
  const CATS = ['application', 'authentication', 'authorization', 'security', 'api_integration', 'gst_verification', 'digilocker', 'document_access', 'esign', 'admin', 'infrastructure', 'deployment', 'business'];
  const evTable = items => tbl(['Time', 'Category', 'Event', 'Outcome', 'Request id'], items.map(a => `<tr><td>${when(a.at)}</td><td>${esc(a.category)}</td><td>${esc(a.event_type)}${a.error_code ? `<div class="muted">${esc(a.error_code)}</div>` : ''}</td><td>${tp(a.outcome)}</td><td class="muted">${window.SRTSRefs?.html(a.request_id || '', String(a.request_id || '').slice(0, 13), "request ID") ?? esc(String(a.request_id || '').slice(0, 13))}</td></tr>`), 'No events match.');
  let lastQuery = 'limit=25', lastVerifyHtml = ''; // kept so the 20-second live refresh does not wipe a search or a chain-check result
  VIEWS.trust_evidence = async () => {
    const [ev, lr] = await Promise.all([soft(api('GET', '/admin/audit/events?' + lastQuery)), soft(api('GET', '/admin/log-requests'))]);
    const rows = (lr.items || []).map(r => `<tr><td>${esc(r.reference)}</td><td>${tp(r.status)}</td><td>${when(r.received_at)}</td><td>${r.delivered_at ? hrs(r.received_at, r.delivered_at) + ' h' : '—'}</td>
      <td>${r.within_sla === true ? tp('within sla') : r.within_sla === false ? tp('late') : r.overdue ? tp('overdue') : `due ${when(r.deadline_at)}`}</td><td><button class="btn o s" data-x="lr-open" data-id="${esc(r.id)}">Open</button></td></tr>`);
    $('#view').innerHTML = `<h2>Audit and log requests</h2>
    <div class="glass panel"><h3>Search the audit trail</h3><form id="t-sf" class="row" novalidate><label>Category<select name="category"><option value="">any</option>${CATS.map(c => `<option>${c}</option>`).join('')}</select></label>
      <label>From<input name="from" type="datetime-local"></label><label>To<input name="to" type="datetime-local"></label><label>Request or correlation id<input name="rid" maxlength="120"></label><button class="btn">Search</button><button type="button" class="btn o" data-x="verify">Check chain integrity</button></form>
      <div id="t-vr">${lastVerifyHtml}</div><div id="t-res">${denied(ev)}${ev.items ? evTable(ev.items) : ''}</div></div>
    <div class="glass panel"><h3>Authority log requests (4-hour target)</h3><p class="muted">Use this when a legally authorised authority asks for logs. Each step is recorded with its own time and the clock runs from when the request was received. See the SOP in docs/compliance.</p>
      <div class="row"><button class="btn" data-x="lr-new">New request</button></div>${denied(lr)}${tbl(['Reference', 'Status', 'Received', 'Time taken', 'SLA', ''], rows, 'No requests yet.')}</div>`;
  };
  document.addEventListener('submit', async e => {
    if (e.target.id !== 't-sf') return; e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const p = new URLSearchParams({ limit: '100' });
    if (f.category) p.set('category', f.category); if (f.from) p.set('from', new Date(f.from).toISOString()); if (f.to) p.set('to', new Date(f.to).toISOString());
    try {
      const id = (f.rid || '').trim(); let items;
      if (id) { const a = new URLSearchParams(p), c = new URLSearchParams(p); a.set('requestId', id); c.set('correlationId', id); const [x, y] = await Promise.all([api('GET', '/admin/audit/events?' + a), api('GET', '/admin/audit/events?' + c)]); items = [...x.items, ...y.items.filter(i => !x.items.some(j => j.id === i.id))].sort((m, n) => n.id - m.id); }
      else items = (await api('GET', '/admin/audit/events?' + p)).items;
      lastQuery = p.toString(); if (id) lastQuery = ''; $('#t-res').innerHTML = evTable(items); if (!lastQuery) lastQuery = 'limit=25';
    } catch (er) { bad(er); }
  });
  const lrDialog = async id => {
    const r = await api('GET', '/admin/log-requests/' + id), d = $('#dlg'); const S = r.status;
    const next = { received: ['authorize', 'Authorise'], authorized: ['collect', 'Collect logs'], collected: ['review', 'Mark scope reviewed'], reviewed: ['generate', 'Generate export'] }[S];
    d.innerHTML = `<h3>${esc(r.reference)} ${tp(S)}</h3><p class="muted">${esc(r.authority)} · ${esc(r.legalBasis)}</p><p>Received ${when(r.receivedAt)} · due <b>${when(r.deadlineAt)}</b></p>
      <p class="muted">Scope: ${esc(JSON.stringify(r.scope))}</p>${(r.sourceGaps || []).length ? note('err', 'Sources not covered by the application (must be added by hand): ' + esc(r.sourceGaps.map(g => g.source || g.name || JSON.stringify(g)).join(', '))) : ''}
      ${r.files.length ? `<h4>Export files</h4><ul>${r.files.map(f => `<li><a href="/api/v1/admin/log-requests/${esc(r.id)}/files/${encodeURIComponent(f.file)}" rel="noopener">${esc(f.name)}</a> <span class="muted">${f.bytes != null ? f.bytes + ' bytes' : ''}</span></li>`).join('')}</ul><p class="muted">Files are encrypted. Share the key with the recipient separately. Manifest hash: <code>${esc(r.manifestSha256 || '')}</code></p>` : ''}
      <div class="row">${next ? `<button class="btn" data-x="lr-step" data-id="${esc(r.id)}" data-s="${next[0]}">${next[1]}</button>` : ''}${S === 'exported' ? `<button class="btn" data-x="lr-deliver" data-id="${esc(r.id)}">Record delivery</button>` : ''}${!['delivered', 'rejected', 'failed'].includes(S) ? `<button class="btn o" data-x="lr-reject" data-id="${esc(r.id)}">Reject request</button>` : ''}<button class="btn o" data-close>Close</button></div>`;
    openDlg(d);
  };

  // ---------- compliance ----------
  VIEWS.trust_compliance = async () => {
    const [s, dc] = await Promise.all([soft(api('GET', '/admin/compliance/summary')), soft(api('GET', '/admin/compliance/decisions'))]);
    const on = x => x && x.enabled ? tp('on') : tp('off');
    const tile = (a, b) => `<div class="glass tile"><b>${b}</b><span>${a}</span></div>`;
    const cnt = (l, k = 'status') => (l || []).map(x => `${esc(String(x[k]).replace(/_/g, ' ').toLowerCase())}: ${x.n}`).join(' · ') || '—';
    const body = s.__err ? denied(s) : `<div class="grid">${tile('Failed sign-ins (24 h)', s.security.failed_logins_24h)}${tile('High-severity events (24 h)', s.security.high_severity_24h)}${tile('Open log requests', s.logExports.open)}${tile('Overdue log requests', s.logExports.overdue)}${tile('Days of logs held', s.retention.daysHeld)}</div>
      <div class="glass panel"><h3>Integrations</h3>${tbl(['Service', 'State', 'Provider'], [['GST verification', s.providers.gst], ['DigiLocker', s.providers.digilocker], ['eSign', s.providers.esign]].map(([n, p]) => `<tr><td>${n}</td><td>${on(p)}</td><td>${esc(p.provider || '—')}</td></tr>`), '')}
      ${s.providers.esign.enabled && !s.providers.esign.signatureVerifier ? note('err', 'No signature verifier is connected, so every signed PDF goes to manual review.') : ''}</div>
      <div class="glass panel"><h3>Activity</h3><p><b>GST verifications:</b> ${cnt(s.gstVerifications)}</p><p><b>DigiLocker (30 days):</b> ${cnt(s.digilockerTransactions30d)}</p><p><b>eSign requests:</b> ${cnt(s.esignRequests)}</p>
      <p><b>Consents (latest per person and purpose):</b> ${(s.consents || []).map(c => `${esc(c.purpose.replace(/_/g, ' '))} ${esc(c.status)}: ${c.n}`).join(' · ') || '—'}</p>
      <p><b>Log requests delivered within 4 h:</b> ${s.logExports.delivered_in_sla} · <b>late:</b> ${s.logExports.delivered_late}</p>
      <p class="muted">Logs held since ${s.retention.oldestEventAt ? when(s.retention.oldestEventAt) : '—'}; target at least ${s.retention.configuredDays} days. External logs (web server, database, platform) are not counted here.</p></div>`;
    const dec = (dc.items || []).map(x => `<tr><td>${esc(x.area)}</td><td>${esc(x.question)}<div class="muted">${esc(x.effect)}</div></td><td>${esc(x.owner)}</td><td>${esc(x.gate)}</td></tr>`);
    $('#view').innerHTML = `<h2>Compliance</h2>${body}<div class="glass panel"><h3>Decisions still needed</h3><p class="muted">This is a checklist of who must decide what, taken from the India Compliance and Source Register. It does not record that anything has been decided; keep decisions in the Legal Review Register. Nothing here is legal advice.</p>${denied(dc)}${tbl(['Area', 'Question', 'Owner', 'Needed'], dec, '')}</div>`;
  };

  // ---------- actions ----------
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-x]'); if (!b) return; const d = b.dataset;
    try {
      if (d.x === 'gst-ok' || d.x === 'gst-no') noteDialog(d.x === 'gst-ok' ? 'Approve this GST registration' : 'Reject this GST registration', 'Say what you checked. The customer is not told the note.', async n => { await api('POST', `/admin/verifications/${d.id}/review`, { decision: d.x === 'gst-ok' ? 'approve' : 'reject', note: n }); toast('Saved.'); go('trust_verify'); });
      else if (d.x === 'es-ok' || d.x === 'es-no') noteDialog(d.x === 'es-ok' ? 'Approve this signed copy' : 'Reject this signed copy', d.x === 'es-ok' ? 'Approving marks the agreement as signed. Only approve after you checked the signature yourself.' : 'The agreement returns to “ready to sign” so the customer can try again.', async n => { await api('POST', `/admin/esign/requests/${d.id}/review`, { decision: d.x === 'es-ok' ? 'approve' : 'reject', note: n }); toast('Saved.'); go('trust_agree'); });
      else if (d.x === 'pick') { $('#t-uid').value = d.id; $('#t-cq').value = b.textContent; $('#t-cr').innerHTML = `<span class="muted">Selected: ${esc(b.textContent)}</span>`; }
      else if (d.x === 'verify') { b.disabled = true; const r = await api('GET', '/admin/audit/verify'); lastVerifyHtml = note(r.intact ? 'ok' : 'err', r.intact ? `Chain intact: ${r.checked} events checked.` : `<b>Chain broken</b> at event ${esc(r.firstBadId)}. Treat as a security incident and preserve evidence.`); $('#t-vr').innerHTML = lastVerifyHtml; b.disabled = false; }
      else if (d.x === 'lr-open') await lrDialog(d.id);
      else if (d.x === 'lr-step') { b.disabled = true; await api('POST', `/admin/log-requests/${d.id}/${d.s}`); toast('Done.'); await lrDialog(d.id); }
      else if (d.x === 'lr-reject') noteDialog('Reject log request', 'Give the reason (for example: outside scope or not lawful).', async n => { await api('POST', `/admin/log-requests/${d.id}/reject`, { reason: n }); toast('Request rejected.'); go('trust_evidence'); });
      else if (d.x === 'lr-deliver') { const dd = $('#dlg'); dd.innerHTML = `<h3>Record delivery</h3><label>Delivered to (name and channel)<input id="t-to" maxlength="200"></label><div class="row"><button class="btn" data-x="lr-deliver-go" data-id="${esc(d.id)}">Save</button><button class="btn o" data-close>Cancel</button></div>`; openDlg(dd); }
      else if (d.x === 'lr-deliver-go') { const to = $('#t-to').value.trim(); if (to.length < 3) return toast('Say who it was delivered to.'); b.disabled = true; await api('POST', `/admin/log-requests/${d.id}/deliver`, { deliveredTo: to }); $('#dlg').close(); toast('Delivery recorded.'); go('trust_evidence'); }
      else if (d.x === 'lr-new') {
        const dd = $('#dlg'); const now = new Date(), from = new Date(now - 30 * 864e5); const loc = x => new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
        dd.innerHTML = `<h3>New authority log request</h3><p class="muted">Only record a request after you have confirmed who sent it and that they are entitled to it.</p><label>Authority’s reference<input id="t-ref" maxlength="200"></label><label>Authority<input id="t-auth" maxlength="200"></label><label>Legal basis<input id="t-basis" maxlength="500"></label>
        <div class="row"><label>From<input id="t-f" type="datetime-local" value="${loc(from)}"></label><label>To<input id="t-t" type="datetime-local" value="${loc(now)}"></label></div><div class="row"><button class="btn" data-x="lr-create">Start the clock</button><button class="btn o" data-close>Cancel</button></div>`; openDlg(dd);
      }
      else if (d.x === 'lr-create') {
        const v = id => $(id).value.trim(), body = { reference: v('#t-ref'), authority: v('#t-auth'), legalBasis: v('#t-basis'), scope: { from: new Date($('#t-f').value).toISOString(), to: new Date($('#t-t').value).toISOString() } };
        if (body.reference.length < 3 || body.authority.length < 3 || body.legalBasis.length < 3) return toast('Please fill in all three fields.');
        b.disabled = true; const r = await api('POST', '/admin/log-requests', body); $('#dlg').close(); toast('Request recorded. The 4-hour clock has started.'); go('trust_evidence'); setTimeout(() => lrDialog(r.id).catch(() => {}), 300);
      }
    } catch (er) { bad(er); b.disabled = false; }
  });
})();
