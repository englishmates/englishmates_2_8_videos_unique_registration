(function () {
  'use strict';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function carousel(track, previous, next, pause, itemSelector) {
    if (!track || !previous || !next || !pause) return;
    let paused = motion.matches, hovering = false, focused = false;
    const continuous = track.id === 'lmsCourseGrid';
    let position = null, lastFrame = null, manualUntil = 0, inView = true;
    let courseOpened = false, touchStart = null, manualScrolling = false, settleTimer;
    function hold() {
      manualUntil = performance.now() + (continuous ? 650 : 4000);
      position = null;
      lastFrame = null;
      track.classList.remove('em-auto-scrolling');
    }
    const controls = [previous, next, pause];
    function update() {
      const available = track.querySelectorAll(itemSelector).length > 1 && track.scrollWidth > track.clientWidth + 2;
      previous.disabled = next.disabled = !available;
      pause.hidden = !available;
      pause.textContent = paused ? 'Play' : 'Pause';
      pause.setAttribute('aria-pressed', String(paused));
      pause.setAttribute('aria-label', (paused ? 'Play' : 'Pause') + (track.id === 'publicTutorList' ? ' tutor carousel' : ' course carousel'));
      return available;
    }
    function move(direction) {
      const items = Array.from(track.querySelectorAll(itemSelector));
      if (items.length < 2) return;
      const start = items[0].getBoundingClientRect().left;
      const max = track.scrollWidth - track.clientWidth;
      const positions = items.map(item => Math.min(max, Math.max(0, item.getBoundingClientRect().left - start)))
        .filter((position, index, all) => index === 0 || Math.abs(position - all[index - 1]) > 2);
      const current = track.scrollLeft;
      const nextPosition = direction > 0 ? positions.find(position => position > current + 3) : positions.slice().reverse().find(position => position < current - 3);
      const wrapping = nextPosition === undefined;
      const target = wrapping ? (direction > 0 ? positions[0] : positions[positions.length - 1]) : nextPosition;
      track.scrollTo({ left: target, behavior: motion.matches || wrapping ? 'instant' : 'smooth' });
    }
    previous.addEventListener('click', () => { hold(); move(-1); });
    next.addEventListener('click', () => { hold(); move(1); });
    pause.addEventListener('click', () => { paused = !paused; hold(); if (!paused) manualUntil = 0; update(); });
    const regions = [track, ...controls];
    if (!continuous) regions.forEach(region => {
      region.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') hovering = true; });
      region.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') hovering = false; });
      region.addEventListener('focusin', () => { focused = continuous ? track.contains(document.activeElement) : true; });
      region.addEventListener('focusout', event => {
        focused = continuous ? track.contains(event.relatedTarget) : regions.some(item => item.contains(event.relatedTarget));
      });
    });
    if (continuous) {
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => { inView = entries[0].isIntersecting; }, { threshold:0.05 }).observe(track);
      }
      // A tap can focus an anchor on Android. Only a real horizontal gesture
      // should interrupt scrolling; opening a course is handled separately.
      function settle() {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          manualScrolling = false;
          position = null;
          lastFrame = null;
        }, 220);
      }
      function beginManualScroll() {
        manualScrolling = true;
        position = null;
        lastFrame = null;
      }
      track.addEventListener('touchstart', event => {
        const touch = event.touches[0];
        touchStart = touch ? { x:touch.clientX, y:touch.clientY } : null;
      }, { passive:true });
      track.addEventListener('touchmove', event => {
        const touch = event.touches[0];
        if (!touchStart || !touch) return;
        const dx = Math.abs(touch.clientX - touchStart.x), dy = Math.abs(touch.clientY - touchStart.y);
        if (dx > 8 && dx > dy) { clearTimeout(settleTimer); beginManualScroll(); }
      }, { passive:true });
      ['touchend', 'touchcancel'].forEach(name => track.addEventListener(name, () => {
        touchStart = null;
        if (manualScrolling) settle();
      }, { passive:true }));
      track.addEventListener('wheel', event => {
        if (Math.abs(event.deltaX) > 0 || (event.shiftKey && Math.abs(event.deltaY) > 0)) {
          beginManualScroll(); settle();
        }
      }, { passive:true });
      track.addEventListener('scroll', () => {
        if (manualScrolling && !touchStart) settle();
      }, { passive:true });
      track.addEventListener('click', event => {
        if (!event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.target.closest('a[href*="course-details.html"]')) {
          courseOpened = true;
          position = null;
          lastFrame = null;
        }
      });
      window.addEventListener('pageshow', () => {
        courseOpened = false;
        position = null;
        lastFrame = null;
      });
      function frame(time) {
        const max = track.scrollWidth - track.clientWidth;
        const running = inView && !paused && !courseOpened && !manualScrolling && !document.hidden && time >= manualUntil && max > 2;
        if (running && !motion.matches) {
          if (position === null) position = track.scrollLeft;
          track.classList.add('em-auto-scrolling');
          if (lastFrame !== null) {
            position += Math.min(40, time - lastFrame) * .065;
            if (position >= max) position = 0;
            track.scrollLeft = position;
          }
          lastFrame = time;
        } else {
          track.classList.remove('em-auto-scrolling');
          position = null;
          lastFrame = null;
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }
    new MutationObserver(() => { position = null; update(); }).observe(track, { childList: true });
    window.addEventListener('resize', update);
    motion.addEventListener('change', () => { if (motion.matches) paused = true; update(); });
    window.setInterval(() => { if ((!continuous || motion.matches) && !paused && !hovering && !focused && !document.hidden && update()) move(1); }, 6000);
    update();
  }

  const courses = document.getElementById('lmsCourseGrid');
  const controls = document.querySelector('.em-carousel-controls');
  if (courses && controls) {
    courses.classList.add('em-course-carousel');
    carousel(courses, controls.querySelector('[data-course-prev]'), controls.querySelector('[data-course-next]'), controls.querySelector('[data-course-pause]'), ':scope > article');
    const refresh = () => { controls.hidden = courses.querySelectorAll(':scope > article').length < 2 || courses.scrollWidth <= courses.clientWidth + 2; };
    new MutationObserver(refresh).observe(courses, { childList: true });
    window.addEventListener('resize', refresh);
    refresh();
  }
  carousel(document.getElementById('publicTutorList'), document.getElementById('tutorCardsPrev'), document.getElementById('tutorCardsNext'), document.getElementById('tutorCardsPause'), ':scope > article');
}());
