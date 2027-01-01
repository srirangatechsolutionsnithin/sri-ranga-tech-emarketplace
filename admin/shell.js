// Workspace navigation polish for the staff console: an icon on every section button and group headings.
// Purely presentational. The buttons, their data-tab values and click handling stay exactly as admin.js, trust.js,
// vendors.js, service.js and customers.js build them; if any of them rebuilds #nav, this re-decorates it.
(() => {
  'use strict';
  const nav = document.getElementById('nav');
  if (!nav || typeof MutationObserver === 'undefined') return;
  const I = d => `<svg class="ni" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
  const DOC = '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 13h6M10 17h4"/>';
  const ICON = {
    overview: I('<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'),
    rfqs: I(DOC),
    orders: I('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
    products: I('<rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/><path d="M7 7h.01M7 17h.01"/>'),
    vendors: I('<path d="M3 21V9l9-5 9 5v12M9 21v-6h6v6"/>'),
    customers: I('<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.6 3.1-6 7-6s7 2.4 7 6M17 5a3.5 3.5 0 0 1 0 7M22 20c0-2.6-1.6-4.5-4-5.4"/>'),
    support: I('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1"/><rect x="17" y="14" width="4" height="6" rx="1"/>'),
    service: I('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>'),
    assessments: I('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM8.5 12l2 2 3.5-4M8.5 17.5h7"/>'),
    payments: I('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>'),
    pricehistory: I('<path d="M3 17l5-5 4 4 8-9"/><path d="M15 7h5v5"/>'),
    receipts: I('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
    assets: I('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-8 9"/>'),
    stock: I('<path d="M3 8l9-5 9 5-9 5-9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>'),
    organisations: I('<rect x="4" y="3" width="10" height="18" rx="1.5"/><path d="M14 9h5a1 1 0 0 1 1 1v11h-6M8 7h2M8 11h2M8 15h2"/>'),
    solution: I('<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8 7l3 9M16 7l-3 9M8.5 6h7"/>'),
    framework: I('<path d="M4 5h16M4 12h16M4 19h16"/><path d="M8 3v4M15 10v4M10 17v4"/>'),
    reports: I('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>'),
    audit: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
    trust_verify: I('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
    trust_agree: I('<path d="M5 4h10l4 4v12H5z"/><path d="M9 14l2 2 4-4"/>'),
    trust_evidence: I(DOC),
    trust_compliance: I('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>')
  };
  const GROUPS = [['Overview', ['overview']], ['Sales', ['rfqs', 'customers', 'organisations', 'assessments', 'orders', 'payments']], ['Catalogue', ['products', 'vendors', 'pricehistory', 'stock', 'receipts', 'assets']], ['Service', ['support', 'service']], ['Solutions', ['solution', 'framework']], ['Insight', ['reports', 'audit']], ['Trust', ['trust_verify', 'trust_agree', 'trust_evidence', 'trust_compliance']]];
  const groupOf = k => GROUPS.find(g => g[1].includes(k));
  let busy = false;
  const decorate = () => {
    if (busy) return; busy = true;
    nav.querySelectorAll('.ng').forEach(n => n.remove());
    // tabs added by later scripts (vendors, customers, service) are slotted into their group so each heading appears once
    const rank = b => { const i = GROUPS.findIndex(g => g[1].includes(b.dataset.tab)); return i < 0 ? 99 : i; };
    const btns = [...nav.querySelectorAll('button[data-tab]')], sorted = btns.map((b, i) => [b, i]).sort((a, c) => rank(a[0]) - rank(c[0]) || a[1] - c[1]).map(x => x[0]);
    if (sorted.some((b, i) => b !== btns[i])) sorted.forEach(b => nav.appendChild(b));
    let last = null;
    nav.querySelectorAll('button[data-tab]').forEach(b => {
      const k = b.dataset.tab;
      if (ICON[k] && !b.querySelector('.ni')) b.insertAdjacentHTML('afterbegin', ICON[k]);
      const g = groupOf(k);
      if (g && g !== last) { const h = document.createElement('span'); h.className = 'ng'; h.setAttribute('aria-hidden', 'true'); h.textContent = g[0]; nav.insertBefore(h, b); last = g; }
    });
    mo.takeRecords(); busy = false;
  };
  const mo = new MutationObserver(decorate);
  mo.observe(nav, { childList: true });
  decorate();

  // ---- top bar: breadcrumb follows the active section, avatar shows the signed-in identity, header shortcuts ----
  const crumb = document.getElementById('crumb'), who = document.getElementById('who'), av = document.getElementById('av'), view = document.getElementById('view');
  const active = () => nav.querySelector('button.on');
  const label = b => b ? [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() : '';
  const initials = t => { const w = String(t || '').split(/[^A-Za-z0-9]+/).filter(Boolean); return ((w[0] || '?')[0] + (w.length > 1 ? w[1][0] : '')).toUpperCase(); };
  const syncTop = () => { const topBar = document.querySelector('.top'); if (topBar) topBar.classList.toggle('is-home', (active() || {}).dataset?.tab === 'overview'); if (crumb) { const l = label(active()); if (l) crumb.textContent = l; } if (av && who && !av.classList.contains('has-logo')) av.textContent = initials(who.textContent); };
  new MutationObserver(() => { syncTop(); pageHead(); }).observe(nav, { attributes: true, attributeFilter: ['class'], subtree: true });
  if (who) new MutationObserver(syncTop).observe(who, { childList: true, characterData: true, subtree: true });
  
  // ---- page header: kicker (section group) above the first heading of every screen; the home screen gets the hero band ----
  let wrapping = false;
  function pageHead() {
    if (wrapping || !view) return; const h = view.firstElementChild;
    if (!h || h.tagName !== 'H2') return; wrapping = true;
    const k = active() ? active().dataset.tab : '', g = groupOf(k), box = document.createElement('div');
    box.className = 'pg-hd' + '';
    if (g && g[0].toLowerCase() !== h.textContent.trim().toLowerCase()) { const kk = document.createElement('p'); kk.className = 'kicker'; kk.textContent = g[0]; box.appendChild(kk); }
    const sub = h.nextElementSibling && h.nextElementSibling.matches('p.muted') ? h.nextElementSibling : null;
    h.before(box); box.appendChild(h); if (sub) box.appendChild(sub);
    wrapping = false;
  }
  if (view) new MutationObserver(pageHead).observe(view, { childList: true });

  // ---- header identity (name over role), live indicator in the sidebar, avatar logo ----
  const idc = document.querySelector('.idc'), side = document.querySelector('aside.side'), whoBox = document.querySelector('.who');
  let idn = null;
  const paintIdentity = () => {
    if (!who || !idc) return; const parts = who.textContent.split(' \u00b7 ').map(x => x.trim()).filter(Boolean);
    if (!idn) { idn = document.createElement('span'); idn.className = 'idn'; idc.appendChild(idn); }
    const role = parts[1] || (document.body.dataset.portal === 'admin' ? '' : 'Customer account');
    idn.innerHTML = ''; const b = document.createElement('b'); b.textContent = parts[0] || ''; idn.appendChild(b);
    if (role) { const s = document.createElement('small'); s.textContent = role; idn.appendChild(s); }
    idc.title = who.textContent;
  };
  const paintLogo = () => {
    if (!av) return; const src = window.srtsLogo && window.srtsLogo.get();
    if (src) { av.textContent = ''; const im = document.createElement('img'); im.src = src; im.alt = ''; av.appendChild(im); av.classList.add('has-logo'); }
    else { av.classList.remove('has-logo'); av.textContent = initials(who ? who.textContent : ''); }
  };
  const moveLive = () => { const l = document.getElementById('live'); if (!l || !side) return; let f = side.querySelector('.side-live'); if (!f) { f = document.createElement('div'); f.className = 'side-live'; const tag = side.querySelector('.ptag'); if (tag) tag.after(f); else side.appendChild(f); } if (l.parentNode !== f) f.appendChild(l); };
  if (who) new MutationObserver(() => { paintIdentity(); paintLogo(); }).observe(who, { childList: true, characterData: true, subtree: true });
  if (whoBox) new MutationObserver(moveLive).observe(whoBox, { childList: true });
  addEventListener('srts-logo', paintLogo);
  paintIdentity(); paintLogo(); moveLive();

  // ---- tables: label every cell and switch a table to stacked cards when it does not fit its panel ----
  const labelTables = root => root.querySelectorAll('table').forEach(t => {
    const hr = [...t.rows].find(r => r.querySelector('th')); if (!hr) return; const heads = [...hr.cells].map(c => c.textContent.trim());
    [...t.rows].forEach(r => { if (r !== hr && !r.querySelector('th')) [...r.cells].forEach((c, i) => { if (!c.hasAttribute('data-label')) c.setAttribute('data-label', heads[i] || ''); }); });
  });
  // Only remeasure an already stacked table when its available width changes.
  // Temporarily removing data-stack collapses a long mobile list into a short
  // table; doing that on height-only ResizeObserver/browser-toolbar events jumps
  // the document scroll position and can create a resize feedback loop.
  const measured = new WeakMap();
  const fitTables = () => {
    if (!view) return;
    view.querySelectorAll('.tw table').forEach(t => {
      const width = t.parentElement.clientWidth;
      if (!width) return;
      if (t.hasAttribute('data-stack') && measured.get(t) === width) return;
      if (t.hasAttribute('data-stack')) t.removeAttribute('data-stack');
      if (t.scrollWidth > width + 1) t.setAttribute('data-stack', '');
      measured.set(t, width);
    });
  };
  let raf = 0, viewWidth = -1;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (view) labelTables(view); fitTables(); }); };
  const widthChanged = () => { const width = view?.clientWidth; if (viewWidth !== width) { viewWidth = width; schedule(); } };
  if (view) {
    new MutationObserver(schedule).observe(view, {childList:true,subtree:true});
    addEventListener('resize', widthChanged);
    if (window.ResizeObserver) new ResizeObserver(widthChanged).observe(view);
  }
  widthChanged();
  syncTop(); pageHead();
})();

// ---- Sub-tabs, actionable overview, account menu and the phone drawer ----
// Everything below reads and rearranges what the existing screens already drew; no request, route, query or handler is changed.
(() => {
  'use strict';
  const view = document.getElementById('view'), nav = document.getElementById('nav'); if (!view || !nav || typeof MutationObserver === 'undefined') return;
  const kids = sel => [...view.children].filter(n => n.matches(sel)), act = () => nav.querySelector('button.on'), esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const h3 = (n, re) => { const h = n.querySelector && n.querySelector('h3'); return !!h && re.test(h.textContent.trim()); };

  // --- sub-tabs: long screens are split into tabs by the heading of each block, so a late-added block (service report, email schedule, AMC requests) lands in its tab ---
  const SETS = {
    reports: [['sales', 'Sales & orders', n => n.matches('.grid.ov') || h3(n, /fulfilment/i)], ['gst', 'GST', n => h3(n, /^GST/)], ['perf', 'Products & suppliers', n => h3(n, /^(Product|Supplier) performance/)], ['margin', 'Margin', n => h3(n, /margin/i)], ['service', 'Service', n => h3(n, /^Service:/)], ['email', 'Email reports', n => n.id === 'rs-panel']],
    payments: [['list', 'Payments', n => !!n.querySelector('#pm-f') || (n.matches('.tw') && !n.matches('section'))], ['details', 'Receiving details', n => n.matches('section[aria-label="Receiving details"]')]],
    service: [['amc', 'AMC contracts', n => h3(n, /^AMC contracts/)], ['war', 'Warranty records', n => h3(n, /^Warranty records/)], ['req', 'Customer requests', n => n.id === 'ar-panel']],
    framework: [['check', 'Validation', n => h3(n, /^Validation/)], ['tax', 'Taxonomy', n => h3(n, /^Taxonomy/)], ['matrix', 'Resolution matrix', n => h3(n, /^Problem-resolution/)], ['map', 'Vendors & products', n => h3(n, /^(Vendors and brand|Product mappings)/)], ['scen', 'Scenarios', n => h3(n, /^Scenarios/)]],
    solution: [['req', 'Requirement', n => h3(n, /^(Customer.s words|Facts and|Clarifications)/)], ['cls', 'Classification', n => h3(n, /^MECE/)], ['ana', 'Analysis & survey', n => h3(n, /^(Root cause|Site survey)/)], ['crs', 'Specification', n => h3(n, /^Customer requirement specification/)], ['des', 'Design', n => h3(n, /^(Solution design|Design version)/)], ['aud', 'Approval', n => h3(n, /^Approval and audit/)]],
    assessdetail: [['ans', 'Answers', n => h3(n, /answers/i)], ['rec', 'Recommendations', n => h3(n, /^Recommendations/)], ['eq', 'Equipment', n => h3(n, /^Equipment/)], ['bud', 'Budget & survey', n => h3(n, /^(Budget|To confirm)/)]]
  };
  const SEL = {}; let busy = false, timer = 0;
  const setKey = () => { const m = kids('[data-set]')[0]; return m ? m.dataset.set : (act() || {}).dataset?.tab; };
  const paint = (bar, key) => {
    const panes = [...kids('.st-panel[data-set-key="' + key + '"]')], keys = panes.map(p => p.dataset.k), sel = keys.includes(SEL[key]) ? SEL[key] : keys[0];
    bar.querySelectorAll('[role=tab]').forEach(b => { const on = b.dataset.st === sel; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    panes.forEach(p => { p.hidden = p.dataset.k !== sel; });
  };
  const run = () => {
    if (busy) return; const key = setKey(), defs = SETS[key]; if (!defs) return; busy = true;
    try {
      let bar = kids('.subtabs[data-auto]')[0];
      const hits = [...view.children].filter(n => !n.matches('.subtabs,.st-panel,[data-set],.pg-hd,h2')).map(n => [n, defs.find(d => d[2](n))]).filter(x => x[1]);
      if (!bar) { if (new Set(hits.map(x => x[1][0])).size < 2) return; bar = document.createElement('div'); bar.className = 'subtabs'; bar.dataset.auto = ''; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Sections of this screen'); hits[0][0].before(bar); }
      for (const [n, d] of hits) {
        let p = kids('.st-panel[data-set-key="' + key + '"][data-k="' + d[0] + '"]')[0];
        if (!p) {
          p = document.createElement('div'); p.className = 'st-panel'; p.setAttribute('role', 'tabpanel'); p.dataset.k = d[0]; p.dataset.setKey = key; p.setAttribute('aria-labelledby', 'sta-' + key + '-' + d[0]);
          const idx = defs.indexOf(d), later = [...kids('.st-panel[data-set-key="' + key + '"]')].find(x => defs.findIndex(y => y[0] === x.dataset.k) > idx), last = [...kids('.st-panel[data-set-key="' + key + '"]')].pop();
          if (later) later.before(p); else (last || bar).after(p);
        }
        p.appendChild(n);
      }
      const have = defs.filter(d => kids('.st-panel[data-set-key="' + key + '"][data-k="' + d[0] + '"]')[0]);
      bar.innerHTML = have.map(d => `<button type="button" role="tab" id="sta-${key}-${d[0]}" data-st="${d[0]}">${esc(d[1])}</button>`).join('');
      paint(bar, key);
    } finally { busy = false; mo.takeRecords(); }
  };
  const mo = new MutationObserver(() => { if (timer) return; timer = 1; queueMicrotask(() => { timer = 0; run(); }); }); // a microtask runs before the browser paints, so the screen never shows the untabbed layout first
  mo.observe(view, { childList: true });
  view.addEventListener('click', e => { const b = e.target.closest('.subtabs[data-auto] [role=tab]'); if (!b) return; SEL[setKey()] = b.dataset.st; paint(b.parentElement, setKey()); });
  view.addEventListener('keydown', e => {
    const b = e.target.closest('.subtabs[data-auto] [role=tab]'); if (!b) return; const all = [...b.parentElement.querySelectorAll('[role=tab]')], i = all.indexOf(b);
    const n = e.key === 'ArrowRight' ? (i + 1) % all.length : e.key === 'ArrowLeft' ? (i + all.length - 1) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
    if (n >= 0) { e.preventDefault(); SEL[setKey()] = all[n].dataset.st; paint(b.parentElement, setKey()); all[n].focus(); }
  });

  // --- overview: every figure that has a home opens it; a "Needs attention" strip lists what is waiting. Figures are read from the tiles already drawn from /admin/stats ---
  const LINK = [[/^Pending RFQs/, 'rfqs'], [/^Draft quotations/, 'rfqs'], [/^Quotations awaiting/, 'rfqs'], [/^Open orders/, 'orders'], [/^Unpaid orders/, 'orders'], [/^Invoiced to date/, 'orders'], [/^Customers$/, 'customers'], [/^Tickets past/, 'support'], [/^AMC renewals/, 'service'], [/^Products low/, 'stock']];
  const ATT = [[/^Pending RFQs/, 'rfqs', 'pending RFQ', 'waiting for a quotation', 'Review RFQs'], [/^Unpaid orders/, 'orders', 'unpaid order', 'not yet paid', 'View unpaid'], [/^AMC renewals/, 'service', 'AMC renewal', 'due within 30 days', 'Review renewals'], [/^Tickets past/, 'support', 'support ticket', 'past the first-reply target', 'Open tickets'], [/^Products low/, 'stock', 'product', 'low on stock', 'Check stock']];
  const has = k => !!nav.querySelector('button[data-tab="' + k + '"]');
  // filtered deep links: "Pending RFQs" opens the RFQs already narrowed to the new ones, "Unpaid orders" the unpaid orders; a chip shows the filter and clears it
  const QF = l => /^Pending RFQ/i.test(l) ? 'status=pending' : /^Unpaid order/i.test(l) ? 'status=unpaid' : /^AMC renewal/i.test(l) ? 'filter=due_30d' : '';
  const QDEF = { rfqs: { 'status=pending': ['New RFQs waiting for a quotation', tr => /submitted/i.test(tr.cells[2]?.textContent || '')] }, service: { 'filter=due_30d': ['AMC contracts ending within 30 days', tr => { const m = (tr.cells[3]?.textContent || '').match(/to\s+(\d{4}-\d{2}-\d{2})/); if (!m) return false; const end = Date.parse(m[1]), now = Date.now(); return end >= now - 864e5 && end <= now + 30 * 864e5 && !/renewed|cancelled|lapsed/i.test(tr.cells[5]?.textContent || ''); }, 'AMC contracts'] }, orders: { 'status=unpaid': ['Unpaid orders', tr => /unpaid/i.test(tr.cells[4]?.textContent || '') && !/cancelled/i.test(tr.cells[3]?.textContent || '')] } };
  let want = ''; // the filter asked for by the last link, applied once that screen has drawn
  window.SRTSRecordFilter = key => QDEF[key]?.[want] ? want : '';
  const applyQf = () => {
    const tab = (act() || {}).dataset?.tab, def = want && QDEF[tab] && QDEF[tab][want]; kids('.fchip')[0]?.remove(); if (!def) return;
    if (def[2]) { const tabBtn = [...view.querySelectorAll('.subtabs [role=tab]')].find(b => /^AMC/i.test(b.textContent.trim())); if (tabBtn && tabBtn.getAttribute('aria-selected') !== 'true') tabBtn.click(); } const hd = def[2] && [...view.querySelectorAll('h3')].find(h => h.textContent.trim() === def[2]), t = hd ? hd.parentElement.querySelector('table') : view.querySelector('.tw table'); if (!t) return; let n = 0, all = 0;
    const server = t.hasAttribute('data-sr-server-page');
    t.querySelectorAll('tr').forEach(tr => { if (tr.querySelector('th') || tr.cells.length < 3) return; all++; const ok = def[1](tr); if (!server) tr.hidden = !ok; if (ok) n++; });
    const chip = document.createElement('div'); chip.className = 'fchip'; chip.innerHTML = `<span>Showing: <strong>${esc(def[0])}</strong>${server ? '' : ` · ${n} of ${all}`}</span><button type="button" class="btn s o" data-fclear>Show all</button>`;
    (view.querySelector('.pg-hd') || view.querySelector('h2'))?.after(chip);
  };
  view.addEventListener('click', e => { if (!e.target.closest('[data-fclear]')) return; want = ''; if (view.querySelector('table[data-sr-server-page]')) { go((act() || {}).dataset?.tab); return; } view.querySelectorAll('tr[hidden]').forEach(tr => { tr.hidden = false; }); kids('.fchip')[0]?.remove(); });
  document.addEventListener('click', e => { const a = e.target.closest('a[data-go]'); want = a && a.dataset.q ? a.dataset.q : ''; }, true);
  nav.addEventListener('click', e => { if (e.target.closest('button[data-tab]')) want = want && e.target.closest('button[data-tab]').dataset.tab in QDEF ? want : ''; }, true);
  new MutationObserver(() => { queueMicrotask(applyQf); }).observe(view, { childList: true });
  let attnN = 0, setBell = () => {}; // how many things wait for staff (read from the overview figures); the phone header bell shows it
  let ovBusy = false;
  const overview = () => {
    if (ovBusy || (act() || {}).dataset?.tab !== 'overview') return; const g = kids('.grid.ov')[0]; if (!g) return; ovBusy = true;
    try {
      const found = [];
      g.querySelectorAll('.tile').forEach(t => {
        const label = (t.querySelector('span') || {}).textContent?.trim() || '', val = (t.querySelector('b') || {}).textContent?.trim() || '', m = LINK.find(x => x[0].test(label));
        if (t.tagName === 'A' || !m || !has(m[1])) return;
        const a = document.createElement('a'); a.className = t.className + ' tile-link'; a.href = '/admin/#' + m[1] + (QF(label) ? '?' + QF(label) : ''); a.dataset.go = m[1]; if (QF(label)) a.dataset.q = QF(label);
        a.setAttribute('aria-label', label + ': ' + val + '. Open ' + (nav.querySelector('button[data-tab="' + m[1] + '"]').textContent.trim())); a.append(...t.childNodes); t.replaceWith(a);
      });
      g.querySelectorAll('.tile').forEach(t => { const label = (t.querySelector('span') || {}).textContent?.trim() || '', n = parseInt((t.querySelector('b') || {}).textContent, 10), m = ATT.find(x => x[0].test(label)); if (m && n > 0 && has(m[1])) found.push([m, n]); });
      kids('#attn')[0]?.remove();
      attnN = found.reduce((n, x) => n + x[1], 0); setBell();
      if (found.length) g.insertAdjacentHTML('beforebegin', `<section class="attn glass" id="attn" aria-label="Needs attention"><header class="attn-hd"><span class="attn-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.2v.1"/></svg></span><div><h3>Needs attention</h3><p class="muted">${found.length} ${found.length === 1 ? 'area has' : 'areas have'} work waiting</p></div><span class="attn-ct" title="Items waiting">${found.reduce((a, [, n]) => a + n, 0)}</span></header><ul>${found.map(([m, n]) => `<li><b class="attn-n">${n}</b><span class="attn-t"><strong>${m[2]}${n === 1 ? '' : 's'}</strong><small>${m[3]}</small></span><a class="btn s o" href="/admin/#${m[1]}${QF(m[2]) ? '?' + QF(m[2]) : ''}" data-go="${m[1]}"${QF(m[2]) ? ` data-q="${QF(m[2])}"` : ''}>${m[4]}</a></li>`).join('')}</ul></section>`);
    } finally { ovBusy = false; ovMo.takeRecords(); }
  };
  let ovT = 0; const ovMo = new MutationObserver(() => { if (ovT) return; ovT = 1; queueMicrotask(() => { ovT = 0; overview(); }); });
  ovMo.observe(view, { childList: true, subtree: true });
  document.addEventListener('click', e => { const a = e.target.closest('a[data-go]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); const b = nav.querySelector('button[data-tab="' + a.dataset.go + '"]'); if (b) b.click(); });
  const firstNav = new MutationObserver(() => { if (!nav.querySelector('button[data-tab]')) return; firstNav.disconnect(); const raw = decodeURIComponent(location.hash.slice(1)), h = raw.split('?')[0], q = raw.split('?')[1] || ''; const b = /^[a-z_]+$/.test(h) && nav.querySelector('button[data-tab="' + h + '"]'); if (b && QDEF[h] && QDEF[h][q]) want = q; if (b && !b.classList.contains('on')) b.click(); else if (b) applyQf(); });
  firstNav.observe(nav, { childList: true });

  // --- account menu: the avatar opens a small menu holding Sign out, so it is never next to a touch target by accident ---
  const idc = document.querySelector('.idc'), out = document.getElementById('out'), who = document.querySelector('.who');
  if (idc && out && who) {
    // the menu sits in a wrapper that hugs the profile button, so it always opens right beneath it
    const wrap = document.createElement('span'); wrap.className = 'um-wrap'; idc.before(wrap); wrap.appendChild(idc);
    idc.insertAdjacentHTML('beforeend', '<svg class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
    const menu = document.createElement('div'); menu.className = 'um glass'; menu.setAttribute('role', 'menu'); menu.id = 'um'; menu.hidden = true; out.setAttribute('role', 'menuitem'); menu.appendChild(out); wrap.appendChild(menu);
    idc.setAttribute('role', 'button'); idc.tabIndex = 0; idc.setAttribute('aria-haspopup', 'menu'); idc.setAttribute('aria-controls', 'um'); idc.setAttribute('aria-expanded', 'false');
    const set = open => { menu.hidden = !open; idc.setAttribute('aria-expanded', String(open)); if (open) out.focus(); };
    idc.addEventListener('click', () => set(menu.hidden)); idc.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); set(true); } });
    document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target) && !idc.contains(e.target)) set(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { set(false); idc.focus(); } });
  }

  // --- phone: Storefront, theme and profile move into the header row beside the "Admin console" badge, and the bar below the header goes away ---
  {
    const sideEl = document.querySelector('aside.side'), topEl = document.querySelector('header.top'), ptag = sideEl && sideEl.querySelector('.ptag');
    const mqp = window.matchMedia ? matchMedia('(max-width:47.99rem), (pointer:coarse) and (max-width:63.99rem)') : { matches: false };
    const sf = who && who.querySelector('a.btn'); if (sf) { sf.setAttribute('aria-label', 'Storefront'); sf.title = 'Storefront'; }
    const place = () => {
      if (!sideEl || !topEl || !who || !ptag) return;
      const sb = sideEl.querySelector('.subnav'), br = sideEl.querySelector('.brand');
      if (mqp.matches) { if (who.parentElement !== sideEl) sideEl.appendChild(who); if (sb && ptag.parentElement !== sb) sb.prepend(ptag); topEl.classList.add('moved'); }
      else { if (who.parentElement !== topEl) topEl.appendChild(who); if (br && ptag.parentElement !== sideEl) br.after(ptag); topEl.classList.remove('moved'); }
    };
    place(); if (mqp.addEventListener) mqp.addEventListener('change', place);
    // a "Needs attention" bell with a count (all screen sizes), and on phones a quick button to the main work queue that fills the free space beside the buttons (hidden by CSS on wider screens)
    if (who) {
      const go = document.createElement('button'); go.type = 'button'; go.className = 'who-go'; go.hidden = true;
      go.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg><span></span>';
      const bell = document.createElement('button'); bell.type = 'button'; bell.className = 'btn s o who-bell'; bell.title = 'Needs attention'; bell.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/></svg><span class="who-n" hidden></span>';
      who.prepend(go, bell);
      // the first work queue this role can open: quotation requests, else orders, else support
      const QUEUES = [['rfqs', 'RFQs'], ['orders', 'Orders'], ['support', 'Support']];
      const setGo = () => { const q = QUEUES.find(x => nav.querySelector('button[data-tab="' + x[0] + '"]')); go.hidden = !q; if (q) { go.dataset.tab = q[0]; go.querySelector('span').textContent = q[1]; go.setAttribute('aria-label', 'Open ' + q[1]); } };
      setGo(); new MutationObserver(setGo).observe(nav, { childList: true });
      setBell = () => { const n = bell.querySelector('.who-n'); n.hidden = !attnN; n.textContent = attnN > 99 ? '99+' : String(attnN); bell.setAttribute('aria-label', attnN ? 'Needs attention: ' + attnN + ' waiting' : 'Needs attention: nothing waiting'); }; setBell();
      go.addEventListener('click', () => nav.querySelector('button[data-tab="' + go.dataset.tab + '"]')?.click());
      bell.addEventListener('click', () => { const ov = nav.querySelector('button[data-tab="overview"]'); if (ov) ov.click(); setTimeout(() => document.getElementById('attn')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 450); });
    }
  }

  // --- phone: the section list becomes a slide-over drawer with a quick-jump filter (tablet and desktop keep their bars) ---
  const side = document.querySelector('aside.side'), sub = side && side.querySelector('.subnav'), brand = side && side.querySelector('.brand');
  if (side && sub && brand) {
    const tg = document.createElement('button'); tg.type = 'button'; tg.className = 'nav-toggle'; tg.setAttribute('aria-label', 'Open menu'); tg.setAttribute('aria-expanded', 'false'); tg.setAttribute('aria-controls', 'drawer'); tg.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    brand.after(tg); sub.id = 'drawer';
    const sc = document.createElement('div'); sc.className = 'nav-scrim'; sc.hidden = true; side.appendChild(sc);
    const q = document.createElement('div'); q.className = 'nav-search'; q.innerHTML = '<input type="search" placeholder="Jump to a section…" aria-label="Filter sections" autocomplete="off">'; sub.prepend(q);
    const inp = q.querySelector('input'), mq = window.matchMedia ? matchMedia('(max-width:47.99rem), (pointer:coarse) and (max-width:63.99rem)') : { matches: false };
    const filter = () => {
      const t = inp.value.trim().toLowerCase(); let head = null, any = false;
      [...nav.children].forEach(n => { if (n.classList.contains('ng')) { if (head) head.hidden = !any; head = n; any = false; } else { const show = !t || n.textContent.toLowerCase().includes(t); n.hidden = !show; if (show) any = true; } });
      if (head) head.hidden = !any;
    };
    const open = o => { document.body.classList.toggle('nav-open', o); tg.setAttribute('aria-expanded', String(o)); tg.setAttribute('aria-label', o ? 'Close menu' : 'Open menu'); sc.hidden = !o; if (o) inp.focus(); else { inp.value = ''; filter(); } };
    tg.addEventListener('click', () => open(!document.body.classList.contains('nav-open'))); sc.addEventListener('click', () => open(false));
    nav.addEventListener('click', e => { if (e.target.closest('button[data-tab]') && document.body.classList.contains('nav-open')) open(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { open(false); tg.focus(); } });
    inp.addEventListener('input', filter); new MutationObserver(filter).observe(nav, { childList: true });
    const wide = () => { if (!mq.matches && document.body.classList.contains('nav-open')) open(false); }; if (mq.addEventListener) mq.addEventListener('change', wide);
  }
})();
