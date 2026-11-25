// Sub-navigation row under the header: left/right arrow buttons that scroll the section tabs.
// Progressive enhancement only. The tabs are plain buttons/links and work without this file.
// Kept identical in /account and /admin (each folder is served with its own strict CSP).
(() => {
  'use strict';
  const bar = document.querySelector('[data-subnav]');
  const nav = bar && bar.querySelector('nav'), prev = bar && bar.querySelector('.sn-prev'), next = bar && bar.querySelector('.sn-next');
  if (!nav || !prev || !next) return;
  const reduce = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const set = (b, off) => { b.setAttribute('aria-disabled', String(off)); }; // aria-disabled (not disabled) so keyboard focus is never dropped at either end
  const update = () => {
    const max = nav.scrollWidth - nav.clientWidth, x = Math.round(nav.scrollLeft);
    set(prev, max <= 1 || x <= 1); set(next, max <= 1 || x >= max - 1);
  };
  const step = dir => {
    const dx = dir * Math.max(Math.round(nav.clientWidth * 0.7), 120);
    if (nav.scrollBy) nav.scrollBy({ left: dx, behavior: reduce() ? 'auto' : 'smooth' }); else nav.scrollLeft += dx;
  };
  prev.addEventListener('click', () => { if (prev.getAttribute('aria-disabled') !== 'true') step(-1); });
  next.addEventListener('click', () => { if (next.getAttribute('aria-disabled') !== 'true') step(1); });
  const reveal = () => { // keep the current section's tab in view (e.g. after a deep link or role-based tab list)
    const on = nav.querySelector('[aria-current]'); if (!on) return;
    const a = on.getBoundingClientRect(), b = nav.getBoundingClientRect();
    if (a.left < b.left) nav.scrollLeft += a.left - b.left - 8; else if (a.right > b.right) nav.scrollLeft += a.right - b.right + 8;
  };
  nav.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  if (window.ResizeObserver) new ResizeObserver(update).observe(nav);
  new MutationObserver(() => { reveal(); update(); }).observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  update();
})();
