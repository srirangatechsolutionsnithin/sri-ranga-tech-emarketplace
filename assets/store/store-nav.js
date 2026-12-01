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
