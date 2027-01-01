'use strict';
// Additive enhancements for the admin dashboard. Loaded AFTER admin.js, so it shares that page's helpers
// (VIEWS, go, tab, api, toast). It changes no existing file: if admin.js is different from what this expects,
// it quietly does nothing. Conventions follow admin.js: vanilla JS, no inline handlers or style attributes (CSP), `.muted` / `.btn o s` / `.mt-*` utility classes, theme tokens only (works in light and dark).
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function') return;

  // Live refresh is opportunistic: never replace a screen while it is being read,
  // scrolled (including touch momentum), edited, or navigated. No scroll restoration
  // from a stale snapshot. Serialize the refresh with the portal's navigation chain.
  const every = Number(window.SRTS_REFRESH_MS) || 20000, SKIP = ['products', 'assessments', 'assets'], view = document.querySelector('#view'), who = document.querySelector('.who');
  const live = document.createElement('span'); live.id = 'live'; live.className = 'muted'; who?.insertBefore(live, who.firstChild);
  let busy = false, last = 0, dirty = false, lastAct = 0, activity = 0, touching = false;
  let paused = false, renders = 0, lease = null;
  const idleMs = Math.min(1500, every * 3);
  const acted = () => { lastAct = Date.now(); activity++; };
  ['pointerdown','keydown','input','change','click','focusin','wheel','touchmove','scroll'].forEach(t => document.addEventListener(t, acted, {capture:true,passive:true}));
  window.addEventListener('scroll', acted, {passive:true});
  document.addEventListener('touchstart', () => { touching = true; acted(); }, {capture:true,passive:true});
  for (const t of ['touchend','touchcancel']) document.addEventListener(t, e => { touching = !!e.touches?.length; acted(); }, {capture:true,passive:true});
  view.addEventListener('input', () => { dirty = true; }, true);
  new MutationObserver(() => { dirty = false; }).observe(view, {childList:true});
  const typing = () => { const el = document.activeElement; return !!el && view.contains(el) && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.classList.contains('sel-trig')); };
  const reading = () => {
    if (window.scrollY > 1 || document.scrollingElement?.scrollTop > 1) return true;
    for (let n = view; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 1 || n.scrollLeft > 1) return true;
    return [...view.querySelectorAll('*')].some(n => (n.scrollTop > 1 || n.scrollLeft > 1) && n.getClientRects().length);
  };
  const quiet = () => document.querySelector('#app')?.hidden === false && Date.now() - lastAct > idleMs && !touching && !reading() && !document.hidden && !document.querySelector('dialog[open]') && !document.querySelector('.sel-pop') && !document.body.classList.contains('nav-open') && !dirty && !typing() && !document.querySelector('#detail')?.children.length && !SKIP.includes(tab);
  const valid = l => !!l && !paused && l.seq === navSeq && l.tab === tab && l.activity === activity && quiet();
  async function refresh(force) {
    if (paused || busy || !quiet() || (!force && Date.now() - last < Math.min(4000, every / 2))) return;
    busy = true;
    const candidate = { seq: navSeq, tab, activity };
    const task = navChain.then(async () => {
      if (!valid(candidate)) return;
      lease = candidate;
      try {
        await VIEWS[candidate.tab]();
        if (valid(candidate)) { renders++; live.textContent = 'Live · updated ' + new Date().toLocaleTimeString('en-IN', {hour:'2-digit',minute:'2-digit',second:'2-digit'}); }
      } catch { /* abandoned poll/offline/session ended; manual navigation still works */ }
      finally { lease = null; }
    });
    navChain = task.catch(() => {});
    try { await task; } finally { busy = false; last = Date.now(); }
  }
  window.SRTS_LIVE = {
    pause() { paused = true; acted(); }, resume() { paused = false; },
    // GETs already in flight for a live refresh must not later replace the screen.
    // New explicit user actions after activity are not bound to the old lease.
    captureRead() { return valid(lease) ? lease : null; },
    assertRead(l) { if (l && !valid(l)) throw Error('live_refresh_abandoned'); },
    get count() { return renders; }
  };
  setInterval(refresh, every);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });
  window.addEventListener('focus', () => refresh(true)); window.addEventListener('online', () => refresh(true));

  // 2) MFA backup code on the sign-in form. A disabled input is not sent, so the existing submit handler needs no change.
  const form = document.querySelector('#lf'), totp = form?.querySelector('[name=totp]'), tl = totp?.closest('label');
  if (form && tl && !form.querySelector('[name=backup_code]')) {
    const bl = document.createElement('label'); bl.hidden = true; bl.innerHTML = 'Backup code<input name="backup_code" maxlength="11" autocomplete="off" disabled>';
    const sw = document.createElement('button'); sw.type = 'button'; sw.className = 'btn o s'; sw.textContent = 'Use a backup code instead'; tl.after(bl); bl.after(sw);
    const bi = bl.querySelector('input'); let useBackup = false;
    sw.addEventListener('click', () => {
      useBackup = !useBackup; tl.hidden = useBackup; bl.hidden = !useBackup; totp.disabled = useBackup; totp.required = !useBackup; bi.disabled = !useBackup; bi.required = useBackup;
      sw.textContent = useBackup ? 'Use my authenticator code instead' : 'Use a backup code instead'; (useBackup ? bi : totp).focus();
    });
  }
})();
