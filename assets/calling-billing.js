(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const COMMUNITY_PRODUCT = 'englishmates_community_annual_299';
  let auth = null;
  let user = null;
  const playMode = !!window.EMPlayBilling?.isPlayStoreApp();
  let playPriceLabel = '';
  let restoreAttemptedFor = '';
  function note(text, error) {
    const node = $('callingBillingMessage');
    if (!node) return;
    node.textContent = text || '';
    node.className = 'mt-3 text-sm ' + (error ? 'text-rose-300' : 'text-emerald-300');
  }
  async function request(method, body) {
    const response = await fetch(Englishmates.api('calling-billing'), {
      method, headers: { Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      const error = new Error(data.error || 'Calling Community billing request failed.');
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function paint(data) {
    if (!data || !$('callingPlan')) return;
    const used = Math.min(600, Number(data.usedSeconds || 0));
    const freeRemaining = Math.max(0, Number(data.freeRemainingSeconds ?? (600 - used)));
    const courseBonus = Math.max(0, Number(data.courseBonusRemainingSeconds || 0));
    const percent = Math.round((used / 600) * 100);
    $('callingUsageBar').style.width = percent + '%';
    $('callingUsageLabel').textContent = data.paidActive ? 'Yearly pass active · free minutes refresh daily too' : 'Today’s free audio: ' + Math.floor(freeRemaining / 60) + ' min ' + (freeRemaining % 60) + ' sec left';
    $('callingUsagePercent').textContent = data.paidActive ? 'PASS ACTIVE' : percent + '% used';
    const bonusEnd = data.courseBonusExpiresAt ? ' · expires ' + new Date(data.courseBonusExpiresAt).toLocaleDateString() : '';
    $('callingCourseBonus').textContent = courseBonus ? 'Recorded-course bonus: ' + Math.floor(courseBonus / 60) + ' min ' + (courseBonus % 60) + ' sec remaining' + bonusEnd + (data.roomHostLimit ? ' · topic rooms: ' + Number(data.roomsHosted || 0) + '/' + data.roomHostLimit + ' hosted' : '') : 'Recorded-course audio bonus: none active';
    const end = data.subscriptionEndsAt ? new Date(data.subscriptionEndsAt).toLocaleDateString() : '';
    $('callingPassStatus').textContent = data.paidActive ? 'Extended calling is unlocked until ' + end + '. Your one-time yearly pass does not auto-renew.' : data.pendingReview ? 'A previous payment is waiting for admin verification.' : 'After daily free minutes and any recorded-course bonus, activate a 365-day pass for extended calls and rooms.';
    $('callingRazorpay').textContent = data.paidActive ? 'Extend pass · ' + (playMode ? playPriceLabel : '₹299 / year') : 'Unlock 1 year · ' + (playMode ? playPriceLabel : '₹299 / year');
    $('callingRazorpay').disabled = playMode && !playPriceLabel;
  }
  async function refresh() {
    if (!user || !user.emailVerified) return;
    try { const data = await request('GET'); paint(data); }
    catch (error) { if (error.status !== 404) note(error.message, true); }
  }
  async function createRazorpay() {
    try {
      $('callingRazorpay').disabled = true;
      note('Preparing secure Razorpay checkout…');
      const order = await request('POST', { action: 'create-razorpay-order' });
      if (!window.Razorpay) await loadRazorpay();
      if (!window.Razorpay) throw new Error('Razorpay checkout could not load. Refresh the page and try again.');
      const checkout = new window.Razorpay({
        key: order.keyId, amount: order.amount, currency: order.currency, name: 'Englishmates',
        description: 'Calling Community · 365-day pass', order_id: order.orderId,
        prefill: { email: user.email || order.email || '' }, theme: { color: '#6d5dfc' },
        handler: async response => {
          try {
            note('Verifying your payment securely…');
            const verified = await request('POST', { action: 'verify-razorpay-payment', ...response });
            note(verified.message);
            await refresh();
          } catch (error) { note(error.message, true); }
        },
        modal: { ondismiss: () => $('callingRazorpay').disabled = false }
      });
      checkout.on('payment.failed', response => note(response.error?.description || 'Payment did not complete. No pass was activated.', true));
      checkout.open();
    } catch (error) {
      note(error.message, true);
      $('callingRazorpay').disabled = false;
    }
  }
  function loadRazorpay() {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Razorpay checkout could not load. Check your connection and try again.'));
      document.head.appendChild(script);
    });
  }
  function formatPlayPrice(item) {
    if (!item || !item.price || !item.price.currency || item.price.value == null) return '';
    return new Intl.NumberFormat(navigator.language || 'en-IN', { style: 'currency', currency: item.price.currency }).format(Number(item.price.value)) + ' / year';
  }
  async function loadPlayPrice() {
    try {
      const item = await EMPlayBilling.getDetails(COMMUNITY_PRODUCT);
      playPriceLabel = formatPlayPrice(item);
      if (playPriceLabel) $('callingPassPrice').textContent = playPriceLabel.replace(/\s*\/\s*year$/i, '');
      else { $('callingPassPrice').textContent = 'Unavailable'; note('The yearly pass is not available in Google Play yet. Try again after the Play product is published to a test track.', true); }
    } catch (error) { $('callingPassPrice').textContent = 'Unavailable'; note(error.message, true); }
    if (user && user.emailVerified) refresh();
  }
  async function createPlayBilling() {
    try {
      $('callingRazorpay').disabled = true;
      note('Opening secure Google Play checkout…');
      const result = await EMPlayBilling.purchase({
        sku: COMMUNITY_PRODUCT,
        endpoint: 'calling-billing',
        payload: { action: 'verify-google-play-purchase' }
      });
      note(result.message || 'Google Play payment verified.');
      await refresh();
    } catch (error) {
      if (error && error.name === 'AbortError') note('Purchase canceled. No access was changed.');
      else note(error.message, true);
      $('callingRazorpay').disabled = false;
    }
  }
  async function restoreCommunityPurchase(nextUser) {
    if (!playMode || !nextUser || restoreAttemptedFor === nextUser.uid) return;
    restoreAttemptedFor = nextUser.uid;
    try {
      const restored = await EMPlayBilling.restore(COMMUNITY_PRODUCT, 'calling-billing', { action: 'verify-google-play-purchase' });
      if (restored.length) await refresh();
    } catch (error) { console.info('Google Play community restore was not available:', error.message); }
  }
  window.addEventListener('calling-billing-status', event => paint(event.detail));
  window.addEventListener('calling-quota-exhausted', refresh);
  window.addEventListener('calling-billing-refresh', refresh);
  function start() {
    if (!firebase.apps.length) return;
    auth = firebase.auth();
    if (playMode) {
      if ($('callingPassTerms')) $('callingPassTerms').textContent = 'Google Play purchases are one-time and last one year (365 days). They do not auto-renew. Google speech processing and Agora usage may have variable operating costs.';
      $('callingRazorpay').textContent = 'Loading Google Play price…';
      $('callingRazorpay').disabled = true;
      loadPlayPrice();
    }
    auth.onAuthStateChanged(next => {
      user = next;
      $('callingPlan').classList.toggle('hidden', !next || !next.emailVerified);
      if (next && next.emailVerified) { refresh(); restoreCommunityPurchase(next); }
    });
    $('callingRazorpay').addEventListener('click', playMode ? createPlayBilling : createRazorpay);
  }
  start();
})();
