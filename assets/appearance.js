(function () {
  'use strict';

  const storageKey = 'englishmates-appearance-mode';
  const root = document.documentElement;
  const siteHome = new URL('../', document.currentScript.src).href;
  const systemPreference = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const validModes = new Set(['light', 'dark', 'system']);
  let mode = 'system';

  try {
    const saved = window.localStorage.getItem(storageKey);
    if (validModes.has(saved)) mode = saved;
  } catch (_) {}

  function effectiveMode() {
    return mode === 'system' ? (systemPreference && systemPreference.matches ? 'dark' : 'light') : mode;
  }

  function applyMode() {
    const effective = effectiveMode();
    root.dataset.emAppearanceMode = mode;
    root.dataset.emColorScheme = effective;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute('content', effective === 'light' ? '#f4f7fc' : '#070b17');
    document.querySelectorAll('[data-appearance-choice]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.appearanceChoice === mode));
    });
    const summary = document.querySelector('.em-appearance-picker > summary');
    if (summary) summary.title = 'Appearance: ' + mode[0].toUpperCase() + mode.slice(1);
  }

  function chooseMode(nextMode) {
    if (!validModes.has(nextMode)) return;
    mode = nextMode;
    try { window.localStorage.setItem(storageKey, mode); } catch (_) {}
    applyMode();
  }

  function mountHomeLink() {
    const pathname = String(window.location.pathname || '/').replace(/\/+$/, '') || '/';
    if (pathname === '/' || /\/index\.html$/i.test(pathname) || document.querySelector('.em-home-link')) return;
    const header = document.querySelector('body > header, body > main > header, body > main > div > header');
    const nav = header && header.querySelector(':scope > nav');
    const alreadyHasHome = nav && Array.from(nav.querySelectorAll('a')).some((link) =>
      link.textContent.trim().toLowerCase() === 'home' && /^(?:\.\/?|\/|index\.html)$/i.test(link.getAttribute('href') || '')
    );
    if (alreadyHasHome) return;

    const link = document.createElement('a');
    link.className = 'em-home-link';
    link.href = siteHome;
    link.setAttribute('aria-label', 'Go to Englishmates home');
    link.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" focusable="false"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg><span class="em-home-label">Home</span>';

    if (nav) {
      nav.appendChild(link);
      return;
    }

    const actionGroup = header && Array.from(header.children).reverse().find((element) =>
      element.querySelectorAll('a,button').length >= 2
    );
    if (actionGroup && getComputedStyle(actionGroup).display !== 'none') {
      actionGroup.appendChild(link);
      return;
    }

    if (header && !header.classList.contains('brand')) {
      header.appendChild(link);
      return;
    }
    const utility = document.createElement('nav');
    utility.className = 'em-utility-nav';
    utility.dataset.emUtilityNav = '';
    utility.setAttribute('aria-label', 'Site navigation');
    utility.appendChild(link);
    document.body.prepend(utility);
  }

  function mountPicker() {
    if (document.querySelector('.em-appearance-picker')) return;
    mountHomeLink();
    const picker = document.createElement('details');
    picker.className = 'em-appearance-picker';
    picker.innerHTML = '<summary aria-label="Choose light, dark, or system appearance" title="Appearance: System"><svg aria-hidden="true" viewBox="0 0 24 24" focusable="false"><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42m0-12.72-1.42 1.42m-9.88 9.88-1.42 1.42M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"/></svg><span>Appearance</span></summary><div class="em-appearance-options" role="group" aria-label="Appearance mode"><button type="button" data-appearance-choice="light" aria-pressed="false">Light</button><button type="button" data-appearance-choice="dark" aria-pressed="false">Dark</button><button type="button" data-appearance-choice="system" aria-pressed="false">System</button></div></details>';

    const header = document.querySelector('body > header, body > main > header, body > main > div > header');
    const nav = document.querySelector('[data-em-utility-nav]') || (header && header.querySelector(':scope > nav'));
    if (nav) {
      nav.appendChild(picker);
    } else if (header && !header.classList.contains('brand')) {
      header.appendChild(picker);
    } else {
      picker.classList.add('em-appearance-floating');
      document.body.appendChild(picker);
    }
    picker.querySelectorAll('[data-appearance-choice]').forEach((button) => {
      button.addEventListener('click', () => {
        chooseMode(button.dataset.appearanceChoice);
        picker.open = false;
      });
    });
    picker.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') picker.open = false;
    });
    applyMode();
  }

  applyMode();
  if (systemPreference) {
    const onSystemChange = () => { if (mode === 'system') applyMode(); };
    if (systemPreference.addEventListener) systemPreference.addEventListener('change', onSystemChange);
    else if (systemPreference.addListener) systemPreference.addListener(onSystemChange);
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey) return;
    mode = validModes.has(event.newValue) ? event.newValue : 'system';
    applyMode();
  });
  function mountClickLights() {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    function burst(x, y) {
      if (reduced.matches) return;
      for (let i = 0; i < 10; i++) {
        const star = document.createElement('span');
        const spread = (Math.random() - .5) * 90;
        star.className = 'em-click-star';
        star.setAttribute('aria-hidden', 'true');
        star.style.left = x + 'px'; star.style.top = y + 'px';
        star.style.setProperty('--size', (10 + Math.random() * 12) + 'px');
        star.style.setProperty('--spread', spread + 'px');
        star.style.setProperty('--drift', (spread * 1.5) + 'px');
        star.style.setProperty('--fall', (45 + Math.random() * 55) + 'px');
        star.style.setProperty('--star-color', ['#fff', '#a5eaff', '#c4b5fd'][i % 3]);
        star.style.animationDelay = (i * 12) + 'ms';
        document.body.appendChild(star);
        star.addEventListener('animationend', () => star.remove(), { once:true });
      }
    }
    document.addEventListener('click', event => {
      const target = event.target.closest('a, button, summary');
      if (!event.isTrusted || !target || target.disabled || reduced.matches) return;
      const box = target.getBoundingClientRect();
      burst(event.detail ? event.clientX : box.left + box.width / 2, event.detail ? event.clientY : box.top + box.height / 2);
      if (target.tagName === 'A' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && !target.target) {
        try {
          const destination = new URL(target.href, location.href);
          if (destination.origin === location.origin && destination.pathname !== location.pathname) {
            sessionStorage.setItem('em-next-page-lights', String(Date.now()));
          }
        } catch (_) {}
      }
    });
    try {
      const time = Number(sessionStorage.getItem('em-next-page-lights'));
      sessionStorage.removeItem('em-next-page-lights');
      if (time && Date.now() - time < 4000) burst(window.innerWidth * .5, 90);
    } catch (_) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountClickLights, { once:true });
  else mountClickLights();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountPicker, { once: true });
  else mountPicker();
})();
