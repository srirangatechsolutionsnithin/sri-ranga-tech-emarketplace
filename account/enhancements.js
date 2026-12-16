'use strict';
// Additive enhancements for the customer portal. Loaded AFTER account.js and sharing its page scope
// (VIEWS, go, tab, api, toast, esc). No existing file is modified; if account.js differs, this does nothing.
// Conventions follow account.js: vanilla JS, delegated events, `.glass panel`, `.form`, `.row`, `.btn o`, `.muted`.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function') return;

  // 1) Live data (not on the forms: New request, Profile and Network assessment, whose opened summaries and answers must stay put).
  const every = Number(window.SRTS_REFRESH_MS) || 20000, SKIP = ['new', 'profile', 'assessment'], view = document.querySelector('#view'), who = document.querySelector('.who');
  const live = document.createElement('span'); live.id = 'live'; live.className = 'muted'; who?.insertBefore(live, who.firstChild);
  let busy = false, last = 0, dirty = false, lastAct = 0;
  // Any interaction pauses refreshing for a moment, so a refresh never starts just as someone begins to type, click or choose.
  const idleMs = Math.min(1500, every * 3);
  ['pointerdown', 'keydown', 'input', 'click', 'focusin'].forEach(t => document.addEventListener(t, () => { lastAct = Date.now(); }, true));
  let typedNow = null; // fields edited while a refresh is loading, so a late render cannot throw them away
  view.addEventListener('input', e => { dirty = true; if (typedNow && e.target.id) typedNow.set('#' + e.target.id, e.target.value); }, true);
  // The repo's glass dropdowns replace native <select>: treat a focused trigger or an open list as "someone is choosing".
  const typing = () => { const el = document.activeElement; return !!el && view.contains(el) && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.classList.contains('sel-trig')); };
  const quiet = () => document.querySelector('#app')?.hidden === false && Date.now() - lastAct > idleMs && !document.hidden && !document.querySelector('dialog[open]') && !document.querySelector('.sel-pop') && !dirty && !typing() && !SKIP.includes(tab);
  let paused = false, renders = 0;
  async function refresh(force) {
    if (paused || busy || !quiet() || (!force && Date.now() - last < Math.min(4000, every / 2))) return; busy = true; const startTab = tab, y = window.scrollY, typed = typedNow = new Map();
    try {
      await VIEWS[startTab]();
      if (tab !== startTab) { go(tab); return; } // the tab was switched while this loaded: show the tab that was chosen, not the old one
      let keep = null; for (const [sel, val] of typed) { const el = view.querySelector(sel); if (el) { el.value = val; keep = el; } }
      if (keep) { keep.focus(); keep.setSelectionRange?.(keep.value.length, keep.value.length); setTimeout(() => { dirty = true; }, 0); } // restored: leave it alone until the next real render
      window.scrollTo(0, y); renders++; live.textContent = 'Live · updated ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch { /* offline or session ended; the page's own handlers deal with a 401 */ } finally { busy = false; typedNow = null; last = Date.now(); }
  }
  window.SRTS_LIVE = { pause() { paused = true; }, resume() { paused = false; }, get count() { return renders; } }; // for support and automated tests
  new MutationObserver(() => { dirty = false; }).observe(view, { childList: true });
  setInterval(refresh, every);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });
  window.addEventListener('focus', () => refresh(true)); window.addEventListener('online', () => refresh(true));

  // 2) Security and privacy panel under the Profile form: change password, download my data, request erasure.
  const MSG = { wrong_password: 'Your current password is not correct.', weak_password: 'That new password is too weak. Use 12 or more characters.', rate_limited: 'Too many attempts. Please wait a few minutes.' };
  const panel = () => {
    const p = document.createElement('div'); p.id = 'secpanel'; p.className = 'glass panel';
    p.innerHTML = `<h3>Security & privacy</h3><form id="pwf" class="form"><label>Current password<input type="password" name="current_password" required autocomplete="current-password"></label><label>New password (12+ characters)<input type="password" name="new_password" minlength="12" required autocomplete="new-password"></label></form>
      <div class="row mt-16"><button class="btn" form="pwf">Change password</button><a class="btn o" href="/api/v1/me/export" download>Download my data</a><button class="btn o" id="erase" type="button">Request account deletion</button></div>
      <p class="muted">Changing your password signs you out on other devices. Invoices and credit notes must be kept for the period required by tax law, so a deletion request covers the rest of your data.</p>`;
    return p;
  };
  new MutationObserver(() => { const pf = document.querySelector('#pf'); if (pf && !document.querySelector('#secpanel')) pf.after(panel()); }).observe(view, { childList: true });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'pwf') return; e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await api('POST', '/me/password', f); e.target.reset(); toast('Password changed. Other devices were signed out.'); } catch (er) { toast(MSG[er.message] || 'Could not change the password. Please check the details.'); }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('#erase'); if (!b) return;
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Click again to confirm'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Request account deletion'; }, 6000); return; }
    b.disabled = true; try { const r = await api('POST', '/me/erasure-request'); toast(r.message); } catch { toast('Could not send the request. Please try again.'); } finally { b.disabled = false; delete b.dataset.sure; b.textContent = 'Request account deletion'; }
  });
})();
