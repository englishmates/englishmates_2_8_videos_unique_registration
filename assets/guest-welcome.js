(function () {
  'use strict';
  const options = window.EMGuestWelcomeConfig && typeof window.EMGuestWelcomeConfig === 'object' ? window.EMGuestWelcomeConfig : {};
  const key = typeof options.storageKey === 'string' && options.storageKey ? options.storageKey : 'englishmates:guest-welcome:v1';
  const requestedThreshold = Number(options.thresholdMs);
  const threshold = Number.isFinite(requestedThreshold) ? Math.max(5000, Math.min(10 * 60 * 1000, requestedThreshold)) : 60000;
  let elapsed = 0, started = null, timer = null, signedIn = false, ready = false, panel = null, dismissed = false;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || '{}');
    elapsed = Math.max(0, Math.min(threshold, Number(saved.elapsed) || 0));
    dismissed = saved.dismissed === true;
  } catch (_) {}
  function save() {
    try { sessionStorage.setItem(key, JSON.stringify({ elapsed, dismissed })); } catch (_) {}
  }
  function stop() {
    clearTimeout(timer); timer = null;
    if (started !== null) {
      elapsed = Math.min(threshold, elapsed + Math.max(0, Date.now() - started));
      started = null; save();
    }
  }
  function hide() { if (panel) { panel.remove(); panel = null; } }
  function dismiss() { stop(); dismissed = true; save(); hide(); }
  function show() {
    if (panel || dismissed || signedIn || !ready || document.hidden) return;
    stop();
    if (document.querySelector('dialog[open], #enrollmentPanel:not(.hidden)') ||
        document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) {
      timer = setTimeout(show, 5000);
      return;
    }
    panel = document.createElement('aside');
    panel.className = 'guest-welcome';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-labelledby', 'guestWelcomeTitle');
    panel.innerHTML = '<button type="button" class="guest-welcome-close" aria-label="Dismiss account invitation">×</button>' +
      '<p class="guest-welcome-kicker"></p><h2 id="guestWelcomeTitle"></h2><p class="guest-welcome-description"></p>' +
      '<div class="guest-welcome-actions"><a class="guest-welcome-primary"></a><a class="guest-welcome-login"></a>' +
      '<button type="button" class="guest-welcome-guest"></button></div>';
    panel.querySelector('.guest-welcome-kicker').textContent = options.kicker || 'Englishmates · Free account';
    panel.querySelector('#guestWelcomeTitle').textContent = options.title || 'Keep your learning in one place';
    panel.querySelector('.guest-welcome-description').textContent = options.description || 'Save your learning progress and return to your courses whenever you need them.';
    const signup = panel.querySelector('.guest-welcome-primary');
    signup.href = options.signupUrl || './student-dashboard.html?account=signup#account';
    signup.textContent = options.signupLabel || 'Sign up free';
    const login = panel.querySelector('.guest-welcome-login');
    login.href = options.loginUrl || './student-dashboard.html?account=login#account';
    login.textContent = options.loginLabel || 'Log in';
    const guest = panel.querySelector('.guest-welcome-guest');
    guest.textContent = options.guestLabel || 'Continue as guest';
    panel.querySelectorAll('button, a').forEach(control => control.addEventListener('click', dismiss));
    document.body.appendChild(panel);
  }
  function resume() {
    if (!ready || signedIn || dismissed || document.hidden || panel || started !== null) return;
    if (elapsed >= threshold) { show(); return; }
    started = Date.now();
    timer = setTimeout(() => { stop(); if (elapsed >= threshold) show(); else resume(); }, threshold - elapsed);
  }
  function init() {
    // Wait for the existing account session before inviting a visitor to sign up.
    if (!window.firebase || !firebase.apps.length) return;
    try {
      firebase.auth().onAuthStateChanged(user => {
        ready = true; signedIn = !!user;
        if (signedIn) { stop(); hide(); } else resume();
      });
    } catch (_) { return; }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop(); else resume();
    });
    window.addEventListener('pagehide', stop);
    window.addEventListener('pageshow', resume);
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && panel) dismiss(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once:true });
  else init();
}());
