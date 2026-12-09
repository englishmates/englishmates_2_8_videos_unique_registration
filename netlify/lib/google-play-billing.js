'use strict';

const crypto = require('crypto');

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const API_ROOT = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/';
let cachedAccessToken = '';
let cachedAccessTokenUntil = 0;

function configuration() {
  const packageName = String(process.env.GOOGLE_PLAY_PACKAGE_NAME || 'com.englishmates.app').trim();
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  if (!raw) throw Object.assign(new Error('Google Play server verification is not configured. Add GOOGLE_PLAY_SERVICE_ACCOUNT_JSON to Netlify Functions and redeploy.'), { statusCode: 503 });
  if (!/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(packageName)) throw Object.assign(new Error('GOOGLE_PLAY_PACKAGE_NAME is invalid.'), { statusCode: 503 });
  let account;
  try { account = JSON.parse(raw); }
  catch (_) { throw Object.assign(new Error('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not valid JSON.'), { statusCode: 503 }); }
  if (!account || !account.client_email || !account.private_key) throw Object.assign(new Error('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON must contain client_email and private_key.'), { statusCode: 503 });
  return { account, packageName };
}

function base64url(value) {
  return Buffer.from(value).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function accessToken(account) {
  if (cachedAccessToken && Date.now() < cachedAccessTokenUntil) return cachedAccessToken;
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64url(JSON.stringify({
    iss: account.client_email,
    scope: SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: issuedAt,
    exp: issuedAt + 3600
  }));
  const unsigned = header + '.' + claim;
  let privateKey;
  try { privateKey = crypto.createPrivateKey(String(account.private_key).replace(/\\n/g, '\n')); }
  catch (_) { throw Object.assign(new Error('The Google Play service-account private key could not be read.'), { statusCode: 503 }); }
  const assertion = unsigned + '.' + crypto.sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw Object.assign(new Error('Google Play could not authorize the server. Confirm the service account is linked to Play Console and has order-management access.'), { statusCode: 503 });
  }
  cachedAccessToken = data.access_token;
  cachedAccessTokenUntil = Date.now() + Math.max(60, Number(data.expires_in || 3600) - 120) * 1000;
  return cachedAccessToken;
}

async function apiRequest(path, method, body) {
  const { account } = configuration();
  const token = await accessToken(account);
  const response = await fetch(API_ROOT + path, {
    method: method || 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status === 404 ? 409 : response.status === 401 || response.status === 403 ? 503 : 502;
    const message = response.status === 404
      ? 'Google Play does not recognize this product purchase. Check the Play product ID and test-track account.'
      : response.status === 401 || response.status === 403
        ? 'Google Play denied purchase verification. Link the service account in Play Console and grant order-management access.'
        : 'Google Play purchase verification is temporarily unavailable. Please try again.';
    throw Object.assign(new Error(message), { statusCode: status });
  }
  return data;
}

async function verifyProductPurchase({ productId, purchaseToken }) {
  const { packageName } = configuration();
  const sku = String(productId || '').trim();
  const token = String(purchaseToken || '').trim();
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(sku) || token.length < 20 || token.length > 5000) {
    throw Object.assign(new Error('Google Play purchase details are invalid.'), { statusCode: 400 });
  }
  const path = encodeURIComponent(packageName) + '/purchases/products/' + encodeURIComponent(sku) + '/tokens/' + encodeURIComponent(token);
  const purchase = await apiRequest(path, 'GET');
  if (String(purchase.productId || sku) !== sku) throw Object.assign(new Error('The Google Play purchase does not match the requested product.'), { statusCode: 409 });
  if (!purchase.orderId) throw Object.assign(new Error('Google Play did not return a completed order ID for this purchase.'), { statusCode: 409 });
  const order = await apiRequest(encodeURIComponent(packageName) + '/orders/' + encodeURIComponent(purchase.orderId), 'GET');
  const lineItem = Array.isArray(order.lineItems) ? order.lineItems.find(item => item.productId === sku) : null;
  if (order.state !== 'PROCESSED' || (order.purchaseToken && order.purchaseToken !== token) || !lineItem) {
    throw Object.assign(new Error('Google Play has not confirmed a processed order for this product.'), { statusCode: 409 });
  }
  const price = lineItem.listingPrice || lineItem.total || {};
  const units = Number(price.units || 0);
  const nanos = Number(price.nanos || 0);
  const amountPaise = price.currencyCode === 'INR' ? Math.round(units * 100 + nanos / 10000000) : null;
  return Object.assign({}, purchase, {
    order,
    amountPaise,
    currency: String(price.currencyCode || order.total?.currencyCode || '')
  });
}

async function consumeProductPurchase({ productId, purchaseToken, consumptionState }) {
  if (Number(consumptionState) === 1) return;
  const { packageName } = configuration();
  const path = encodeURIComponent(packageName) + '/purchases/products/' + encodeURIComponent(productId) + '/tokens/' + encodeURIComponent(purchaseToken) + ':consume';
  await apiRequest(path, 'POST', {});
}

async function refundProductOrder({ orderId, revoke = true }) {
  const { packageName } = configuration();
  const id = String(orderId || '').trim();
  if (!/^GPA\.[A-Za-z0-9-]{8,100}$/.test(id)) throw Object.assign(new Error('Google Play order ID is missing or invalid. Verify the order in Play Console before rejecting this enrollment.'), { statusCode: 409 });
  const path = encodeURIComponent(packageName) + '/orders/' + encodeURIComponent(id) + ':refund?revoke=' + (revoke ? 'true' : 'false');
  await apiRequest(path, 'POST', {});
}

module.exports = { verifyProductPurchase, consumeProductPurchase, refundProductOrder };
