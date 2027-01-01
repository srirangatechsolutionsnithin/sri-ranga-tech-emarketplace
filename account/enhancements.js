'use strict';
// Additive enhancements for the customer portal. Loaded AFTER account.js and sharing its page scope
// (VIEWS, go, tab, api, toast, esc). No existing file is modified; if account.js differs, this does nothing.
// Conventions follow account.js: vanilla JS, delegated events, `.glass panel`, `.form`, `.row`, `.btn o`, `.muted`.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function') return;

  // Live refresh is opportunistic: never replace a screen while it is being read,
  // scrolled (including touch momentum), edited, or navigated. No scroll restoration
  // from a stale snapshot. Serialize the refresh with the portal's navigation chain.
  const every = Number(window.SRTS_REFRESH_MS) || 20000, SKIP = ['new', 'profile', 'assessment'], view = document.querySelector('#view'), who = document.querySelector('.who');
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
  const quiet = () => document.querySelector('#app')?.hidden === false && Date.now() - lastAct > idleMs && !touching && !reading() && !document.hidden && !document.querySelector('dialog[open]') && !document.querySelector('.sel-pop') && !document.body.classList.contains('nav-open') && !dirty && !typing() && !SKIP.includes(tab);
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

  // 2) Security and privacy panel under the Profile form: change password, download my data, request erasure.
  const MSG = { wrong_password: 'Your current password is not correct.', weak_password: 'That new password is too weak. Use 12 or more characters.', rate_limited: 'Too many attempts. Please wait a few minutes.' };
  const panel = () => {
    const p = document.createElement('div'); p.id = 'secpanel'; p.className = 'glass panel';
    p.innerHTML = `<h3>Security &amp; privacy</h3>
      <div class="security-grid">
        <section class="security-section" aria-labelledby="password-title">
          <h4 id="password-title">Password</h4>
          <form id="pwf" class="form"><label>Current password<input type="password" name="current_password" required autocomplete="current-password"></label><label>New password (12+ characters)<input type="password" name="new_password" minlength="12" required autocomplete="new-password"></label></form>
          <div class="row"><button class="btn" form="pwf">Change password</button></div>
          <p class="muted">Changing your password signs you out on other devices.</p>
        </section>
        <section class="security-section" aria-labelledby="customer-mfa-title">
          <h4 id="customer-mfa-title">Two-factor authentication</h4>
          <span id="customer-mfa-status" class="security-status"></span>
          <p class="muted">Protect your account with an authenticator app and one-time recovery codes.</p>
          <div class="row"><button type="button" class="btn o" id="customer-mfa-manage">Set up authenticator</button></div>
        </section>
        <section class="security-section" aria-labelledby="privacy-title">
          <h4 id="privacy-title">Your data</h4>
          <p class="muted">Download your data or request account deletion. Invoices and credit notes are retained as required by tax law.</p>
          <div class="row"><a class="btn o" href="/api/v1/me/export" download>Download my data</a><button class="btn o" id="erase" type="button">Request account deletion</button></div>
        </section>
      </div>`;
    const enabled = !!me?.mfa_enabled;
    const status = p.querySelector('#customer-mfa-status');
    status.textContent = enabled ? 'Enabled' : 'Not enabled'; status.dataset.enabled = String(enabled);
    const manage = p.querySelector('#customer-mfa-manage');
    manage.textContent = enabled ? 'Manage authenticator' : 'Set up authenticator';
    manage.addEventListener('click', () => showCustomerMfa().catch(fail));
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
