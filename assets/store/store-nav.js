/* Storefront navigation: mega menus (hover on desktop, tap/keyboard everywhere), mobile drawer, filter rail default state. */
(() => {
  'use strict';
  const nav = document.getElementById('mainnav'), mnav = document.getElementById('mnav'), btn = document.getElementById('menu-btn');
  if (!nav) return;
  const items = [...nav.querySelectorAll('.mi')];
  const fine = () => !!(window.matchMedia && window.matchMedia('(hover:hover) and (pointer:fine) and (min-width:64rem)').matches);
  let timer = 0;

  const setOpen = (mi, on, focusTrigger) => {
    const t = mi.querySelector('.mt'), p = mi.querySelector('.mega');
    if (!t || !p) return;
    t.setAttribute('aria-expanded', String(on));
    p.hidden = !on;
    mi.classList.toggle('open', on);
    if (!on && focusTrigger) t.focus();
  };
  const closeAll = except => items.forEach(mi => { if (mi !== except) setOpen(mi, false); });
  const closeDrawer = () => { if (mnav) mnav.classList.remove('open'); if (btn) btn.setAttribute('aria-expanded', 'false'); };

  items.forEach(mi => {
    const t = mi.querySelector('.mt');
    t.addEventListener('click', e => { /* with a mouse the menu is already open from hover: a click keeps it open; keyboard and touch toggle */ const on = (fine() && e.detail > 0) ? true : t.getAttribute('aria-expanded') !== 'true'; closeAll(mi); setOpen(mi, on); });
    mi.addEventListener('mouseenter', () => { if (!fine()) return; clearTimeout(timer); closeAll(mi); setOpen(mi, true); });
    mi.addEventListener('mouseleave', () => { if (!fine()) return; clearTimeout(timer); timer = setTimeout(() => setOpen(mi, false), 160); });
    mi.addEventListener('focusout', e => { if (fine() && !mi.contains(e.relatedTarget)) setOpen(mi, false); });
    mi.addEventListener('keydown', e => {
      if (e.key === 'Escape' && mi.classList.contains('open')) { e.preventDefault(); setOpen(mi, false, true); }
      else if (e.key === 'ArrowDown' && e.target === t) { e.preventDefault(); setOpen(mi, true); const a = mi.querySelector('.mega a'); if (a) a.focus(); }
    });
    mi.addEventListener('click', e => { if (e.target.closest('.mega a, .mega button')) { setOpen(mi, false); closeDrawer(); } });
  });
  document.addEventListener('click', e => { if (!e.target.closest('#mainnav')) closeAll(); });
  addEventListener('hashchange', () => { closeAll(); closeDrawer(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const o = items.find(m => m.classList.contains('open')); if (o) { const had = o.contains(document.activeElement); setOpen(o, false, had); closeAll(); } } });

  if (btn && mnav) {
    btn.addEventListener('click', () => { const on = !mnav.classList.contains('open'); mnav.classList.toggle('open', on); btn.setAttribute('aria-expanded', String(on)); if (!on) closeAll(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && mnav.classList.contains('open') && !items.some(m => m.classList.contains('open'))) { closeDrawer(); btn.focus(); } });
  }
  nav.addEventListener('click', e => { const a = e.target.closest('a'); if (a && !a.closest('.mega')) closeDrawer(); });

  // filter rail: open on wide screens, collapsed behind a "Filters" summary on small ones
  const rail = document.getElementById('frail');
  if (rail && window.matchMedia) rail.open = window.matchMedia('(min-width:64rem)').matches;
})();

/* Signed-in state in the header: while the session cookie is valid the "My account / Sign in" button becomes the customer's
   organisation (or name) with their logo or initials, linking to the account. A guest or an expired session keeps "Sign in".
   Read-only: one GET /api/v1/me (same origin, cookie); nothing is stored or sent anywhere else. */
(() => {
  'use strict';
  const a = document.getElementById('nav-login'); if (!a || !window.fetch) return;
  const orig = a.innerHTML, href = a.getAttribute('href');
  const initials = t => { const w = String(t || '').split(/[^A-Za-z0-9]+/).filter(Boolean); return ((w[0] || '?')[0] + (w.length > 1 ? w[1][0] : '')).toUpperCase(); };
  const logo = email => { try { const v = localStorage.getItem('srts-logo:' + (email || '')); return v && /^data:image\//.test(v) ? v : ''; } catch { return ''; } };
  const out = () => { if (!a.classList.contains('in')) return; a.classList.remove('in'); a.innerHTML = orig; a.setAttribute('href', href); a.removeAttribute('aria-label'); a.removeAttribute('title'); };
  const paint = me => {
    const label = me.organisation || me.full_name || me.email || 'My account', home = typeof me.home === 'string' && /^\/[a-z]+\/?$/.test(me.home) ? me.home : '/account/';
    a.classList.add('in'); a.setAttribute('href', home); a.setAttribute('aria-label', 'My account: ' + label); a.title = 'Signed in as ' + (me.email || label) + '. Open my account';
    a.textContent = '';
    const av = document.createElement('span'); av.className = 'act-av'; av.setAttribute('aria-hidden', 'true');
    const src = logo(me.email); if (src) { const im = document.createElement('img'); im.src = src; im.alt = ''; av.appendChild(im); } else av.textContent = initials(label);
    const box = document.createElement('span'), sm = document.createElement('small'), b = document.createElement('b');
    sm.textContent = 'My account'; b.textContent = label; box.append(sm, b); a.append(av, box);
  };
  let busy = false;
  const check = async () => {
    if (busy) return; busy = true;
    try { const r = await fetch('/api/v1/me', { credentials: 'same-origin', headers: { accept: 'application/json' } }); if (r.ok) paint(await r.json()); else out(); }
    catch { /* offline: leave the button as it is */ }
    finally { busy = false; }
  };
  check();
  addEventListener('pageshow', e => { if (e.persisted) check(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
})();
