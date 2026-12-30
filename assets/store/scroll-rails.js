/* Horizontal rails for the featured catalogue, brands and the solution planner.
   Reuse the original DOM, including handlers, IDs, semantics and disabled tabs. */
(() => {
  'use strict';
  const tabSelector = [
    '.sp-steps', '.sp-category-bar', '.sp-viewbar', '.sp-workspace-switch',
    '.sp-eng-nav', '.sp-eng-task-nav', '.sp-ux-task-group',
    '.sp-inspector-tabs', '.sp-library-switch', '.sp-precision-tabs'
  ].join(',');
  const feature = document.getElementById('feat');
  const brands = document.getElementById('brands');
  const planner = document.getElementById('v-solutions');
  const rails = new Map();
  let serial = 0, frame = 0;
  const active = '[aria-selected="true"]:not([hidden]),[aria-pressed="true"]:not([hidden])';
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const maxScroll = track => Math.max(0, track.scrollWidth - track.clientWidth);

  function update(state, reveal = false) {
    const {track, prev, next} = state;
    const width = track.clientWidth;
    if (!width) return; // a hidden planner panel will be measured when shown
    const selected = state.feature ? null : track.querySelector(active);
    if (selected && (reveal || state.selected !== selected || state.width !== width)) {
      const a = selected.getBoundingClientRect(), b = track.getBoundingClientRect();
      if (a.left < b.left) track.scrollLeft += a.left - b.left;
      else if (a.right > b.right) track.scrollLeft += a.right - b.right;
    }
    state.selected = selected;
    state.width = width;
    prev.setAttribute('aria-disabled', String(track.scrollLeft <= 1));
    next.setAttribute('aria-disabled', String(track.scrollLeft >= maxScroll(track) - 1));
  }

  function bind(track, isFeature, isBrand = false) {
    if (rails.has(track)) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'sr-scroll-rail ' + (isBrand ? 'sr-brand-rail' : isFeature ? 'sr-feature-rail' : 'sr-tab-rail');
    track.classList.add('sr-rail-track');
    if (!track.id) {
      do { serial++; } while (document.getElementById('sr-scroll-track-' + serial));
      track.id = 'sr-scroll-track-' + serial;
    }
    const label = isBrand ? 'catalogue brands' : isFeature ? 'featured products' : (track.getAttribute('aria-label') || 'tabs');
    if (isBrand) { track.setAttribute('role', 'group'); track.setAttribute('aria-labelledby', 'h-br'); }
    const arrow = (direction, name) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sr-rail-arrow';
      button.textContent = direction < 0 ? '‹' : '›';
      button.setAttribute('aria-label', 'Scroll ' + label + ' ' + name);
      button.setAttribute('aria-controls', track.id);
      button.setAttribute('aria-disabled', 'true');
      return button;
    };
    const prev = arrow(-1, 'left'), next = arrow(1, 'right');
    track.before(wrapper);
    wrapper.append(prev, track, next);
    const state = {track, wrapper, prev, next, feature:isFeature || isBrand, selected:null, width:0};
    rails.set(track, state);
    const step = direction => {
      if ((direction < 0 ? prev : next).getAttribute('aria-disabled') === 'true') return;
      const first = track.firstElementChild;
      const distance = (isFeature || isBrand) && first
        ? first.getBoundingClientRect().width + (parseFloat(getComputedStyle(track).columnGap) || 0)
        : Math.max(44, track.clientWidth * .8);
      track.scrollBy({left:direction * distance, behavior:reduced() ? 'instant' : 'smooth'});
    };
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    track.addEventListener('scroll', () => update(state), {passive:true});
    if (window.ResizeObserver) {
      state.observer = new ResizeObserver(() => update(state));
      state.observer.observe(track);
    }
    update(state);
  }

  function scan() {
    frame = 0;
    for (const [track, state] of rails) {
      if (!track.isConnected) { state.observer?.disconnect(); rails.delete(track); }
    }
    if (feature?.isConnected) bind(feature, true);
    if (brands?.isConnected) bind(brands, false, true);
    planner?.querySelectorAll(tabSelector).forEach(track => bind(track, false));
    for (const state of rails.values()) update(state);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(scan);
  }
  function relevant(record) {
    const target = record.target;
    if (record.type === 'attributes') {
      return target.matches?.(tabSelector) || target.closest?.(tabSelector) ||
        record.attributeName === 'data-sp-nav-mode';
    }
    if (target === feature || target === brands || target.closest?.(tabSelector)) return true;
    // Diagram drawing/dragging can generate many SVG mutations; don't rescan
    // the whole workspace for each unrelated drawing or form update.
    return [...record.addedNodes, ...record.removedNodes].some(node =>
      node.nodeType === 1 && node.namespaceURI !== 'http://www.w3.org/2000/svg' &&
      (node.matches?.(tabSelector + ',.sr-tab-rail') || node.querySelector?.(tabSelector)));
  }
  scan();
  if (window.MutationObserver) {
    const observer = new MutationObserver(records => { if (records.some(relevant)) schedule(); });
    if (feature) observer.observe(feature, {childList:true});
    if (brands) observer.observe(brands, {childList:true});
    if (planner) observer.observe(planner, {childList:true,subtree:true,attributes:true,
      attributeFilter:['aria-selected','aria-pressed','hidden','data-sp-nav-mode']});
  }
  window.addEventListener('resize', schedule, {passive:true});
})();
