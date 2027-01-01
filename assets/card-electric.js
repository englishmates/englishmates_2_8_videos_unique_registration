(function () {
  'use strict';
  const selector = '.em-live-card, .tutor-profile-card, .pre-signup-feature-card, .learner-feature-card';
  const visible = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    entries.forEach(entry => entry.target.classList.toggle('is-electric-visible', entry.isIntersecting));
  }, { rootMargin:'40px' }) : null;
  function decorate(card) {
    if (card.classList.contains('em-electric-card')) return;
    const siblings = card.parentElement ? Array.from(card.parentElement.children).filter(el => el.matches(selector)) : [card];
    const index = Math.max(0, siblings.indexOf(card));
    card.style.setProperty('--em-electric-delay', ((index % 4) * 3) + 's');
    card.classList.add('em-electric-card');
    const edge = document.createElement('span');
    edge.className = 'em-electric-edge';
    edge.setAttribute('aria-hidden', 'true');
    card.appendChild(edge);
    if (visible) visible.observe(card);
    else card.classList.add('is-electric-visible');
  }
  function scan(root) {
    if (!(root instanceof Element)) return;
    if (root.matches(selector)) decorate(root);
    root.querySelectorAll(selector).forEach(decorate);
  }
  scan(document.documentElement);
  new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(scan)))
    .observe(document.body, { childList:true, subtree:true });
})();
