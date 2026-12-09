(() => {
  'use strict';
  const packageId = 'com.englishmates.app';
  const modeKey = 'englishmates-play-store-app';
  const url = new URL(window.location.href);
  const launchFlag = url.searchParams.get('emPlay') === '1';
  const androidReferrer = String(document.referrer || '').startsWith('android-app://' + packageId);
  try {
    if (launchFlag || androidReferrer) sessionStorage.setItem(modeKey, '1');
    if (launchFlag) {
      url.searchParams.delete('emPlay');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }
  } catch (_) {}

  let servicePromise;
  function isPlayStoreApp() {
    try { return sessionStorage.getItem(modeKey) === '1' || androidReferrer; }
    catch (_) { return androidReferrer; }
  }
  async function getService() {
    if (!isPlayStoreApp()) throw new Error('Google Play checkout is available in the Englishmates Play Store app.');
    if (!('getDigitalGoodsService' in window)) throw new Error('Google Play Billing is unavailable in this app session. Update the app from Google Play and try again.');
    if (!servicePromise) servicePromise = window.getDigitalGoodsService('https://play.google.com/billing');
    try { return await servicePromise; }
    catch (_) { servicePromise = null; throw new Error('Google Play Billing could not connect. Open the app from Google Play and check your connection.'); }
  }
  async function getDetails(sku) {
    const service = await getService();
    const details = await service.getDetails([sku]);
    return details.find(item => item.itemId === sku) || null;
  }
  async function sendPurchase(endpoint, payload) {
    const user = window.LMS?.auth?.currentUser || (window.firebase?.apps?.length ? firebase.auth().currentUser : null);
    if (!user || !user.emailVerified) throw new Error('Sign in with your verified Englishmates account before purchasing.');
    const response = await fetch(Englishmates.api(endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
      body: JSON.stringify(payload), cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.error || 'The purchase could not be verified yet. Retry from this signed-in account.');
    return data;
  }
  async function purchase({ sku, endpoint, payload = {} }) {
    const service = await getService();
    if (!('PaymentRequest' in window)) throw new Error('Google Play checkout is not supported by this Android browser.');
    const paymentRequest = new PaymentRequest([
      { supportedMethods: 'https://play.google.com/billing', data: { sku } }
    ], {
      total: { label: 'Englishmates digital access', amount: { currency: 'USD', value: '0' } }
    });
    const response = await paymentRequest.show();
    const purchaseToken = String(response.details?.purchaseToken || '');
    if (purchaseToken.length < 20) {
      await response.complete('fail').catch(() => {});
      throw new Error('Google Play returned incomplete purchase details. Open your Play Store purchase history before trying again.');
    }
    try {
      const result = await sendPurchase(endpoint, { ...payload, productId: sku, purchaseToken });
      await response.complete('success');
      return result;
    } catch (error) {
      await response.complete('fail').catch(() => {});
      throw error;
    }
  }
  async function restore(sku, endpoint, payload = {}) {
    const service = await getService();
    if (typeof service.listPurchases !== 'function') return [];
    const purchases = await service.listPurchases();
    const matching = (purchases || []).filter(item => item.itemId === sku && item.purchaseToken);
    const results = [];
    for (const item of matching) {
      results.push(await sendPurchase(endpoint, { ...payload, productId: sku, purchaseToken: item.purchaseToken }));
    }
    return results;
  }
  window.EMPlayBilling = Object.freeze({ isPlayStoreApp, getService, getDetails, purchase, restore });
})();
