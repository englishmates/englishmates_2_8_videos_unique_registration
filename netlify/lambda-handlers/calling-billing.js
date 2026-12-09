'use strict';
const crypto = require('crypto');
const { admin, COLLECTIONS, authenticatedUser, clean, httpError, ownProfile, reply, requireCommunityLearner, requireEligible, store } = require('../lib/calling');
const cors = require('../lib/cors');
const googlePlay = require('../lib/google-play-billing');

const PRICE_PAISE = 29900;
const PASS_DAYS = 365;
const FREE_SECONDS = 600;
function now() { return Date.now(); }
function asMillis(value) { return value && typeof value.toMillis === 'function' ? value.toMillis() : Number(value || 0); }
function istDay() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const data = Object.fromEntries(parts.map(item => [item.type, item.value]));
  return data.year + '-' + data.month + '-' + data.day;
}
function safeEqualHex(actual, expected) {
  if (!/^[a-f0-9]{64}$/i.test(actual || '') || !/^[a-f0-9]{64}$/i.test(expected || '')) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}
function passSummary(profile) {
  const end = asMillis(profile.subscriptionEndsAt);
  return { active: end > now(), endsAt: end ? new Date(end).toISOString() : null };
}
async function extendPass(db, profileRef, profile) {
  const start = Math.max(now(), asMillis(profile.subscriptionEndsAt));
  const end = start + PASS_DAYS * 24 * 60 * 60 * 1000;
  await profileRef.update({ subscriptionEndsAt: admin.firestore.Timestamp.fromMillis(end), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return end;
}
async function getSummary(db, user, profile) {
  const day = istDay();
  const [usage, courseBenefitSnap] = await Promise.all([
    db.collection(COLLECTIONS.dailyUsage).doc(user.uid + '_' + day).get(),
    db.collection(COLLECTIONS.courseBenefits).doc(user.uid).get()
  ]);
  const used = Math.min(FREE_SECONDS, Number(usage.data()?.seconds || 0));
  const pass = passSummary(profile);
  const courseBenefit = courseBenefitSnap.data() || {};
  const cycleEndsAt = asMillis(courseBenefit.cycleEndsAt);
  const courseBonusRemainingSeconds = cycleEndsAt > now() ? Math.max(0, Number(courseBenefit.remainingSeconds || 0)) : 0;
  const freeRemainingSeconds = Math.max(0, FREE_SECONDS - used);
  const paymentDocs = await db.collection(COLLECTIONS.subscriptionPayments).where('uid', '==', user.uid).limit(30).get();
  const pendingReview = paymentDocs.docs.some(doc => doc.data().status === 'under_review');
  return { ok: true, day, freeDailySeconds: FREE_SECONDS, usedSeconds: used, freeRemainingSeconds, courseBonusRemainingSeconds, courseBonusExpiresAt: cycleEndsAt ? new Date(cycleEndsAt).toISOString() : null, courseBonusMinutesGranted: Number(courseBenefit.entitlementMinutes || 0), roomHostLimit: cycleEndsAt > now() ? Number(courseBenefit.roomHostLimit || 0) : 0, roomsHosted: cycleEndsAt > now() ? Number(courseBenefit.roomsHosted || 0) : 0, remainingSeconds: pass.active ? FREE_SECONDS : freeRemainingSeconds + courseBonusRemainingSeconds, paidActive: pass.active, subscriptionEndsAt: pass.endsAt, pendingReview };
}
async function razorpayRequest(path, method, body) {
  const key = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  const missing = [!key && 'RAZORPAY_KEY_ID', !secret && 'RAZORPAY_KEY_SECRET'].filter(Boolean);
  if (missing.length) throw httpError(503, 'Razorpay is unavailable on this deploy. Netlify Functions cannot see ' + missing.join(' and ') + '. Add the variable(s) for the correct deploy context and redeploy.');
  const response = await fetch('https://api.razorpay.com/v1' + path, {
    method: method || 'GET',
    headers: {
      Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw httpError(502, data.error?.description || 'Razorpay could not complete this request.');
  return data;
}
exports.handler = async event => {
  try {
    const db = store();
    const user = await authenticatedUser(event);
    requireCommunityLearner(user);
    const own = await ownProfile(db, user);
    requireEligible(own.data);
    if (event.httpMethod === 'GET') return reply(200, await getSummary(db, user, own.data));
    if (event.httpMethod !== 'POST') return reply(405, { ok: false, error: 'Method not allowed.' });
    const body = JSON.parse(event.body || '{}');
    const action = clean(body.action, 50);
    if (action === 'create-razorpay-order') {
      const order = await razorpayRequest('/orders', 'POST', {
        amount: PRICE_PAISE, currency: 'INR',
        receipt: 'cm-' + user.uid.slice(0, 12) + '-' + now(),
        notes: { uid: user.uid, product: 'calling-community-365-day-pass' }
      });
      await db.collection(COLLECTIONS.subscriptionPayments).doc(order.id).set({
        uid: user.uid, provider: 'razorpay', orderId: order.id, amountPaise: PRICE_PAISE,
        currency: 'INR', status: 'created', createdAt: admin.firestore.FieldValue.serverTimestamp()
      });
      return reply(201, { ok: true, keyId: process.env.RAZORPAY_KEY_ID, orderId: order.id, amount: order.amount, currency: order.currency, email: user.email });
    }
    if (action === 'verify-razorpay-payment') {
      const orderId = clean(body.razorpay_order_id, 100);
      const paymentId = clean(body.razorpay_payment_id, 100);
      const signature = clean(body.razorpay_signature, 100);
      if (!orderId || !paymentId || !signature) throw httpError(400, 'Payment verification details are incomplete.');
      const paymentRef = db.collection(COLLECTIONS.subscriptionPayments).doc(orderId);
      const saved = await paymentRef.get();
      if (!saved.exists || saved.data().uid !== user.uid || saved.data().provider !== 'razorpay' || saved.data().amountPaise !== PRICE_PAISE) throw httpError(403, 'This payment order does not belong to your account.');
      const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '').update(orderId + '|' + paymentId).digest('hex');
      if (!safeEqualHex(signature, expected)) throw httpError(400, 'Razorpay signature verification failed.');
      const remote = await razorpayRequest('/payments/' + encodeURIComponent(paymentId), 'GET');
      if (remote.order_id !== orderId || Number(remote.amount) !== PRICE_PAISE || remote.currency !== 'INR' || remote.status !== 'captured') throw httpError(409, 'Razorpay has not confirmed a captured ₹299 payment for this order.');
      const end = await db.runTransaction(async tx => {
        const [paymentSnap, profileSnap] = await Promise.all([tx.get(paymentRef), tx.get(own.ref)]);
        if (!paymentSnap.exists || paymentSnap.data().uid !== user.uid) throw httpError(403, 'Payment order not found.');
        if (paymentSnap.data().status === 'approved') return asMillis(profileSnap.data().subscriptionEndsAt);
        const start = Math.max(now(), asMillis(profileSnap.data().subscriptionEndsAt));
        const nextEnd = start + PASS_DAYS * 24 * 60 * 60 * 1000;
        tx.update(paymentRef, { status: 'approved', paymentId, verifiedAt: admin.firestore.FieldValue.serverTimestamp() });
        tx.update(own.ref, { subscriptionEndsAt: admin.firestore.Timestamp.fromMillis(nextEnd), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        return nextEnd;
      });
      return reply(200, { ok: true, subscriptionEndsAt: new Date(end).toISOString(), message: 'Payment verified. Your Calling Community pass is active for 365 days.' });
    }
    if (action === 'verify-google-play-purchase') {
      const productId = 'englishmates_community_annual_299';
      const purchaseToken = clean(body.purchaseToken, 5000);
      if (purchaseToken.length < 20) throw httpError(400, 'Google Play purchase details are incomplete.');
      const purchase = await googlePlay.verifyProductPurchase({ productId, purchaseToken });
      if (purchase.purchaseState !== 0) throw httpError(409, 'Google Play has not confirmed a completed purchase. No pass was activated.');
      if (purchase.currency !== 'INR' || purchase.amountPaise !== PRICE_PAISE) {
        await googlePlay.refundProductOrder({ orderId: purchase.orderId, revoke: true });
        throw httpError(409, 'Google Play charged a different amount than the configured ₹299 yearly pass. The order was refunded and revoked. Check the Play Console product price.');
      }
      const tokenHash = crypto.createHash('sha256').update(purchaseToken).digest('hex');
      const tokenRef = db.collection(COLLECTIONS.googlePlayPurchaseTokens).doc(tokenHash);
      const paymentRef = db.collection(COLLECTIONS.subscriptionPayments).doc('play_' + tokenHash.slice(0, 48));
      let subscriptionEndsAt = null;
      await db.runTransaction(async tx => {
        const [tokenSnap, paymentSnap, profileSnap] = await Promise.all([tx.get(tokenRef), tx.get(paymentRef), tx.get(own.ref)]);
        if (!profileSnap.exists) throw httpError(404, 'Calling Community profile not found.');
        if (tokenSnap.exists) {
          const saved = tokenSnap.data();
          if (saved.uid !== user.uid || saved.kind !== 'calling_pass' || saved.productId !== productId) throw httpError(409, 'This Google Play purchase is already linked to another item or account. Contact support if this is your purchase.');
          subscriptionEndsAt = asMillis(profileSnap.data().subscriptionEndsAt);
          return;
        }
        if (paymentSnap.exists) throw httpError(409, 'This Google Play pass is already recorded. Refresh your account.');
        const start = Math.max(now(), asMillis(profileSnap.data().subscriptionEndsAt));
        subscriptionEndsAt = start + PASS_DAYS * 24 * 60 * 60 * 1000;
        tx.create(tokenRef, {
          uid: user.uid, kind: 'calling_pass', productId, tokenHash,
          orderId: clean(purchase.orderId, 100), createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
        tx.create(paymentRef, {
          uid: user.uid, provider: 'google_play', productId, orderId: clean(purchase.orderId, 100),
          tokenHash, amountPaise: purchase.amountPaise, currency: purchase.currency, status: 'approved',
          verifiedAt: admin.firestore.FieldValue.serverTimestamp(), createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
        tx.update(own.ref, { subscriptionEndsAt: admin.firestore.Timestamp.fromMillis(subscriptionEndsAt), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      });
      await googlePlay.consumeProductPurchase({ productId, purchaseToken, consumptionState: purchase.consumptionState });
      return reply(200, { ok: true, subscriptionEndsAt: new Date(subscriptionEndsAt).toISOString(), message: 'Google Play confirmed the payment. Your Calling Community pass is active for 365 days.' });
    }
    throw httpError(400, 'Unknown billing action.');
  } catch (error) {
    const code = String(error.code || '').toUpperCase();
    const message = String(error.message || 'Request failed.');
    console.error('Calling billing:', code || error.status || 'unknown', message);
    if (code === '7' || code.includes('PERMISSION_DENIED') || /insufficient permissions/i.test(message)) {
      return reply(503, { ok: false, error: 'Firebase Admin cannot access Firestore. Grant Cloud Datastore User to the service account, confirm its JSON belongs to this project, then redeploy this preview.' });
    }
    if (code.includes('UNAUTHENTICATED') || code.includes('INVALID_CREDENTIAL')) {
      return reply(503, { ok: false, error: 'Firebase could not authenticate the server request. Check the complete FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_PROJECT_ID for this deploy context.' });
    }
    return reply(error.status || error.statusCode || 500, { ok: false, error: message });
  }
};
const handler = exports.handler;
exports.handler = async event => {
  if (event.httpMethod === 'OPTIONS') return cors.options(event);
  const response = await handler(event);
  return { ...response, headers: { ...(response.headers || {}), ...cors.headers(event) } };
};
