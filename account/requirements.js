'use strict';
// Customer "Requirements" tab: describe a need, answer our questions, review and approve the written specification and the
// proposed solution. Loaded after account.js; reuses api, esc, pill, when, openDlg, toast, TABS, VIEWS and csrf.
// Customers see only what is shared with them here: no internal analysis, scores, costs or supplier terms.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  const MSG = { forbidden: 'Your role in the organisation cannot do this. Ask an organisation administrator or purchaser.', requirement_locked: 'This request is with Sri Ranga Tech Solutions now. Reply to a question or contact us to change it.', spec_not_open: 'This version is no longer waiting for your decision.', not_awaiting_decision: 'This proposal is not waiting for your decision.', survey_not_ready: 'The survey can be confirmed after our engineers have recorded and reviewed it.', invalid_request: 'Please check the details and try again.', already_answered: 'That question has already been answered.' };
  const say = er => toast((MSG[er.message] || ('Error: ' + (er.message || 'failed'))) + (er.detail && Array.isArray(er.detail) ? ' ' + er.detail.join('; ') : ''));
  const profile = TABS.profile; delete TABS.profile; TABS.requirements = 'Requirements'; TABS.profile = profile;
  const STATUS = { draft: 'Draft', submitted: 'Received', needs_clarification: 'We need more information', discovery: 'Being assessed', spec_pending_approval: 'Specification waiting for your approval', spec_approved: 'Specification approved', design: 'Solution being designed', in_review: 'Solution in technical review', design_approved: 'Solution approved', rfq_created: 'Quotation requested', closed: 'Closed', cancelled: 'Cancelled' };
  const st = s => `<span class="pill ${esc(s)}">${esc(STATUS[s] || s)}</span>`;
  const q = (label, id, type, opts) => `<label>${esc(label)}${type === 'select' && opts ? `<select data-q="${esc(id)}"><option value="">Not sure</option>${opts.map(o => `<option>${esc(o)}</option>`).join('')}</select>` : `<input data-q="${esc(id)}" maxlength="500"${type === 'number' ? ' inputmode="numeric"' : ''}>`}</label>`;
  let cur = null;
  // In-tab, customer-initiated draft from the public solution planner. Validate before showing;
  // no automatic API call, no file transfer and no bypass of the existing approvals.
  const PLAN_KEY = 'sr_solution_review_v1';
  const plannerDraft = () => {
    try {
      const d = JSON.parse(sessionStorage.getItem(PLAN_KEY) || 'null');
      if (!d || d.version !== 1 || !Number.isFinite(d.created) || d.created > Date.now() || Date.now() - d.created > 2 * 3600000
          || typeof d.title !== 'string' || d.title.length < 3 || d.title.length > 200
          || typeof d.description !== 'string' || d.description.length < 10 || d.description.length > 8000
          || !Number.isInteger(d.site_count) || d.site_count < 1 || d.site_count > 500
          || (d.user_count !== null && (!Number.isInteger(d.user_count) || d.user_count < 1 || d.user_count > 100000))) return null;
      return { title: d.title, description: d.description, site_count: d.site_count, user_count: d.user_count, answers: {} };
    } catch { return null; }
  };
  const clearPlannerDraft = () => { try { sessionStorage.removeItem(PLAN_KEY); } catch { /* private mode */ } };

  VIEWS.requirements = async () => { cur = null; await list(); };
  const list = async () => {
    cur = null; const l = (await api('GET', '/solution/requirements')).requirements;
    $('#view').innerHTML = `<h2>Requirements</h2><p class="muted">Tell us what you need to achieve. We assess it, agree a written specification with you, then propose a solution. Nothing is bought or installed until you approve in writing.</p>
      <div class="row"><button class="btn" data-rq="new">Describe a new requirement</button></div>
      ${plannerDraft() ? '<div class="glass panel"><h3>Draft from Solution Planner</h3><p>Review the preliminary sizing and requirements, then submit them to Sri Ranga. Nothing has been sent yet. Attach your PDF separately after submitting.</p><div class="row"><button class="btn" data-rq="planner-new">Review imported requirement</button><button class="btn o" data-rq="planner-clear">Discard imported draft</button></div></div>' : ''}
      <div class="glass panel"><div class="tw"><table><tr><th>Reference</th><th>Title</th><th>Status</th><th>Updated</th><th class="act"></th></tr>${l.map(r => `<tr><td>${esc(r.number)}</td><td>${esc(r.title)}</td><td>${st(r.status)}</td><td>${when(r.updated_at)}</td><td class="act"><button class="btn s" data-rq="open" data-id="${esc(r.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No requirements yet.</td></tr>'}</table></div></div>`;
  };

  // The requirement opens in the same pop-up window as a quotation or a request; the actions inside it swap the window's content and come back here.
  let busy = false;
  const dlgEl = $('#dlg'); dlgEl.addEventListener('close', () => { dlgEl.classList.remove('dv'); if (!busy && cur) { cur = null; if (typeof tab !== 'undefined' && tab === 'requirements') list().catch(() => {}); } });
  const detail = async id => {
    cur = id; const v = await api('GET', '/solution/requirements/' + encodeURIComponent(id)), r = v.requirement, editable = ['draft', 'needs_clarification'].includes(r.status);
    const sec = (t, b) => `<section class="dl-sec"><h4>${t}</h4>${b}</section>`, acts = a => `<div class="row dv-acts">${a}</div>`;
    let h = `<h3>${esc(r.number)} · ${esc(r.title)} ${st(r.status)}</h3>
      <div class="as-view">${sec('What you told us', `<p>${esc(r.description)}</p><dl class="kv as-told"><div><dt>Sites</dt><dd>${esc(r.site_count)}</dd></div>${r.user_count ? `<div><dt>Users</dt><dd>${esc(r.user_count)}</dd></div>` : ''}</dl>${editable ? acts(`<button class="btn s o" data-rq="edit">Add or change details</button>${r.status === 'draft' ? '<button class="btn s" data-rq="submit">Submit to Sri Ranga Tech Solutions</button>' : ''}`) : ''}`)}`;
    const open = v.clarifications.filter(c => !c.answer);
    if (v.clarifications.length) h += sec('Questions from our engineers', `<ul class="dv-list">${v.clarifications.map(c => `<li><strong>${esc(c.question)}</strong>${c.answer ? `<div>${esc(c.answer)}</div>` : `<div><button class="btn s" data-rq="answer" data-id="${esc(c.id)}">Answer</button></div>`}</li>`).join('')}</ul>${open.length ? '<p class="muted">We continue as soon as you answer.</p>' : ''}`);
    if (v.specifications.length) h += sec('Written specification of your requirement', v.specifications.map(s => `<div class="dv-item"><p><strong>Version ${s.version}</strong> ${pill(s.status)} ${s.approver_name ? '· approved by ' + esc(s.approver_name) + ', ' + esc(s.approver_role) : ''}</p>${acts(`<button class="btn s o" data-rq="spec" data-id="${esc(s.id)}">Read</button>${s.status === 'sent' ? `<button class="btn s" data-rq="specdec" data-id="${esc(s.id)}">Approve or ask for changes</button>` : ''}`)}</div>`).join('') + '<p class="muted">Work on the design starts only after you approve the specification. Any later change is handled as a change request.</p>');
    if (v.survey?.status === 'reviewed') h += sec('Confirm site survey', `<p>Our engineers have recorded what they found on site. Please check it and confirm it is accurate.</p>${v.survey.facts_to_confirm ? `<ul>${[].concat(v.survey.facts_to_confirm).map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}${acts('<button class="btn s" data-rq="svconf">Confirm survey facts</button>')}`);
    else if (v.survey) h += sec('Site survey', `<p>${pill(v.survey.status)} ${v.survey.needed ? 'A site survey is needed before we finalise the design.' : ''}</p>`);
    if (v.proposal) { const p = v.proposal; h += sec('Proposed solution', `<p>${esc(p.status)}</p><div class="tw"><table><tr><th>Item</th><th>Qty</th><th>Type</th><th>Needed</th></tr>${p.items.map(i => `<tr><td>${esc(i.description)}</td><td>${esc(i.qty)}</td><td>${esc(i.type)}</td><td>${i.required ? 'yes' : 'optional'}</td></tr>`).join('')}</table></div>
      ${p.assumptions.length ? `<h5 class="dv-sub">Assumptions</h5><ul>${p.assumptions.map(a => `<li>${esc(typeof a === 'string' ? a : JSON.stringify(a))}</li>`).join('')}</ul>` : ''}<h5 class="dv-sub">Before anything is bought</h5><ul>${p.approvals_needed.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
      ${p.decision ? `<p>Your decision: ${pill(p.decision)}</p>` : acts(`<button class="btn s" data-rq="propdec" data-id="${esc(p.id)}">Approve or decline</button>`)}`); }
    if (['draft', 'needs_clarification', 'submitted', 'discovery'].includes(r.status)) h += sec('Documents', `<ul>${v.files.map(f => `<li>${esc(f.name)}${f.label ? ' · ' + esc(f.label) : ''}</li>`).join('') || '<li class="muted">None attached.</li>'}</ul>${acts('<button class="btn s o" data-rq="file">Attach a document</button>')}<p class="muted">PDF, PNG or JPG. Please do not include passwords or access credentials.</p>`);
    h += '</div><div class="row dv-foot"><button class="btn o" data-rq="close">Close</button></div>';
    const d = $('#dlg'); d.innerHTML = h; d.classList.add('dv'); openDlg(d); d.scrollTop = 0;
  };

  const form = (title, body, ok, okLabel = 'Save') => new Promise(res => {
    const d = $('#dlg'); d.innerHTML = `<h3>${esc(title)}</h3>${body}<div class="row mt-16"><button class="btn" id="rq-ok">${okLabel}</button><button class="btn o" id="rq-no">Cancel</button></div>`; openDlg(d);
    d.querySelector('#rq-no').onclick = () => { d.close(); res(null); };
    d.querySelector('#rq-ok').onclick = async () => { try { const r = await ok(d); if (r !== false) { d.close(); res(r); } } catch (er) { say(er); } };
  });
  const v = (d, s) => d.querySelector(s).value.trim();
  const answers = d => Object.fromEntries([...d.querySelectorAll('[data-q]')].map(e => [e.dataset.q, e.value.trim()]).filter(([, x]) => x));
  const approver = '<label>Your full name<input id="ap-n" maxlength="200" autocomplete="name"></label><label>Your role in the organisation<input id="ap-r" maxlength="200"></label><label>Note (optional)<textarea id="ap-t" rows="2" maxlength="1000"></textarea></label><label><input id="ap-c" type="checkbox"> I am authorised to make this decision for my organisation.</label>';
  const ap = (d, decision) => { if (!d.querySelector('#ap-c').checked) { toast('Please confirm you are authorised.'); return null; } const n = v(d, '#ap-n'), r = v(d, '#ap-r'); if (n.length < 2 || r.length < 2) { toast('Enter your name and role.'); return null; } return { decision, approver_name: n, approver_role: r, ...(v(d, '#ap-t') ? { note: v(d, '#ap-t') } : {}), confirm: true }; };

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-rq]'); if (!b) return; const x = b.dataset.rq, id = b.dataset.id; b.disabled = true; busy = true;
    try {
      const P = '/solution/requirements/';
      if (x === 'open') await detail(id); else if (x === 'back') await detail(cur); else if (x === 'close') { cur = null; $('#dlg').close(); await list(); }
      else if (x === 'planner-clear') { clearPlannerDraft(); await list(); }
      else if (x === 'new' || x === 'planner-new' || x === 'edit') {
        const cur0 = x === 'edit' ? (await api('GET', P + cur)).requirement : x === 'planner-new' ? plannerDraft() : { title: '', description: '', site_count: 1, answers: {} };
        if (!cur0) { toast('The imported draft expired. Reopen the plan or describe your requirement manually.'); await list(); return; }
        let qs = []; if (x !== 'planner-new') try { qs = (await api('GET', '/solution/discovery-questions?text=' + encodeURIComponent(cur0.description || ''))).questions; } catch { /* questions are optional help */ }
        const body = `<p class="muted">Describe the problem or goal in your own words. Answer what you know; “not sure” is fine, we will check on site.</p><div class="form"><label>Short title<input id="rq-t" maxlength="200" value="${esc(cur0.title)}"></label><label>What do you need? What is going wrong?<textarea id="rq-d" rows="5" maxlength="8000">${esc(cur0.description)}</textarea></label><label>Number of sites<input id="rq-s" inputmode="numeric" value="${esc(cur0.site_count)}"></label><label>Number of users<input id="rq-u" inputmode="numeric" value="${esc(cur0.user_count || '')}"></label>
          <div id="rq-qs" class="form col-all">${qs.map(z => q(z.label, z.key, z.type, z.options)).join('')}</div></div><div class="row mt-12"><button class="btn s o" id="rq-more">Show questions for my description</button></div>`;
        const ok = async d => { const o = { title: v(d, '#rq-t'), description: v(d, '#rq-d'), site_count: Number(v(d, '#rq-s')) || 1, answers: answers(d) }; if (v(d, '#rq-u')) o.user_count = Number(v(d, '#rq-u')); if (o.title.length < 3 || o.description.length < 10) { toast('Add a title and describe your need.'); return false; } if (x !== 'edit') { const r = await api('POST', '/solution/requirements', { ...o, submit: true }); if (x === 'planner-new') clearPlannerDraft(); toast('Received as ' + r.number); cur = r.id; } else await api('PATCH', P + cur, o); };
        const p = form(x !== 'edit' ? 'Describe your requirement' : 'Update your requirement', body, ok, x !== 'edit' ? 'Submit' : 'Save');
        $('#dlg #rq-more').onclick = async () => { try { const t = v($('#dlg'), '#rq-d'); const r = await api('GET', '/solution/discovery-questions?text=' + encodeURIComponent(t)); const keep = answers($('#dlg')); $('#rq-qs').innerHTML = r.questions.map(z => q(z.label, z.key, z.type, z.options)).join(''); for (const [k, val] of Object.entries(keep)) { const el = $(`#rq-qs [data-q="${k}"]`); if (el) el.value = val; } } catch (er) { say(er); } };
        if (await p) await detail(cur);
      }
      else if (x === 'submit') { await api('PATCH', P + cur, { submit: true }); toast('Submitted'); await detail(cur); }
      else if (x === 'answer') { if (await form('Your answer', '<label>Answer<textarea id="rq-a" rows="4" maxlength="4000"></textarea></label>', async d => { if (!v(d, '#rq-a')) { toast('Write your answer.'); return false; } await api('POST', `${P}${cur}/clarifications/${id}/answer`, { answer: v(d, '#rq-a') }); })) { toast('Thank you'); await detail(cur); } }
      else if (x === 'spec') { const s = (await api('GET', P + cur)).specifications.find(z => z.id === id), c = s.content; const d = $('#dlg'); d.innerHTML = `<h3>Specification version ${s.version}</h3><p class="muted">${esc(c.status_note || '')}</p><dl class="kv">${[['Business goal', c.business_goal], ['Users now', c.users?.now], ['Critical applications', c.critical_applications], ['Budget and timeline', c.budget_and_timeline && [c.budget_and_timeline.budget, c.budget_and_timeline.timeline].filter(Boolean).join(' · ')], ['Open questions', (c.open_questions || []).join('; ')], ['To confirm at survey', (c.to_confirm_at_survey || []).join('; ')], ['Change control', c.change_control]].filter(([, y]) => y).map(([k, y]) => `<div><dt>${esc(k)}</dt><dd>${esc(y)}</dd></div>`).join('')}</dl><h4>Requirements</h4><ul>${(c.requirements || []).map(r => `<li>${window.SRTSRefs?.html(r.id, r.id, "requirement ID") ?? esc(r.id)}: ${esc(r.statement)}</li>`).join('')}</ul><div class="row"><button class="btn o" data-rq="back">Back to the requirement</button></div>`; openDlg(d); }
      else if (x === 'specdec') {
        const dec = await new Promise(res => { const d = $('#dlg'); d.innerHTML = `<h3>Specification decision</h3><p class="muted">Approving confirms this text describes your requirement. We start designing only after your approval.</p>${approver}<div class="row mt-16"><button class="btn" data-dec="approved">Approve</button><button class="btn o" data-dec="rejected">Ask for changes</button><button class="btn o" data-dec="">Cancel</button></div>`; openDlg(d); d.onclick = async ev => { const t = ev.target.closest('[data-dec]'); if (!t) return; if (!t.dataset.dec) { d.close(); return res(null); } const o = ap(d, t.dataset.dec); if (!o) return; try { await api('POST', `${P}${cur}/specifications/${id}/decision`, o); d.close(); res(o.decision); } catch (er) { say(er); } }; });
        if (dec) { toast(dec === 'approved' ? 'Specification approved' : 'We will revise it'); await detail(cur); }
      }
      else if (x === 'svconf') { if (await form('Confirm survey facts', '<label>Your full name<input id="sv-n" maxlength="200"></label><label><input id="sv-c" type="checkbox"> The survey facts above are accurate and I am authorised to confirm them.</label>', async d => { if (!d.querySelector('#sv-c').checked || v(d, '#sv-n').length < 2) { toast('Enter your name and tick the confirmation.'); return false; } await api('POST', `${P}${cur}/survey/confirm`, { confirmed_by_name: v(d, '#sv-n'), confirm: true }); }, 'Confirm')) { toast('Thank you'); await detail(cur); } }
      else if (x === 'propdec') {
        const dec = await new Promise(res => { const d = $('#dlg'); d.innerHTML = `<h3>Proposal decision</h3><p class="muted">Approving agrees the technical approach only. Pricing comes in a separate quotation, and nothing is bought until you accept it and place a purchase order.</p>${approver}<div class="row mt-16"><button class="btn" data-dec="approved">Approve</button><button class="btn o" data-dec="declined">Decline</button><button class="btn o" data-dec="">Cancel</button></div>`; openDlg(d); d.onclick = async ev => { const t = ev.target.closest('[data-dec]'); if (!t) return; if (!t.dataset.dec) { d.close(); return res(null); } const o = ap(d, t.dataset.dec); if (!o) return; try { await api('POST', `${P}${cur}/proposals/${id}/decision`, o); d.close(); res(o.decision); } catch (er) { say(er); } }; });
        if (dec) { toast('Recorded'); await detail(cur); }
      }
      else if (x === 'file') { await form('Attach a document', '<label>PDF, PNG or JPG, up to 5 MB<input id="rq-f" type="file" accept=".pdf,.png,.jpg,.jpeg"></label><label>What is it?<input id="rq-l" maxlength="120"></label>', async d => { const f = d.querySelector('#rq-f').files[0]; if (!f) { toast('Choose a file.'); return false; } if (f.size > 5 * 1024 * 1024) { toast('File is larger than 5 MB.'); return false; } const r = await fetch(`/api/v1/solution/requirements/${encodeURIComponent(cur)}/files`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-csrf-token': csrf, 'x-filename': encodeURIComponent(f.name), 'x-label': v(d, '#rq-l') }, body: new Uint8Array(await f.arrayBuffer()) }); if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'upload_failed'); } }, 'Upload'); await detail(cur); }
    } catch (er) { say(er); } finally { b.disabled = false; busy = false; if (cur && !$('#dlg').open) await detail(cur).catch(() => {}); }
  });
})();
