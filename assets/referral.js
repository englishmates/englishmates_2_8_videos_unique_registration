(function () {
  'use strict';
  const KEY = 'englishmates-referral-v1';
  const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!value || !/^[A-F0-9]{12}$/.test(value.code) || Number(value.expiresAt) <= Date.now()) {
        localStorage.removeItem(KEY);
        return '';
      }
      return value.code;
    } catch (_) { return ''; }
  }
  function capture() {
    const incoming = new URLSearchParams(window.location.search).get('ref');
    if (!incoming) return;
    const code = incoming.trim().toUpperCase();
    if (!/^[A-F0-9]{12}$/.test(code)) return;
    try { localStorage.setItem(KEY, JSON.stringify({ code, expiresAt: Date.now() + MAX_AGE_MS })); } catch (_) {}
  }
  function clear() { try { localStorage.removeItem(KEY); } catch (_) {} }
  capture();
  function fillInputs() {
    document.querySelectorAll('[data-referral-input]').forEach(input => {
      if (!input.value) input.value = read();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fillInputs, { once: true });
  else fillInputs();
  window.EMReferral = Object.freeze({ getCode: read, clear });
}());
