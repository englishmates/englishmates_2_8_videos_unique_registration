(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

  const siteBase = window.Englishmates && typeof window.Englishmates.page === 'function'
    ? window.Englishmates.page('')
    : new URL('./', window.location.href).href;
  const workerUrl = new URL('firebase-messaging-sw.js', siteBase).href;

  navigator.serviceWorker.register(workerUrl, { scope: siteBase })
    .catch(error => console.warn('Englishmates app shell could not be registered.', error));

  const installButtons = Array.from(document.querySelectorAll('[data-install-englishmates]'));
  if (!installButtons.length) return;

  let installPrompt = null;
  const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const setButtonVisibility = () => installButtons.forEach(button => { button.hidden = isInstalled(); });

  const dialog = document.createElement('dialog');
  dialog.className = 'em-install-dialog';
  dialog.setAttribute('aria-labelledby', 'emInstallTitle');
  dialog.innerHTML = '<div class="em-install-dialog__card"><p class="em-install-dialog__eyebrow">ENGLISHMATES APP</p><h2 id="emInstallTitle">Add Englishmates to your phone</h2><p id="emInstallInstructions">Use your browser menu to install Englishmates or add it to your Home Screen.</p><button type="button" data-install-dialog-close>Got it</button></div>';
  document.body.appendChild(dialog);

  const style = document.createElement('style');
  style.textContent = '.em-install-dialog{width:min(92vw,430px);padding:0;border:1px solid #334155;border-radius:24px;background:#10192b;color:#f8fafc;box-shadow:0 24px 80px #0009}.em-install-dialog::backdrop{background:#020617c9;backdrop-filter:blur(5px)}.em-install-dialog__card{padding:26px}.em-install-dialog__eyebrow{margin:0 0 8px;color:#a5b4fc;font-size:.7rem;font-weight:900;letter-spacing:.18em}.em-install-dialog h2{margin:0;font-size:1.4rem}.em-install-dialog p:not(.em-install-dialog__eyebrow){color:#a7b4ca;line-height:1.6}.em-install-dialog button{min-height:44px;padding:0 18px;border:0;border-radius:12px;background:linear-gradient(135deg,#2563eb,#7c3aed);color:white;font:inherit;font-weight:800;cursor:pointer}.em-install-dialog button:focus-visible{outline:3px solid #67e8f9;outline-offset:3px}';
  document.head.appendChild(style);

  const closeDialog = dialog.querySelector('[data-install-dialog-close]');
  closeDialog.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });

  function showInstallHelp() {
    const instructions = document.getElementById('emInstallInstructions');
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    instructions.textContent = ios
      ? 'In Safari, tap Share, then choose “Add to Home Screen”.'
      : 'Open your browser menu and choose “Install app” or “Add to Home screen”.';
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else window.alert(instructions.textContent);
  }

  installButtons.forEach(button => button.addEventListener('click', async () => {
    if (!installPrompt) { showInstallHelp(); return; }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    setButtonVisibility();
  }));

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    setButtonVisibility();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    setButtonVisibility();
  });
  setButtonVisibility();
}());
