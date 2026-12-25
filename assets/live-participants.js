(() => {
  'use strict';
  const tracks = new Map();
  let context, frameId = 0, lastPaint = 0;
  const bars = 15;
  function audioContext() {
    if (!context && (window.AudioContext || window.webkitAudioContext)) {
      const Context = window.AudioContext || window.webkitAudioContext;
      try { context = new Context(); } catch (_) {}
    }
    if (context?.state === 'suspended') context.resume().catch(() => {});
    return context;
  }
  function detach(key) {
    const entry = tracks.get(key);
    if (!entry) return;
    try { entry.source?.disconnect(); entry.analyser?.disconnect(); } catch (_) {}
    tracks.delete(key);
  }
  function setTrack(key, track) {
    if (!key || tracks.get(key)?.track === track) return;
    detach(key);
    if (track) {
      const entry = { track };
      try {
        const ctx = audioContext();
        const media = track.getMediaStreamTrack?.();
        if (ctx && media) {
          entry.source = ctx.createMediaStreamSource(new MediaStream([media]));
          entry.analyser = ctx.createAnalyser();
          entry.analyser.fftSize = 256;
          entry.analyser.smoothingTimeConstant = .72;
          entry.source.connect(entry.analyser);
          entry.data = new Uint8Array(entry.analyser.frequencyBinCount);
        }
      } catch (_) {}
      tracks.set(key, entry);
      if (!frameId) frameId = requestAnimationFrame(paint);
    }
    document.querySelectorAll('[data-live-key]').forEach(card => {
      if (card.dataset.liveKey === key) updateCard(card);
    });
  }
  function clear(prefix) {
    [...tracks.keys()].filter(key => key.startsWith(prefix)).forEach(key => setTrack(key, null));
    if (!tracks.size && frameId) { cancelAnimationFrame(frameId); frameId = 0; }
  }
  function updateCard(card) {
    const entry = tracks.get(card.dataset.liveKey);
    const muted = card.dataset.muted === 'true';
    card.classList.toggle('is-audio-connected', !!entry && !muted);
    card.classList.toggle('is-muted', muted);
    card.querySelector('.live-person-status').textContent = muted ? 'Microphone muted' : entry ? 'Audio connected' : card.dataset.status;
    if (!entry || muted) card.querySelectorAll('.live-wave-bar').forEach(bar => bar.style.height = '4px');
  }
  function paint(time) {
    frameId = 0;
    if (!tracks.size) return;
    if (!document.hidden && time - lastPaint > 55) {
      lastPaint = time;
      document.querySelectorAll('.live-person-card.is-audio-connected').forEach(card => {
        const entry = tracks.get(card.dataset.liveKey);
        if (!entry) return;
        let level = 0;
        try { level = Number(entry.track.getVolumeLevel?.() || 0); } catch (_) {}
        if (entry.analyser?.context.state === 'running') entry.analyser.getByteFrequencyData(entry.data);
        card.querySelectorAll('.live-wave-bar').forEach((bar, index) => {
          const frequency = entry.data && entry.analyser?.context.state === 'running'
            ? entry.data[Math.min(entry.data.length - 1, 2 + Math.floor(index * 1.8))] / 255 : level;
          const height = 4 + Math.min(1, Math.max(frequency, level * .45)) * (20 + (index % 4) * 3);
          bar.style.height = Math.round(height) + 'px';
        });
      });
    }
    frameId = requestAnimationFrame(paint);
  }
  function avatarUrl(value) {
    if (/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value || '')) return value;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && (url.hostname === 'googleusercontent.com' || url.hostname.endsWith('.googleusercontent.com') || url.hostname === 'firebasestorage.googleapis.com')) return url.href;
    } catch (_) {}
    return '';
  }
  function render(target, people) {
    if (!target) return;
    const previous = new Map([...target.children].map(card => [card.dataset.liveKey, card]));
    const cards = people.map(person => {
      let card = previous.get(person.key);
      if (!card) {
        card = document.createElement('article');
        card.className = 'live-person-card';
        card.dataset.liveKey = person.key;
        card.innerHTML = '<div class="live-person-top"><div class="live-person-avatar"></div><div class="live-person-copy"><p class="live-person-name"></p><p class="live-person-role"></p></div></div><div class="live-wave" aria-hidden="true">' + '<span class="live-wave-bar"></span>'.repeat(bars) + '</div><p class="live-person-status"></p>';
      }
      const avatar = card.querySelector('.live-person-avatar');
      const url = avatarUrl(person.avatar);
      const initial = Array.from(String(person.name || 'L').trim())[0]?.toUpperCase() || 'L';
      if (avatar.dataset.source !== (url || initial)) {
        avatar.dataset.source = url || initial;
        avatar.replaceChildren();
        if (url) {
          const img = document.createElement('img');
          img.alt = '';
          img.src = url;
          img.addEventListener('error', () => { avatar.textContent = initial; }, { once:true });
          avatar.append(img);
        } else avatar.textContent = initial;
      }
      card.querySelector('.live-person-name').textContent = person.name || 'Learner';
      card.querySelector('.live-person-role').textContent = person.role || 'Learner';
      card.dataset.status = person.status || 'In session';
      card.dataset.muted = String(!!person.muted);
      updateCard(card);
      return card;
    });
    if (cards.length !== target.children.length || cards.some((card, index) => target.children[index] !== card)) target.replaceChildren(...cards);
  }
  document.addEventListener('pointerdown', () => { if (context?.state === 'suspended') audioContext(); }, { passive:true });
  document.addEventListener('keydown', () => { if (context?.state === 'suspended') audioContext(); });
  window.LiveParticipants = { render, setTrack, clear };
})();
