'use strict';
// Customer "Network assessment" tab (master prompt section 16): describe your network, get a clearly labelled preliminary summary, and start a quote from it.
// Loaded after requirements.js; reuses api, esc, when, toast, go, TABS, VIEWS and SRBasket. Nothing here is a survey result and nothing is priced.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  { const e = Object.entries(TABS); for (const [k] of e) delete TABS[k]; for (const [k, v] of e) { TABS[k] = v; if (k === 'requirements') TABS.assessment = 'Network assessment'; } if (!TABS.assessment) TABS.assessment = 'Network assessment'; }
  const BUDGETS = [['not_sure', 'Not sure yet'], ['under_1l', 'Under ₹1 lakh'], ['1l_5l', '₹1 to 5 lakh'], ['5l_15l', '₹5 to 15 lakh'], ['15l_50l', '₹15 to 50 lakh'], ['above_50l', 'Above ₹50 lakh']];
  const li = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  // The details open in a popup, the same way Quotations and Requests do, with the list kept behind it.
  const sc = (t, body) => `<section class="dl-sec"><h4>${t}</h4>${body}</section>`;
  const show = a => {
    const s = a.summary, d = $('#dlg');
    d.innerHTML = `<h3>Network assessment ${esc(a.number)}</h3>
      <p class="muted" role="note">A preliminary summary built from the details you gave. It is a planning aid, not a survey result and not a quotation. Anything marked as an estimate is confirmed only after a site survey.</p>
      <div class="cd-grid as-view">
      ${sc('What you told us', `<dl class="kv as-told">${s.provided.map(p => `<div><dt>${esc(p.label)}</dt><dd>${esc(p.value)}</dd></div>`).join('')}</dl>`)}
      ${sc('Assumptions we made', li(s.assumptions))}
      ${sc('Recommendations', li(s.recommendations))}
      ${sc('Equipment (planning estimate)', `<div class="tw"><table><thead><tr><th scope="col">Item</th><th scope="col">Estimate</th><th scope="col">Based on</th></tr></thead><tbody>${s.equipment.map(e => `<tr><td>${esc(e.item)}</td><td>${esc(e.quantity)}</td><td>${esc(e.basis)}</td></tr>`).join('')}</tbody></table></div>`)}
      ${sc('Approximate budget', `<p><b>${esc(s.budget.stated)}</b></p><p class="muted">${esc(s.budget.note)}</p>`)}
      ${sc('To be confirmed at a site survey', li(s.survey))}
      </div>
      <div class="row"><span class="muted">You choose the products; nothing is ordered for you.</span>${a.mine === false ? '' : '<button class="btn s o" id="as-del" type="button">Delete</button><button class="btn s o" id="as-edit" type="button">Edit answers</button>'}<button class="btn" id="as-quote" type="button">Start a quote</button><button class="btn o" id="as-back" type="button">Close</button></div>`;
    openDlg(d);
    $('#as-back').addEventListener('click', () => { d.close(); });
    $('#as-edit')?.addEventListener('click', async () => { try { const x = await api('GET', '/me/assessments/' + encodeURIComponent(a.id)); d.close(); editForm(x); } catch (e) { toast('Could not open it: ' + (e.message || 'error')); } });
    $('#as-del')?.addEventListener('click', async () => { if (!confirm('Delete this assessment? This cannot be undone.')) return; try { await api('DELETE', '/me/assessments/' + encodeURIComponent(a.id)); d.close(); toast('Assessment deleted.'); VIEWS.assessment(); } catch (e) { toast('Could not delete it: ' + (e.message || 'error')); } });
    $('#as-quote').addEventListener('click', async () => {
      // The customer's own assessment goes straight into their account planning note (no import prompt: it is not a guest note from the device).
      const text = String(a.plan_text || '').slice(0, 2000); let saved = false;
      try { await saveWorkspace('plan_note', text); saved = true; } catch { /* unavailable or changed on another device: fall back to the device note, which the quote screen offers to import */ }
      if (!saved) try { localStorage.setItem(SRBasket.PLAN_KEY, JSON.stringify({ text })); } catch { /* storage blocked: the notes are simply not pre-filled */ }
      d.close(); if (typeof go === 'function') go('new');
    });
  };
  const open = async id => { try { show(await api('GET', '/me/assessments/' + encodeURIComponent(id))); } catch (e) { toast('Could not open it: ' + (e.message || 'error')); } };
  const val = v => v === null || v === undefined ? '' : esc(String(v));
  const field = (id, label, extra = '', v) => `<label>${label}<input id="${id}" ${extra} value="${val(v)}"></label>`, area = (id, label, max, v) => `<label>${label}<textarea id="${id}" rows="2" maxlength="${max}">${val(v)}</textarea></label>`;
  const sec = (n, title, hint, body) => `<fieldset class="fs"><legend><span class="fs-n" aria-hidden="true">${n}</span><span class="fs-t">${title}<small>${hint}</small></span></legend><div class="form fs-body">${body}</div></fieldset>`;
  const formHtml = (v = {}, edit = false) => `<form id="as-form" class="as-form" novalidate>
        ${sec(1, 'About your organisation', 'Who you are and how big the network is', `${field('as-org', 'Organisation name', 'maxlength="200" required', v.org_name)}${field('as-users', 'Number of users', 'type="number" min="1" max="100000" required', v.users_count)}${field('as-loc', 'Number of locations', 'type="number" min="1" max="1000" required', v.locations ?? 1)}${field('as-floors', 'Number of floors (in total)', 'type="number" min="1" max="200" required', v.floors ?? 1)}`)}
        ${sec(2, 'What you have today', 'Your current internet and equipment, if you know it', `${field('as-net', 'Current internet connection', 'maxlength="500" placeholder="Provider and speed, if you know"', v.internet)}${field('as-rtr', 'Current router / firewall', 'maxlength="300"', v.router_firewall)}${field('as-sw', 'Current switches', 'maxlength="300"', v.switches)}`)}
        ${sec(3, 'Problems and concerns', 'Tell us what is not working', `${area('as-wifi', 'Wi-Fi problems', 1000, v.wifi_problems)}${area('as-out', 'Network outages', 1000, v.outages)}${area('as-sec', 'Security concerns', 1000, v.security_concerns)}`)}
        ${sec(4, 'CCTV and servers', 'Optional', `${field('as-cam', 'CCTV cameras wanted', 'type="number" min="0" max="5000"', v.cctv_cameras ?? 0)}${field('as-camn', 'CCTV notes', 'maxlength="500"', v.cctv_notes)}${area('as-srv', 'Server requirements', 1000, v.server_needs)}`)}
        ${sec(5, 'Budget and timing', 'Helps us size the recommendation', `<label>Budget range<select id="as-bud">${BUDGETS.map(([k, t]) => `<option value="${k}" ${k === (v.budget_range || 'not_sure') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>${field('as-date', 'Preferred implementation date', 'type="date"', v.preferred_date)}`)}
        <div class="row as-actions"><button class="btn" type="submit">${edit ? 'Save and rebuild summary' : 'Prepare summary'}</button>${edit ? '<button class="btn s o" id="as-cancel" type="button">Cancel</button>' : ''}</div></form>`;
  const wire = editId => {
    $('#as-form').addEventListener('submit', async e => {
      e.preventDefault(); const n = id => $('#' + id).value.trim(), num = id => Number(n(id));
      const body = { org_name: n('as-org'), users_count: num('as-users'), locations: num('as-loc'), floors: num('as-floors'), cctv_cameras: n('as-cam') === '' ? 0 : num('as-cam'), budget_range: $('#as-bud').value };
      for (const [k, id] of [['internet', 'as-net'], ['router_firewall', 'as-rtr'], ['switches', 'as-sw'], ['wifi_problems', 'as-wifi'], ['outages', 'as-out'], ['security_concerns', 'as-sec'], ['cctv_notes', 'as-camn'], ['server_needs', 'as-srv'], ['preferred_date', 'as-date']]) if (n(id)) body[k] = n(id);
      if (!body.org_name || !(body.users_count >= 1) || !(body.locations >= 1) || !(body.floors >= 1)) return toast('Please enter the organisation name and the number of users, locations and floors.');
      try { const r = await (editId ? api('PUT', '/me/assessments/' + encodeURIComponent(editId), body) : api('POST', '/me/assessments', body)); pickSub('assessment', 'list'); await VIEWS.assessment(); show(r); } catch (er) { toast('Could not prepare the summary: ' + (er.message || 'error')); }
    });
  };
  const editForm = a => { $('#view').innerHTML = `<h2>Edit assessment ${esc(a.number)}</h2><section class="glass panel" aria-label="Edit assessment">${formHtml(a, true)}</section>`; wire(a.id); $('#as-cancel').addEventListener('click', async () => { pickSub('assessment', 'list'); await VIEWS.assessment(); open(a.id); }); };
  const BL = Object.fromEntries(BUDGETS);
  const listHtml = items => table(['Reference', 'Organisation', 'Users', 'Locations', 'Budget', 'Created', ''], items.map(a => `<tr><td>${esc(a.number)}</td><td>${esc(a.org_name)}</td><td>${esc(a.users_count)}</td><td>${esc(a.locations)}</td><td>${esc(BL[a.budget_range] || 'Not sure yet')}</td><td>${esc(when(a.created_at))}${a.by ? `<br><span class="muted">by ${esc(a.by)}</span>` : ''}</td><td><button class="btn s o" type="button" data-as="${esc(a.id)}">View</button></td></tr>`), 'No assessments yet. Use New assessment to create your first one.');
  VIEWS.assessment = async () => {
    const d = await api('GET', '/me/assessments'), v = $('#view');
    v.innerHTML = `<h2>Network assessment</h2><p class="muted">Tell us about your network and we will prepare a preliminary summary: what you told us, our assumptions, recommendations, a planning estimate of equipment and what needs a site survey. You can then start a quote from it.</p><div id="st-host"></div>`;
    subTabs('assessment', $('#st-host'), [['new', 'New assessment'], ['list', 'Your assessments', d.items.length]],
      k => k === 'new' ? `<section class="glass panel" aria-label="New assessment"><h3>New assessment</h3>${formHtml()}</section>` : listHtml(d.items),
      (k, p) => { if (k === 'new') wire(null); else p.querySelectorAll('[data-as]').forEach(b => b.addEventListener('click', () => open(b.dataset.as))); });
  };
})();
