(function () {
  'use strict';
  const track = document.getElementById('lmsCourseGrid');
  const controls = document.querySelector('.em-carousel-controls');
  if (!track || !controls) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pause = controls.querySelector('[data-course-pause]');
  let paused = motion.matches, hovering = false, focused = false;
  track.classList.add('em-course-carousel');
  function update() {
    const scrollable = track.scrollWidth > track.clientWidth + 2;
    controls.hidden = !scrollable;
    pause.textContent = paused ? 'Play' : 'Pause';
    pause.setAttribute('aria-pressed', String(paused));
  }
  function move(direction) {
    const items = Array.from(track.children);
    if (items.length < 2) return;
    const start = items[0].offsetLeft;
    const positions = items.map(item => Math.min(track.scrollWidth - track.clientWidth, item.offsetLeft - start))
      .filter((position, index, all) => index === 0 || Math.abs(position - all[index - 1]) > 2);
    const current = track.scrollLeft;
    const target = direction > 0 ? positions.find(position => position > current + 3) ?? positions[0]
      : positions.slice().reverse().find(position => position < current - 3) ?? positions[positions.length - 1];
    track.scrollTo({ left: target, behavior: motion.matches ? 'instant' : 'smooth' });
  }
  controls.querySelector('[data-course-prev]').addEventListener('click', () => move(-1));
  controls.querySelector('[data-course-next]').addEventListener('click', () => move(1));
  pause.addEventListener('click', () => { paused = !paused; update(); });
  const region = track.parentElement;
  region.addEventListener('pointerenter', () => { hovering = true; });
  region.addEventListener('pointerleave', () => { hovering = false; });
  region.addEventListener('focusin', () => { focused = true; });
  region.addEventListener('focusout', event => { if (!region.contains(event.relatedTarget)) focused = false; });
  new MutationObserver(update).observe(track, { childList: true });
  window.addEventListener('resize', update);
  motion.addEventListener('change', () => { if (motion.matches) paused = true; update(); });
  window.setInterval(() => {
    if (!paused && !hovering && !focused && !document.hidden && !controls.hidden) move(1);
  }, 6000);
  update();
}());
