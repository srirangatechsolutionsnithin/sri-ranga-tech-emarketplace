// Workspace navigation polish for the customer portal: a small icon on every section button and group headings
// (Overview, Procurement, Service, Account). Purely presentational. The buttons, their data-tab values and the
// click handling stay exactly as account.js, service.js and trust.js build them; if any of them rebuilds #nav,
// this re-decorates it. Without this file the sidebar still works, just without icons and headings.
(() => {
  'use strict';
  const nav = document.getElementById('nav');
  if (!nav || typeof MutationObserver === 'undefined') return;
  const I = d => `<svg class="ni" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
  const ICON = {
    home: I('<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'),
    new: I('<path d="M12 5v14M5 12h14"/>'),
    rfqs: I('<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 13h6M10 17h4"/>'),
    quotes: I('<path d="M7 3h8l4 4v14H7z"/><path d="m10 14 2 2 4-4"/>'),
    orders: I('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
    invoices: I('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
    support: I('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1"/><rect x="17" y="14" width="4" height="6" rx="1"/>'),
    requirements: I('<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>'),
    service: I('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>'),
    assessment: I('<path d="M4 5h16v11H4z"/><path d="M9 20h6M12 16v4"/><path d="M7 12l3-3 2 2 4-4"/>'),
    inbox: I('<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
    team: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.3c2 .7 3.5 2.6 3.5 5.7"/>'),
    profile: I('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>'),
    verify: I('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
    agree: I('<path d="M5 4h10l4 4v12H5z"/><path d="M9 14l2 2 4-4"/>'),
    privacy: I('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>')
  };
  const GROUPS = [['Overview', ['home', 'inbox']], ['Procurement', ['new', 'requirements', 'assessment', 'rfqs', 'quotes', 'orders', 'invoices']], ['Service', ['support', 'service']], ['Account', ['team', 'profile', 'verify', 'agree', 'privacy']]];
  const groupOf = k => GROUPS.find(g => g[1].includes(k));
  let busy = false;
  const decorate = () => {
    if (busy) return; busy = true;
    nav.querySelectorAll('.ng').forEach(n => n.remove());
    // Tabs added by later scripts (requirements, preferences) are placed in their group, as the staff console does.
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
  document.addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (!g) return; const b = nav.querySelector('button[data-tab="' + g.dataset.goto + '"]'); if (b) b.click(); });

  // ---- page header: kicker (section group) above the first heading of every screen; the home screen gets the hero band ----
  let wrapping = false;
  function pageHead() {
    if (wrapping || !view) return; const h = view.firstElementChild;
    if (!h || h.tagName !== 'H2') return; wrapping = true;
    const k = active() ? active().dataset.tab : '', g = groupOf(k), box = document.createElement('div');
    box.className = 'pg-hd' + (k === 'home' ? ' hero' : '');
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

  // ---- profile menu: the profile button opens a menu with Profile and Sign out, right beneath it ----
  {
    const idc = document.querySelector('.idc'), out = document.getElementById('out'), who = document.querySelector('.who');
    if (idc && out && who && !document.getElementById('um')) {
      const wrap = document.createElement('span'); wrap.className = 'um-wrap'; idc.before(wrap); wrap.appendChild(idc); idc.removeAttribute('data-goto');
      idc.insertAdjacentHTML('beforeend', '<svg class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
      const menu = document.createElement('div'); menu.className = 'um glass'; menu.setAttribute('role', 'menu'); menu.id = 'um'; menu.hidden = true;
      const pr = document.createElement('button'); pr.type = 'button'; pr.className = 'um-i'; pr.setAttribute('role', 'menuitem'); pr.dataset.goto = 'profile'; pr.innerHTML = ICON.profile + 'Profile';
      out.classList.add('um-i'); out.setAttribute('role', 'menuitem'); menu.append(pr, out); wrap.appendChild(menu);
      idc.setAttribute('role', 'button'); idc.setAttribute('aria-haspopup', 'menu'); idc.setAttribute('aria-controls', 'um'); idc.setAttribute('aria-expanded', 'false');
      const set = open => { menu.hidden = !open; idc.setAttribute('aria-expanded', String(open)); if (open) pr.focus(); };
      idc.addEventListener('click', () => set(menu.hidden));
      menu.addEventListener('click', e => { if (e.target.closest('button')) set(false); });
      document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target) && !idc.contains(e.target)) set(false); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { set(false); idc.focus(); } });
    }
  }

  // ---- phone: the section list becomes a slide-over drawer with a quick-jump filter (tablet and desktop keep their bars) ----
  const sub = side && side.querySelector('.subnav'), brand = side && side.querySelector('.brand');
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
  // ---- phone: the action buttons join the header row (menu, "My account" badge at the right, then Request a quote, Storefront, theme and profile); the bar below it goes away ----
  {
    const sideEl = document.querySelector('aside.side'), topEl = document.querySelector('header.top'), ptag = sideEl && sideEl.querySelector('.ptag'), whoEl = document.querySelector('.who');
    const mqp = window.matchMedia ? matchMedia('(max-width:47.99rem), (pointer:coarse) and (max-width:63.99rem)') : { matches: false };
    const sf = whoEl && whoEl.querySelector('a.btn'); if (sf) { sf.setAttribute('aria-label', 'Storefront'); sf.title = 'Storefront'; }
    const place = () => {
      if (!sideEl || !topEl || !whoEl || !ptag) return;
      const sb = sideEl.querySelector('.subnav'), br = sideEl.querySelector('.brand');
      if (mqp.matches) { if (whoEl.parentElement !== sideEl) sideEl.appendChild(whoEl); if (sb && ptag.parentElement !== sb) sb.prepend(ptag); topEl.classList.add('moved'); }
      else { if (whoEl.parentElement !== topEl) topEl.appendChild(whoEl); if (br && ptag.parentElement !== sideEl) br.after(ptag); topEl.classList.remove('moved'); }
    };
    place(); if (mqp.addEventListener) mqp.addEventListener('change', place);
  }
  syncTop(); pageHead();
})();
