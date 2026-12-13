'use strict';
// Reports tab add-on: automatic report emails (weekly, monthly, quarterly, every six months, yearly) and a manual "Email this report" button.
// Loaded after admin.js and service.js; wraps VIEWS.reports and adds a section below it. The server enforces report:read and ownership.
(() => {
  if (typeof VIEWS === 'undefined' || typeof api !== 'function') return;
  const ERR = { too_many_schedules: 'You already have 10 schedules. Delete one first.', bad_range: 'The start date must not be after the end date.', range_too_long: 'Choose a range of at most one year.', validation_error: 'Check the email addresses (at most 5, separated by commas).', not_found: 'That schedule no longer exists.' };
  const bad = e => toast(ERR[e.message] || e.message + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : ''));
  const when = t => t ? new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '–';
  const list = s => String(s || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  const rp = VIEWS.reports;
  async function panel() {
    const v = $('#view'); if (!v) return; const d = await api('GET', '/admin/report-schedules');
    v.querySelector('#rs-panel')?.remove();
    v.insertAdjacentHTML('beforeend', `<div class="glass panel mt-16" id="rs-panel"><h3>Email this report</h3>
      <p class="muted">Sends the summary for the dates above (not margin or supplier spend) to the addresses you choose. Emails go out through the normal mail sender.</p>
      <div class="form"><label>Send to (comma separated; blank = ${esc(d.my_email)})<input id="rs-to" maxlength="300" placeholder="${esc(d.my_email)}"></label><label class="chk"><input id="rs-tocsv" type="checkbox" checked> Attach the figures as a CSV</label></div>
      <div class="row mt-12"><button class="btn s" type="button" data-rs="email">Email now</button></div>
      <h3 class="mt-16">Automatic report emails</h3>
      <p class="muted">Each email covers the previous complete period and is sent at 8:00 am India time: weekly on Mondays, monthly on the 1st, quarterly and every six months on 1 Jan/Apr/Jul/Oct and 1 Jan/Jul, yearly on 1 January.</p>
      <div class="tw"><table><tr><th>How often</th><th>Sent to</th><th>Next email</th><th>Last email</th><th></th></tr>${d.items.map(s => `<tr><td><select data-rsname data-id="${esc(s.id)}" aria-label="Report name"><option value="">No name</option>${d.names.map(n => `<option${n === s.name ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><br>${esc(s.label)}${s.active ? '' : ' <span class="pill">paused</span>'}${s.attach_csv ? ' <span class="pill">CSV</span>' : ''}</td><td>${esc(s.recipients.join(', '))}</td><td>${s.active ? esc(when(s.next_run_at)) : '–'}</td>
        <td>${s.last_run_at ? esc(when(s.last_run_at)) + '<br><span class="muted">' + esc(s.last_period || '') + ' · ' + esc(s.last_status || '') + '</span>' : esc(s.last_status || '–')}</td>
        <td><div class="row"><button class="btn s o" type="button" data-rs="send" data-id="${esc(s.id)}">Send now</button><button class="btn s o" type="button" data-rs="${s.active ? 'pause' : 'resume'}" data-id="${esc(s.id)}">${s.active ? 'Pause' : 'Resume'}</button><button class="btn s o" type="button" data-rs="csv" data-id="${esc(s.id)}" data-on="${s.attach_csv ? 1 : 0}">${s.attach_csv ? 'Stop CSV' : 'Attach CSV'}</button><button class="btn s o" type="button" data-rs="del" data-id="${esc(s.id)}">Delete</button></div></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No automatic emails set up yet.</td></tr>'}</table></div>
      <div class="form mt-12"><label>Name (optional)<select id="rs-n"><option value="">No name</option>${d.names.map(n => `<option>${esc(n)}</option>`).join('')}</select></label><label>How often<select id="rs-f">${d.frequencies.map(f => `<option value="${esc(f.id)}">${esc(f.label)}</option>`).join('')}</select></label><label>Send to (comma separated; blank = ${esc(d.my_email)})<input id="rs-r" maxlength="300" placeholder="${esc(d.my_email)}"></label><label class="chk"><input id="rs-csv" type="checkbox" checked> Attach the figures as a CSV</label></div>
      <div class="row mt-12"><button class="btn s" type="button" data-rs="add">Add automatic email</button></div></div>`);
  }
  VIEWS.reports = async () => { await rp(); try { await panel(); } catch (e) { /* the report itself still shows */ } };
  document.addEventListener('change', async e => { // pick a standard name for an automatic email
    const sel = e.target.closest('select[data-rsname]'); if (!sel) return; sel.disabled = true;
    try { await api('PATCH', '/admin/report-schedules/' + sel.dataset.id, { name: sel.value || null }); toast('Name updated.'); await panel(); } catch (er) { bad(er); sel.disabled = false; }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-rs]'); if (!b) return; b.disabled = true; const x = b.dataset.rs, id = b.dataset.id;
    try {
      if (x === 'email') {
        const o = { from: $('#rf')?.value, to: $('#rt')?.value }; const r = list($('#rs-to')?.value); if (r.length) o.recipients = r; o.attach_csv = !!$('#rs-tocsv')?.checked;
        if (!o.from || !o.to) toast('Choose the From and To dates first.'); else { const q = await api('POST', '/admin/reports/email', o); toast(`Report for ${q.from} to ${q.to} queued for ${q.queued} recipient${q.queued === 1 ? '' : 's'}.`); }
      } else if (x === 'add') { const o = { frequency: $('#rs-f').value, attach_csv: !!$('#rs-csv')?.checked }, r = list($('#rs-r').value); if (r.length) o.recipients = r; const nn = $('#rs-n')?.value.trim(); if (nn) o.name = nn; await api('POST', '/admin/report-schedules', o); toast('Automatic email added.'); await panel(); }
      else if (x === 'send') { const q = await api('POST', `/admin/report-schedules/${id}/send`, {}); toast(`Report for ${q.from} to ${q.to} queued for ${q.queued} recipient${q.queued === 1 ? '' : 's'}.`); }
      else if (x === 'pause' || x === 'resume') { await api('PATCH', '/admin/report-schedules/' + id, { active: x === 'resume' }); await panel(); }
      else if (x === 'csv') { await api('PATCH', '/admin/report-schedules/' + id, { attach_csv: b.dataset.on !== '1' }); await panel(); }
      else if (x === 'del') { if (confirm('Delete this automatic email?')) { await api('DELETE', '/admin/report-schedules/' + id); await panel(); } }
    } catch (er) { bad(er); } finally { b.disabled = false; }
  });
})();
