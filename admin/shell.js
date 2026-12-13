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
  const GROUPS = [['Overview', ['overview']], ['Sales', ['rfqs', 'customers', 'organisations', 'assessments', 'orders', 'payments']], ['Catalogue', ['products', 'vendors', 'pricehistory', 'stock', 'receipts']], ['Service', ['support', 'service']], ['Solutions', ['solution', 'framework']], ['Insight', ['reports', 'audit']], ['Trust', ['trust_verify', 'trust_agree', 'trust_evidence', 'trust_compliance']]];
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
  const syncTop = () => { if (crumb) { const l = label(active()); if (l) crumb.textContent = l; } if (av && who && !av.classList.contains('has-logo')) av.textContent = initials(who.textContent); };
  new MutationObserver(() => { syncTop(); pageHead(); }).observe(nav, { attributes: true, attributeFilter: ['class'], subtree: true });
  if (who) new MutationObserver(syncTop).observe(who, { childList: true, characterData: true, subtree: true });
  
  // ---- page header: kicker (section group) above the first heading of every screen; the home screen gets the hero band ----
  let wrapping = false;
  function pageHead() {
    if (wrapping || !view) return; const h = view.firstElementChild;
    if (!h || h.tagName !== 'H2') return; wrapping = true;
    const k = active() ? active().dataset.tab : '', g = groupOf(k), box = document.createElement('div');
    box.className = 'pg-hd' + '';
    if (g) { const kk = document.createElement('p'); kk.className = 'kicker'; kk.textContent = g[0]; box.appendChild(kk); }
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
  let fitting = false;
  const fitTables = () => {
    if (fitting || !view) return; fitting = true;
    view.querySelectorAll('.tw table').forEach(t => { t.removeAttribute('data-stack'); if (t.scrollWidth > t.parentElement.clientWidth + 1) t.setAttribute('data-stack', ''); });
    fitting = false;
  };
  let raf = 0; const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (view) labelTables(view); fitTables(); }); };
  if (view) { new MutationObserver(schedule).observe(view, { childList: true, subtree: true }); addEventListener('resize', schedule); if (window.ResizeObserver) new ResizeObserver(schedule).observe(view); }
  schedule();
  syncTop(); pageHead();
})();
