(function () {
  'use strict';

  const defaults = {
    theme: 'aurora',
    visibility: { trust: true, tutor: true, hub: true, gallery: true, cta: true },
    home: {
      hero: {
        badge: 'WELCOME TO ENGLISHMATES', welcomeTitle: 'Learn English. Speak freely. Grow confidently.',
        description: 'Explore practical courses, meet experienced tutors, practise with speaking partners and try interactive English challenges.',
        proof1: 'Courses for every goal', proof2: 'Learn with tutors', proof3: 'Practise and play'
      },
      trust: { value1: '5+ Years', label1: 'Teaching experience', value2: 'Sunday', label2: 'AI workshops', value3: 'Practical', label3: 'Speaking activities', value4: 'Ratangarh', label4: 'Pooja Market' },
      tutor: {
        eyebrow: 'Meet the team · Find your fit', title: 'Meet your tutor. Book your demo.',
        description: 'Compare approved tutors, view their introductions and real availability, then reserve a 30-minute demo at the tutor’s listed price.',
        studentTitle: 'Student Experience', studentDescription: 'Compare approved tutors, check their current 30-minute slots and tutor-specific fees, then reserve a demo session.',
        tutorTitle: 'Tutor Experience', tutorDescription: 'Approved teachers can sign in to set their weekly teaching hours and block dates when they are unavailable.',
        bookingEyebrow: 'Real tutors · protected introductions', bookingTitle: 'Meet your tutor. Book a demo.', bookingDescription: 'Browse approved tutors, check their real availability and price, then reserve a 30-minute demo session.'
      },
      hub: {
        eyebrow: 'Englishmates Learning Hub', title: 'Your next step starts here.', description: 'Courses, speaking practice and tutor support—connected in one place. Choose what you want to do and jump straight in.',
        intro: 'Find a course, practise speaking, meet a tutor, or continue a lesson.',
        learnerCourseTitle: 'Explore courses', learnerCourseDescription: 'Compare course details, levels and fees, then open a course to enroll.', learnerCourseAction: 'Browse courses',
        learnerCommunityTitle: 'Talk and practice', learnerCommunityDescription: 'Meet speaking partners and practise live voice conversations in a friendly space.', learnerCommunityAction: 'Practise speaking',
        learnerTutorTitle: 'Find a tutor', learnerTutorDescription: 'Watch tutor introductions, check availability and request a 30-minute session.', learnerTutorAction: 'Meet the tutors',
        learnerProgressTitle: 'My Learning', learnerProgressDescription: 'Return to your student dashboard to see enrollments and continue lessons.', learnerProgressAction: 'Open dashboard',
        tutorDashboardTitle: 'Teacher dashboard', tutorDashboardDescription: 'Update your introduction video, set teaching hours, manage blocked dates and respond to booking requests.', tutorDashboardAction: 'Open teacher dashboard',
        tutorApplyTitle: 'Apply to teach', tutorApplyDescription: 'Create your tutor profile and send it to the Englishmates team for review.', tutorApplyAction: 'Start an application',
        tutorListingTitle: 'See the tutor listing', tutorListingDescription: 'Check how approved tutor profiles, introduction videos and available sessions appear to learners.', tutorListingAction: 'View tutor profiles'
      },
      gallery: {
        eyebrow: 'Inside Englishmates', title: 'Real classrooms. Real practice.',
        description: 'A glimpse of the learning environment, speaking activities and sessions at Englishmates — using our own institute media.',
        caption1: 'Public Speaking & Communication', caption2: 'Interactive Classroom', caption3: 'Group Discussion', caption4: 'Speaking Practice',
        caption5: 'Batch Session', caption6: 'Learning Together', caption7: 'Batch Interaction', caption8: 'Student Engagement'
      },
      cta: { eyebrow: 'Start here', title: 'Ready to speak, learn & grow?', description: 'Choose a course to see its full details, fee, and enrollment steps.', buttonLabel: 'Browse all courses' },
      pages: {
        courses: {
          title: 'Learn spoken English at your own pace.', description: 'Browse recorded, online, and in-person English courses. Open a course to see its details, schedule, and enrollment options.',
          recordedEyebrow: 'Choose your level', recordedTitle: '30-day recorded English courses', recordedDescription: 'Choose the level that fits you. Course access validity and included benefits are shown on each course.',
          browseEyebrow: 'Explore more', browseTitle: 'Online, offline and other courses', browseDescription: 'Recorded tier courses appear above. Browse other published courses below.'
        },
        community: { eyebrow: 'Englishmates Calling Community', titleLead: 'Practise English with a', titleAccent: 'real speaking partner.', description: 'Build speaking confidence with private one-to-one calls, live group topic rooms and friendly English quiz battles, in a safe audio-only community for adult learners in India.' },
        communityProfile: { title: 'Build your English speaking profile.', description: 'This community is for adults in India. Sign in with Google or create an email/password account, verify your email, then answer the guided profile one step at a time. Access activates automatically when the required profile and consent are complete.' },
        studentDashboard: { title: 'Student dashboard', description: 'Sign in to view your courses, payment reviews and learning progress.' },
        teacherDashboard: { title: 'Teacher Dashboard', description: 'Manage your weekly teaching hours, block dates when you are unavailable, and review incoming class requests. All times use India Standard Time (IST).' },
        footerTagline: 'Englishmates · Master English. Unlock Your Future.'
      },
      media: {
        founderImage: './bhagirath-dayma-profile.png', galleryImage1: './activity-public-speaking-ai.png', galleryImage2: './activity-classroom-01.jpg',
        galleryImage3: './activity-group-discussion.jpg', galleryImage4: './activity-classroom-02.jpg', galleryImage5: './activity-batch-july-2025.jpg',
        galleryImage6: './activity-classroom-03.jpg', galleryImage7: './activity-batch-community.jpg', galleryImage8: './activity-student-session.jpg',
        heroImage: '', heroVideo: '', launchCourseImage: '', launchCourseVideo: '', launchTutorImage: '', launchTutorVideo: '',
        launchTalkImage: '', launchTalkVideo: '', launchRoomsImage: '', launchRoomsVideo: '', launchQuizImage: '', launchQuizVideo: '',
        learnerCourseImage: '', learnerCommunityImage: '', learnerTutorImage: '', learnerProgressImage: '',
        tutorDashboardImage: '', tutorApplyImage: '', tutorListingImage: ''
      }
    }
  };

  function merge(base, incoming) {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return base;
    const result = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    Object.keys(incoming).forEach(key => {
      if (base && typeof base[key] === 'object' && !Array.isArray(base[key])) result[key] = merge(base[key], incoming[key]);
      else if (Object.prototype.hasOwnProperty.call(base || {}, key)) result[key] = incoming[key];
    });
    return result;
  }
  function getPath(object, path) {
    return String(path || '').split('.').reduce((value, key) => value == null ? undefined : value[key], object);
  }
  function safeImageUrl(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    try {
      const url = new URL(text, document.baseURI);
      if (url.protocol === 'https:' || url.origin === window.location.origin) return url.href;
    } catch (_) {}
    return '';
  }
  const launchMedia = {
    course: { id: 'preSignupCourseVisual', image: 'launchCourseImage', video: 'launchCourseVideo', alt: 'Englishmates course preview' },
    tutor: { id: 'preSignupTutorVisual', image: 'launchTutorImage', video: 'launchTutorVideo', alt: 'Englishmates tutor preview' },
    talk: { id: 'preSignupTalkVisual', image: 'launchTalkImage', video: 'launchTalkVideo', alt: 'Englishmates Calling Community preview' },
    quiz: { id: 'preSignupQuizVisual', image: 'launchQuizImage', video: 'launchQuizVideo', alt: 'Englishmates quiz challenge preview' }
  };
  function safeVideoUrl(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    try {
      const url = new URL(text, document.baseURI);
      return url.protocol === 'https:' || url.origin === window.location.origin ? url.href : '';
    } catch (_) { return ''; }
  }
  function applyLaunchMedia(settings, root) {
    const target = root || document;
    Object.keys(launchMedia).forEach(key => {
      const spec = launchMedia[key], node = target.getElementById ? target.getElementById(spec.id) : target.querySelector('#' + spec.id);
      if (!node) return;
      if (!node.dataset.emLaunchMediaBaseClass) node.dataset.emLaunchMediaBaseClass = node.className;
      node.querySelector('[data-launch-media-layer]')?.remove();
      node.className = node.dataset.emLaunchMediaBaseClass;
      const image = safeImageUrl(getPath(settings, 'home.media.' + spec.image));
      const video = safeVideoUrl(getPath(settings, 'home.media.' + spec.video));
      if (!image && !video) return;
      node.classList.remove('grid', 'place-items-center', 'p-4');
      node.classList.add('p-0');
      node.style.aspectRatio = '16 / 10';
      node.style.minHeight = '190px';
      const layer = document.createElement('div');
      layer.dataset.launchMediaLayer = 'true';
      layer.className = 'absolute inset-0 z-10 overflow-hidden rounded-[inherit]';
      if (image) {
        const photo = document.createElement('img');
        photo.src = image;
        photo.alt = spec.alt;
        photo.loading = 'lazy';
        photo.className = 'absolute inset-0 h-full w-full object-cover';
        layer.appendChild(photo);
      }
      if (video) {
        const player = document.createElement('video');
        player.src = video;
        if (image) player.poster = image;
        player.controls = true;
        player.preload = 'metadata';
        player.playsInline = true;
        player.setAttribute('aria-label', spec.alt + ' cinematic video');
        player.className = 'absolute inset-0 h-full w-full bg-black object-contain opacity-0 transition-opacity';
        player.addEventListener('playing', () => { player.style.opacity = '1'; play.hidden = true; }, { once: true });
        player.addEventListener('error', () => {
          player.remove();
          play.textContent = 'Preview unavailable · refresh to retry';
          play.disabled = true;
          play.classList.add('cursor-not-allowed', 'opacity-90');
          if (!image) window.setTimeout(() => layer.remove(), 1800);
        }, { once: true });
        const play = document.createElement('button');
        play.type = 'button';
        play.className = 'absolute inset-x-4 bottom-4 z-20 mx-auto w-fit rounded-full border border-white/20 bg-slate-950/85 px-5 py-3 text-sm font-extrabold text-white shadow-xl backdrop-blur';
        play.textContent = '▶ Play preview';
        play.setAttribute('aria-label', 'Play ' + spec.alt + ' video');
        play.addEventListener('click', async () => {
          play.textContent = 'Loading preview…';
          try { await player.play(); }
          catch (_) { play.textContent = '▶ Tap to play preview'; }
        });
        layer.append(player, play);
      }
      node.appendChild(layer);
    });
  }
  function applyHomeHeroMedia(settings, root) {
    const target = root || document;
    const stage = target.getElementById ? target.getElementById('homeCinematicVisual') : target.querySelector('#homeCinematicVisual');
    if (!stage) return;
    const image = safeImageUrl(getPath(settings, 'home.media.heroImage'));
    const video = safeVideoUrl(getPath(settings, 'home.media.heroVideo'));
    const previous = stage.querySelector('#homeCinematicMedia');
    if (previous instanceof HTMLVideoElement) { previous.pause(); previous.removeAttribute('src'); previous.load(); }
    previous?.remove();
    stage.querySelector('#homeCinematicPoster')?.remove();
    const fallback = stage.querySelector('[data-home-hero-fallback]');
    if (fallback) fallback.classList.toggle('hidden', !!image);
    const toggle = target.getElementById ? target.getElementById('homeHeroVideoToggle') : target.querySelector('#homeHeroVideoToggle');
    if (!image && !video) { if (toggle) toggle.hidden = true; return; }
    let media;
    if (video) {
      media = document.createElement('video');
      media.src = video;
      if (image) media.poster = image;
      media.muted = true;
      media.loop = true;
      media.playsInline = true;
      media.preload = 'metadata';
      media.setAttribute('muted', '');
      media.setAttribute('playsinline', '');
      media.setAttribute('aria-hidden', 'true');
      media.className = 'absolute inset-0 h-full w-full object-cover';
      media.style.opacity = '0';
      media.addEventListener('loadeddata', () => {
        media.style.opacity = '1';
        if (fallback) fallback.classList.add('hidden');
      }, { once: true });
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (toggle) {
        toggle.hidden = false;
        toggle.setAttribute('aria-pressed', String(!reduceMotion));
        toggle.setAttribute('aria-label', reduceMotion ? 'Play welcome video' : 'Pause welcome video');
        toggle.textContent = reduceMotion ? '▶ Play video' : 'Ⅱ Pause video';
      }
      if (!reduceMotion) media.play().catch(() => {
        if (toggle) { toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('aria-label', 'Play welcome video'); toggle.textContent = '▶ Play video'; }
      });
      media.addEventListener('error', () => {
        media.remove();
        if (fallback) fallback.classList.toggle('hidden', !!image);
        if (toggle) toggle.hidden = true;
      }, { once: true });
      if (image) {
        const poster = document.createElement('img');
        poster.id = 'homeCinematicPoster';
        poster.src = image;
        poster.alt = '';
        poster.className = 'absolute inset-0 h-full w-full object-cover';
        stage.insertBefore(poster, stage.firstChild);
      }
    } else {
      media = document.createElement('img');
      media.src = image;
      media.alt = '';
      media.loading = 'eager';
      media.className = 'absolute inset-0 h-full w-full object-cover';
      if (toggle) toggle.hidden = true;
    }
    media.id = 'homeCinematicMedia';
    stage.insertBefore(media, stage.firstChild);
    if (toggle && !toggle.dataset.bound) {
      toggle.dataset.bound = 'true';
      toggle.addEventListener('click', () => {
        const player = stage.querySelector('#homeCinematicMedia');
        if (!(player instanceof HTMLVideoElement)) return;
        if (player.paused) player.play().then(() => {
          toggle.setAttribute('aria-pressed', 'true'); toggle.setAttribute('aria-label', 'Pause welcome video'); toggle.textContent = 'Ⅱ Pause video';
        }).catch(() => {});
        else { player.pause(); toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('aria-label', 'Play welcome video'); toggle.textContent = '▶ Play video'; }
      });
    }
  }
  const communityMedia = {
    talk: { image: 'launchTalkImage', video: 'launchTalkVideo', alt: 'One-to-one English speaking call preview' },
    rooms: { image: 'launchRoomsImage', video: 'launchRoomsVideo', alt: 'Englishmates group topic room preview' },
    quiz: { image: 'launchQuizImage', video: 'launchQuizVideo', alt: 'Englishmates quiz challenge preview' }
  };
  let activeCommunityVisual = 'talk';
  function applyCommunityVisuals(settings, root) {
    const target = root || document;
    const stage = target.getElementById ? target.getElementById('communityCinematicStage') : target.querySelector('#communityCinematicStage');
    if (!stage) return;
    const spec = communityMedia[activeCommunityVisual] || communityMedia.talk;
    const image = safeImageUrl(getPath(settings, 'home.media.' + spec.image));
    const video = safeVideoUrl(getPath(settings, 'home.media.' + spec.video));
    const previousMedia = stage.querySelector('#communityVisualMedia');
    if (previousMedia instanceof HTMLVideoElement) { previousMedia.pause(); previousMedia.removeAttribute('src'); previousMedia.load(); }
    previousMedia?.remove();
    stage.querySelector('#communityVisualPoster')?.remove();
    const fallback = stage.querySelector('[data-community-visual-fallback]');
    if (fallback) fallback.classList.toggle('hidden', !!image);
    if (!image && !video) return;
    let media;
    if (video) {
      media = document.createElement('video');
      media.src = video;
      if (image) media.poster = image;
      media.muted = true;
      media.loop = true;
      media.playsInline = true;
      media.preload = 'metadata';
      media.setAttribute('muted', '');
      media.setAttribute('aria-label', spec.alt);
      media.style.opacity = '0';
      media.addEventListener('loadeddata', () => {
        media.style.opacity = '1';
        if (fallback) fallback.classList.add('hidden');
      }, { once: true });
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) media.controls = true;
      else {
        media.autoplay = true;
        media.setAttribute('autoplay', '');
        media.play().catch(() => {});
      }
      media.addEventListener('error', () => { media.remove(); if (fallback) fallback.classList.toggle('hidden', !!image); }, { once: true });
      if (image) {
        const poster = document.createElement('img');
        poster.id = 'communityVisualPoster';
        poster.src = image;
        poster.alt = spec.alt;
        poster.className = 'absolute inset-0 h-full w-full object-cover';
        stage.insertBefore(poster, stage.firstChild);
      }
    } else {
      media = document.createElement('img');
      media.src = image;
      media.alt = spec.alt;
      media.loading = 'lazy';
    }
    media.id = 'communityVisualMedia';
    media.className = 'absolute inset-0 h-full w-full bg-black object-cover';
    stage.insertBefore(media, stage.firstChild);
  }
  function selectCommunityVisual(key) {
    if (!Object.prototype.hasOwnProperty.call(communityMedia, key)) return;
    activeCommunityVisual = key;
    applyCommunityVisuals(activeSettings, document);
  }  let activeSettings = merge(defaults, {});
  function apply(content, root) {
    const target = root || document;
    const settings = merge(defaults, content || {});
    activeSettings = settings;
    if (target === document) document.documentElement.dataset.emTheme = settings.theme;
    target.querySelectorAll('[data-site-copy]').forEach(node => {
      const value = getPath(settings, node.dataset.siteCopy);
      if (typeof value === 'string') node.textContent = value;
    });
    target.querySelectorAll('[data-site-image]').forEach(node => {
      const src = safeImageUrl(getPath(settings, node.dataset.siteImage));
      if (src) node.src = src;
    });
    applyHomeHeroMedia(settings, target);
    applyLaunchMedia(settings, target);
    applyCommunityVisuals(settings, target);
    if (target === document) {
      const ids = { trust: 'siteTrustStrip', tutor: 'tutor-preview', hub: 'ai-lab', gallery: 'gallery', cta: 'enroll' };
      Object.keys(ids).forEach(key => {
        const section = document.getElementById(ids[key]);
        if (section) section.hidden = settings.visibility[key] === false;
      });
    }
    return settings;
  }
  function hasPreviewMedia(key) {
    const spec = launchMedia[String(key || '')];
    return !!(spec && (safeImageUrl(getPath(activeSettings, 'home.media.' + spec.image)) || safeVideoUrl(getPath(activeSettings, 'home.media.' + spec.video))));
  }
  const applyCurrent = root => apply(activeSettings, root || document);
  const api = { defaults, merge, apply, applyCurrent, hasPreviewMedia, selectCommunityVisual };
  window.EMSiteContent = api;

  if (!document.body || document.body.hasAttribute('data-admin-auth')) return;
  apply(defaults);
  if (!window.Englishmates || !window.Englishmates.api) return;
  fetch(window.Englishmates.api('lms-api'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'public-site-content' }), cache: 'no-store'
  }).then(response => response.ok ? response.json() : null)
    .then(payload => { if (payload && payload.ok) apply(payload.content); })
    .catch(() => {});
}());
