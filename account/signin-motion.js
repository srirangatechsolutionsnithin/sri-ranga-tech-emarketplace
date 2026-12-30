/* The storefront's SMIL pulses and CSS connection flow on the welcome deck.
   Do not run them while the portal is signed in, the browser tab is hidden,
   or the user has chosen still artwork. */
(() => {
  const auth = document.getElementById('auth');
  const svg = auth?.querySelector('.auth-network .topo');
  const control = auth?.querySelector('.auth-motion');
  const toggle = control?.querySelector('input');
  if (!svg || !toggle || typeof svg.pauseAnimations !== 'function' ||
      typeof svg.unpauseAnimations !== 'function' || typeof matchMedia !== 'function') return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const forced = matchMedia('(forced-colors: active)');
  svg.pauseAnimations();
  const sync = () => {
    control.hidden = reduced.matches || forced.matches;
    const paused = auth.hidden || document.hidden || reduced.matches || forced.matches || toggle.checked;
    svg.classList.toggle('auth-motion-paused', paused);
    if (paused) {
      svg.pauseAnimations();
      return;
    }
    svg.unpauseAnimations();
  };
  toggle.addEventListener('change', sync);
  for (const pref of [reduced, forced]) {
    if (pref.addEventListener) pref.addEventListener('change', sync);
    else pref.addListener?.(sync);
  }
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(auth, { attributes: true, attributeFilter: ['hidden'] });
  sync();
})();
