'use strict';
// Additive enhancements for the admin dashboard. Loaded AFTER admin.js, so it shares that page's helpers
// (VIEWS, go, tab, api, toast). It changes no existing file: if admin.js is different from what this expects,
// it quietly does nothing. Conventions follow admin.js: vanilla JS, no inline handlers or style attributes (CSP), `.muted` / `.btn o s` / `.mt-*` utility classes, theme tokens only (works in light and dark).
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function') return;

  // 1) Live data: the open list refreshes by itself, but never while someone is typing, a dialog is open, or an RFQ is being edited.
  const every = Number(window.SRTS_REFRESH_MS) || 20000, SKIP = ['products', 'assessments', 'assets'], view = document.querySelector('#view'), who = document.querySelector('.who');
  const live = document.createElement('span'); live.id = 'live'; live.className = 'muted'; who?.insertBefore(live, who.firstChild);
  let busy = false, last = 0, dirty = false, lastAct = 0;
  // Any interaction pauses refreshing for a moment, so a refresh never starts just as someone begins to type, click or choose.
  const idleMs = Math.min(1500, every * 3);
  ['pointerdown', 'keydown', 'input', 'click', 'focusin'].forEach(t => document.addEventListener(t, () => { lastAct = Date.now(); }, true));
  let typedNow = null; // fields edited while a refresh is loading, so a late render cannot throw them away
  view.addEventListener('input', e => { dirty = true; if (typedNow && e.target.id) typedNow.set('#' + e.target.id, e.target.value); }, true);
  new MutationObserver(() => { dirty = false; }).observe(view, { childList: true }); // a fresh render clears the "being edited" flag
  // The repo's glass dropdowns replace native <select>: treat a focused trigger or an open list as "someone is choosing".
  const typing = () => { const el = document.activeElement; return !!el && view.contains(el) && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.classList.contains('sel-trig')); };
  const quiet = () => document.querySelector('#app')?.hidden === false && Date.now() - lastAct > idleMs && !document.hidden && !document.querySelector('dialog[open]') && !document.querySelector('.sel-pop') && !dirty && !typing() && !document.querySelector('#detail')?.children.length && !SKIP.includes(tab);
  let paused = false, renders = 0;
  async function refresh(force) {
    if (paused || busy || !quiet() || (!force && Date.now() - last < Math.min(4000, every / 2))) return; busy = true; const startTab = tab, y = window.scrollY, typed = typedNow = new Map();
    const before = view.innerHTML, oldNodes = [...view.childNodes];
    try {
      await VIEWS[startTab]();
      if (tab === startTab && view.innerHTML === before) view.replaceChildren(...oldNodes); // nothing changed: put the existing screen back so nothing repaints, scrolls or loses focus
      if (tab !== startTab) { go(tab); return; } // the tab was switched while this loaded: show the tab that was chosen, not the old one
      let keep = null; for (const [sel, val] of typed) { const el = view.querySelector(sel); if (el) { el.value = val; keep = el; } }
      if (keep) { keep.focus(); keep.setSelectionRange?.(keep.value.length, keep.value.length); setTimeout(() => { dirty = true; }, 0); } // restored: leave it alone until the next real render
      window.scrollTo(0, y); renders++; live.textContent = 'Live · updated ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch { /* offline or session ended; the page's own handlers deal with a 401 */ } finally { busy = false; typedNow = null; last = Date.now(); }
  }
  window.SRTS_LIVE = { pause() { paused = true; }, resume() { paused = false; }, get count() { return renders; } }; // for support and automated tests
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
