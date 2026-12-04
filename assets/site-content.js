(function () {
  'use strict';

  const defaults = {
    theme: 'aurora',
    visibility: { trust: true, tutor: true, hub: true, gallery: true, cta: true },
    home: {
      hero: {
        badge: 'COMMUNICATION + AI', titleLead: 'Speak with confidence.', titleAccent: 'Think with AI.',
        description: 'Build fluent English, public-speaking confidence and practical AI skills — with a learning experience designed for real life, interviews and careers.',
        primaryLabel: 'Book Free Demo', secondaryLabel: 'Explore Courses', proof1: 'Practical speaking', proof2: 'AI-integrated learning', proof3: 'Career-focused'
      },
      trust: { value1: '5+ Years', label1: 'Teaching experience', value2: 'Sunday', label2: 'AI workshops', value3: 'Practical', label3: 'Speaking activities', value4: 'Ratangarh', label4: 'Pooja Market' },
      tutor: {
        eyebrow: 'Learn with the right guide', title: 'Meet your Tutor.',
        description: 'Browse approved tutors, watch protected introduction videos, review teaching experience and request an open 30-minute session.',
        studentTitle: 'Student Experience', studentDescription: 'Review each approved tutor’s experience and subjects, watch a protected introduction, and request an open class slot.',
        tutorTitle: 'Tutor Experience', tutorDescription: 'Approved teachers can sign in to set their weekly teaching hours and block dates when they are unavailable.',
        bookingEyebrow: '30-minute sessions', bookingTitle: 'Find an available tutor', bookingDescription: 'Choose an approved tutor and request a convenient 30-minute slot.'
      },
      hub: {
        eyebrow: 'Englishmates Learning Hub', title: 'Your next step starts here.', description: 'Courses, speaking practice and tutor support—connected in one place. Choose what you want to do and jump straight in.',
        intro: 'Find a course, practise speaking, meet a tutor, or continue a lesson.',
        learnerCourseTitle: 'Explore courses', learnerCourseDescription: 'Compare course details, levels and fees, then open a course to enroll.', learnerCourseAction: 'Browse courses',
        learnerCommunityTitle: 'Calling Community', learnerCommunityDescription: 'Meet speaking partners and practise live voice conversations in a friendly space.', learnerCommunityAction: 'Practise speaking',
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
      cta: { eyebrow: 'Start here', title: 'Ready to speak, learn & grow?', description: 'Book a demo, tell us your goal, and we’ll help you choose the right English or AI program.', buttonLabel: 'Register / Enquire' },
      pages: {
        courses: {
          title: 'Learn spoken English at your own pace.', description: 'Browse recorded, online, and in-person English courses. Open a course to see its details, schedule, and enrollment options.',
          recordedEyebrow: 'Choose your level', recordedTitle: '30-day recorded English courses', recordedDescription: 'Choose the level that fits you. Course access validity and included benefits are shown on each course.',
          browseEyebrow: 'Explore more', browseTitle: 'Online, offline and other courses', browseDescription: 'Recorded tier courses appear above. Browse other published courses below.'
        },
        community: { eyebrow: 'Englishmates Calling Community', titleLead: 'Practise English with a', titleAccent: 'real speaking partner.', description: 'A focused, audio-only space for adult learners in India to build speaking confidence through private one-to-one calls and messages.' },
        communityProfile: { title: 'Build your English speaking profile.', description: 'This community is for adults in India. Sign in with Google or create an email/password account. Verify the email link, submit your profile, and you can start matching right away. No SMS OTP is used; admins can block or suspend access when needed.' },
        studentDashboard: { title: 'Student dashboard', description: 'Sign in to view your courses, payment reviews and learning progress.' },
        teacherDashboard: { title: 'Teacher Dashboard', description: 'Manage your weekly teaching hours, block dates when you are unavailable, and review incoming class requests. All times use India Standard Time (IST).' },
        footerTagline: 'Englishmates · Master English. Unlock Your Future.'
      },
      media: {
        founderImage: './bhagirath-dayma-profile.png', galleryImage1: './activity-public-speaking-ai.png', galleryImage2: './activity-classroom-01.jpg',
        galleryImage3: './activity-group-discussion.jpg', galleryImage4: './activity-classroom-02.jpg', galleryImage5: './activity-batch-july-2025.jpg',
        galleryImage6: './activity-classroom-03.jpg', galleryImage7: './activity-batch-community.jpg', galleryImage8: './activity-student-session.jpg'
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
  function apply(content, root) {
    const target = root || document;
    const settings = merge(defaults, content || {});
    if (target === document) document.documentElement.dataset.emTheme = settings.theme;
    target.querySelectorAll('[data-site-copy]').forEach(node => {
      const value = getPath(settings, node.dataset.siteCopy);
      if (typeof value === 'string') node.textContent = value;
    });
    target.querySelectorAll('[data-site-image]').forEach(node => {
      const src = safeImageUrl(getPath(settings, node.dataset.siteImage));
      if (src) node.src = src;
    });
    if (target === document) {
      const ids = { trust: 'siteTrustStrip', tutor: 'tutor-preview', hub: 'ai-lab', gallery: 'gallery', cta: 'enroll' };
      Object.keys(ids).forEach(key => {
        const section = document.getElementById(ids[key]);
        if (section) section.hidden = settings.visibility[key] === false;
      });
    }
    return settings;
  }
  const api = { defaults, merge, apply };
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
