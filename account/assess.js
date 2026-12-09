'use strict';
// Customer "Network assessment" tab (master prompt section 16): describe your network, get a clearly labelled preliminary summary, and start a quote from it.
// Loaded after requirements.js; reuses api, esc, when, toast, go, TABS, VIEWS and SRBasket. Nothing here is a survey result and nothing is priced.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  { const e = Object.entries(TABS); for (const [k] of e) delete TABS[k]; for (const [k, v] of e) { TABS[k] = v; if (k === 'requirements') TABS.assessment = 'Network assessment'; } if (!TABS.assessment) TABS.assessment = 'Network assessment'; }
  const BUDGETS = [['not_sure', 'Not sure yet'], ['under_1l', 'Under ₹1 lakh'], ['1l_5l', '₹1 to 5 lakh'], ['5l_15l', '₹5 to 15 lakh'], ['15l_50l', '₹15 to 50 lakh'], ['above_50l', 'Above ₹50 lakh']];
  const li = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const show = a => {
    const s = a.summary, v = $('#view');
    v.innerHTML = `<div class="row"><h2>Network assessment ${esc(a.number)}</h2><button class="btn s o" id="as-back" type="button">Back to assessments</button></div>
      <p class="muted" role="note">This is a preliminary summary built from the details you gave. It is a planning aid, not a survey result and not a quotation. Anything marked as an estimate is confirmed only after a site survey.</p>
      <section class="glass panel mt-12" aria-label="What you told us"><h3>What you told us</h3><dl class="kv">${s.provided.map(p => `<div><dt>${esc(p.label)}</dt><dd>${esc(p.value)}</dd></div>`).join('')}</dl></section>
      <section class="glass panel mt-12" aria-label="Assumptions we made"><h3>Assumptions we made</h3>${li(s.assumptions)}</section>
      <section class="glass panel mt-12" aria-label="Recommendations"><h3>Recommendations</h3>${li(s.recommendations)}</section>
      <section class="glass panel mt-12" aria-label="Equipment, planning estimate"><h3>Equipment (planning estimate)</h3><div class="tw"><table><thead><tr><th scope="col">Item</th><th scope="col">Estimate</th><th scope="col">Based on</th></tr></thead><tbody>${s.equipment.map(e => `<tr><td>${esc(e.item)}</td><td>${esc(e.quantity)}</td><td>${esc(e.basis)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="glass panel mt-12" aria-label="Approximate budget"><h3>Approximate budget</h3><p><b>${esc(s.budget.stated)}</b></p><p class="muted">${esc(s.budget.note)}</p></section>
      <section class="glass panel mt-12" aria-label="Needs a site survey"><h3>To be confirmed at a site survey</h3>${li(s.survey)}</section>
      <div class="row mt-12"><button class="btn" id="as-quote" type="button">Start a quote from this assessment</button><span class="muted">You choose the products; nothing is ordered for you.</span></div>`;
    $('#as-back').addEventListener('click', () => VIEWS.assessment());
    $('#as-quote').addEventListener('click', () => { try { localStorage.setItem(SRBasket.PLAN_KEY, JSON.stringify({ text: a.plan_text })); } catch { /* storage blocked: the notes are simply not pre-filled */ } if (typeof go === 'function') go('new'); });
  };
  const open = async id => { try { show(await api('GET', '/me/assessments/' + encodeURIComponent(id))); } catch (e) { toast('Could not open it: ' + (e.message || 'error')); } };
  const field = (id, label, extra = '') => `<label>${label}<input id="${id}" ${extra}></label>`, area = (id, label, max) => `<label>${label}<textarea id="${id}" rows="2" maxlength="${max}"></textarea></label>`;
  VIEWS.assessment = async () => {
    const d = await api('GET', '/me/assessments'), v = $('#view');
    v.innerHTML = `<h2>Network assessment</h2><p class="muted">Tell us about your network and we will prepare a preliminary summary: what you told us, our assumptions, recommendations, a planning estimate of equipment and what needs a site survey. You can then start a quote from it.</p>
      <section class="glass panel" aria-label="New assessment"><h3>New assessment</h3><form id="as-form" class="form" novalidate>
        ${field('as-org', 'Organisation name', 'maxlength="200" required')}
        ${field('as-users', 'Number of users', 'type="number" min="1" max="100000" required')}${field('as-loc', 'Number of locations', 'type="number" min="1" max="1000" value="1" required')}${field('as-floors', 'Number of floors (in total)', 'type="number" min="1" max="200" value="1" required')}
        ${field('as-net', 'Current internet connection', 'maxlength="500" placeholder="Provider and speed, if you know"')}${field('as-rtr', 'Current router / firewall', 'maxlength="300"')}${field('as-sw', 'Current switches', 'maxlength="300"')}
        ${area('as-wifi', 'Wi-Fi problems', 1000)}${area('as-out', 'Network outages', 1000)}${area('as-sec', 'Security concerns', 1000)}
        ${field('as-cam', 'CCTV cameras wanted', 'type="number" min="0" max="5000" value="0"')}${field('as-camn', 'CCTV notes', 'maxlength="500"')}
        ${area('as-srv', 'Server requirements', 1000)}
        <label>Budget range<select id="as-bud">${BUDGETS.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>${field('as-date', 'Preferred implementation date', 'type="date"')}
        <div class="row"><button class="btn" type="submit">Prepare summary</button></div></form></section>
      <section class="glass panel mt-12" aria-label="Your assessments"><h3>Your assessments</h3>${d.items.length ? `<ul>${d.items.map(a => `<li><button class="btn s o" type="button" data-as="${esc(a.id)}">${esc(a.number)}</button> ${esc(a.org_name)} <span class="muted">${esc(when(a.created_at))}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}</section>`;
    v.querySelectorAll('[data-as]').forEach(b => b.addEventListener('click', () => open(b.dataset.as)));
    $('#as-form').addEventListener('submit', async e => {
      e.preventDefault(); const n = id => $('#' + id).value.trim(), num = id => Number(n(id));
      const body = { org_name: n('as-org'), users_count: num('as-users'), locations: num('as-loc'), floors: num('as-floors'), cctv_cameras: n('as-cam') === '' ? 0 : num('as-cam'), budget_range: $('#as-bud').value };
      for (const [k, id] of [['internet', 'as-net'], ['router_firewall', 'as-rtr'], ['switches', 'as-sw'], ['wifi_problems', 'as-wifi'], ['outages', 'as-out'], ['security_concerns', 'as-sec'], ['cctv_notes', 'as-camn'], ['server_needs', 'as-srv'], ['preferred_date', 'as-date']]) if (n(id)) body[k] = n(id);
      if (!body.org_name || !(body.users_count >= 1) || !(body.locations >= 1) || !(body.floors >= 1)) return toast('Please enter the organisation name and the number of users, locations and floors.');
      try { show(await api('POST', '/me/assessments', body)); } catch (er) { toast('Could not prepare the summary: ' + (er.message || 'error')); }
    });
  };
})();
