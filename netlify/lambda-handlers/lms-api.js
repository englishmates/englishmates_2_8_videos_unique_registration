'use strict';

const admin = require('firebase-admin');
const crypto = require('crypto');
const cors = require('../lib/cors');
const googlePlay = require('../lib/google-play-billing');
const contentSecurity = require('../lib/content-security');

function db() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw fail(503, 'Firebase Admin configuration is missing.', 'LMS is unavailable. The administrator needs to configure FIREBASE_SERVICE_ACCOUNT_JSON in this Netlify deploy context.');
    try {
      admin.initializeApp({
        credential: admin.credential.cert(JSON.parse(raw)),
        projectId: process.env.FIREBASE_PROJECT_ID || 'englishmates-ratangarh-933f1',
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || 'englishmates-ratangarh-933f1.firebasestorage.app'
      });
    } catch (_) {
      throw fail(503, 'Firebase Admin initialization failed.', 'LMS is unavailable. The administrator needs to check the Firebase service-account JSON and project ID in Netlify.');
    }
  }
  return admin.firestore();
}

const suffix = process.env.CONTEXT === 'production' ? '' : 'Preview';
const proofRoot = suffix ? 'payment-proofs-preview' : 'payment-proofs';
const col = name => db().collection(name + suffix);
const clean = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const now = () => admin.firestore.FieldValue.serverTimestamp();
const response = (event, statusCode, body) => ({
  statusCode,
  headers: Object.assign({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, cors.headers(event)),
  body: JSON.stringify(body)
});
const fail = (status, message, publicMessage) => Object.assign(new Error(message), {
  statusCode: status,
  ...(publicMessage ? { publicMessage } : {})
});
const safeEqualHex = (actual, expected) => {
  if (!/^[a-f0-9]{64}$/i.test(actual || '') || !/^[a-f0-9]{64}$/i.test(expected || '')) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
};

async function razorpayRequest(path, method, body) {
  const key = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  const missing = [!key && 'RAZORPAY_KEY_ID', !secret && 'RAZORPAY_KEY_SECRET'].filter(Boolean);
  const isNewOrder = path === '/orders' && method === 'POST';
  if (missing.length) throw fail(503, 'Razorpay is not configured for this deploy. Netlify Functions cannot see ' + missing.join(' and ') + '. Add them to the correct Netlify deploy context and redeploy.',
    'Razorpay checkout is not configured for this deploy. Add ' + missing.join(' and ') + ' to this Netlify deploy context, then redeploy.');
  let result;
  try {
    result = await fetch('https://api.razorpay.com/v1' + path, {
      method: method || 'GET',
      headers: {
        Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  } catch (error) {
    if (isNewOrder) throw fail(502, 'Could not reach Razorpay while creating a course order.', 'Could not reach Razorpay to prepare checkout. Check the connection and try again; no payment was started.');
    throw error;
  }
  const data = await result.json().catch(() => ({}));
  if (!result.ok) {
    if (isNewOrder) throw fail(502, 'Razorpay rejected course order creation with HTTP ' + result.status + '.',
      'Razorpay rejected the checkout order (HTTP ' + result.status + '). Check that the Key ID and Secret are a matching pair for this deploy mode and that your Razorpay account and UPI payment method are enabled. No payment was started.');
    throw fail(502, data.error?.description || 'Razorpay could not complete this request.');
  }
  return data;
}

function matchesRazorpaySignature(actual, expected) {
  const a = Buffer.from(String(actual || ''), 'hex');
  const b = Buffer.from(String(expected || ''), 'hex');
  return a.length === 32 && b.length === 32 && crypto.timingSafeEqual(a, b);
}

function authToken(event) {
  const headers = event.headers || {};
  return String(headers.authorization || headers.Authorization || '').replace(/^Bearer\s+/i, '');
}

async function userFromEvent(event, required = true) {
  const token = authToken(event);
  if (!token) {
    if (!required) return null;
    throw fail(401, 'Please sign in to continue.');
  }
  let decoded;
  try { decoded = await admin.auth().verifyIdToken(token); }
  catch (error) {
    if (['auth/id-token-expired', 'auth/argument-error', 'auth/invalid-id-token', 'auth/user-disabled', 'auth/user-not-found'].includes(error.code)) {
      throw fail(401, 'Your sign-in session has expired or is invalid. Sign in again to continue.');
    }
    throw error;
  }
  if (!decoded.email || decoded.email_verified !== true) {
    throw fail(403, 'Verify your email address before continuing.');
  }
  return decoded;
}

async function requireAdmin(event) {
  const user = await userFromEvent(event);
  const allowed = String(process.env.LMS_ADMIN_EMAIL || 'bddayma12@gmail.com').toLowerCase();
  if (String(user.email || '').toLowerCase() !== allowed || user.firebase?.sign_in_provider !== 'password') throw fail(403, 'Sign in with the authorized admin email and password.');
  return user;
}

function slug(value) {
  return clean(value, 100).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72);
}

const DEFAULT_COURSE_SECTIONS = [
  { id: 'spoken-english', title: 'Spoken English', description: 'Build confident English for everyday conversations, work and interviews.', order: 1, status: 'published', accent: 'cyan' },
  { id: 'board-exam-prep', title: 'Board Exam Prep', description: 'Structured subject learning and focused preparation for school board exams.', order: 2, status: 'published', accent: 'violet' },
  { id: 'online-teaching', title: 'Online Teaching', description: 'Learn with live online classes, guided practice and instructor support.', order: 3, status: 'published', accent: 'emerald' }
];

function inferredProgramSectionId(course) {
  const text = [course.title, course.category, course.tag].map(value => clean(value, 160)).join(' ').toLowerCase();
  if (/board|cbse|icse|exam prep|class\s*(?:[6-9]|10|11|12)/.test(text)) return 'board-exam-prep';
  if (/online teaching|teacher training|teach online/.test(text)) return 'online-teaching';
  return 'spoken-english';
}

async function listCourseSections(includeArchived = false) {
  const snapshot = await col('courseSections').get();
  const sections = new Map(DEFAULT_COURSE_SECTIONS.map(section => [section.id, Object.assign({}, section)]));
  snapshot.docs.forEach(doc => {
    const raw = doc.data() || {};
    const id = slug(doc.id);
    if (!id) return;
    const base = sections.get(id) || {};
    sections.set(id, {
      id,
      title: clean(raw.title, 70) || base.title || '',
      description: clean(raw.description, 260) || base.description || '',
      order: Math.max(1, Math.min(999, Number(raw.order || base.order || 999))),
      status: raw.status === 'archived' ? 'archived' : (base.status || 'published'),
      accent: ['cyan', 'violet', 'emerald', 'amber', 'rose'].includes(raw.accent) ? raw.accent : (base.accent || 'cyan'),
      updatedAt: timestampValue(raw.updatedAt)
    });
  });
  return [...sections.values()]
    .filter(section => section.title && (includeArchived || section.status === 'published'))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

function validImageBytes(buffer, contentType) {
  if (contentType === 'image/jpeg') return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === 'image/png') return buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (contentType === 'image/webp') return buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

const SITE_CONTENT_SCHEMA = {
  theme: ['aurora', 'cyan', 'emerald'],
  visibility: { trust: 'boolean', tutor: 'boolean', hub: 'boolean', gallery: 'boolean', cta: 'boolean' },
  home: {
    hero: { badge: 80, titleLead: 90, titleAccent: 90, welcomeTitle: 110, description: 360, primaryLabel: 50, secondaryLabel: 50, proof1: 60, proof2: 60, proof3: 60 },
    trust: { value1: 40, label1: 60, value2: 40, label2: 60, value3: 40, label3: 60, value4: 40, label4: 60 },
    tutor: { eyebrow: 80, title: 100, description: 360, studentTitle: 80, studentDescription: 260, tutorTitle: 80, tutorDescription: 260, bookingEyebrow: 80, bookingTitle: 100, bookingDescription: 260 },
    hub: { eyebrow: 80, title: 100, description: 300, intro: 220, learnerCourseTitle: 80, learnerCourseDescription: 220, learnerCourseAction: 50, learnerCommunityTitle: 80, learnerCommunityDescription: 220, learnerCommunityAction: 50, learnerTutorTitle: 80, learnerTutorDescription: 220, learnerTutorAction: 50, learnerProgressTitle: 80, learnerProgressDescription: 220, learnerProgressAction: 50, tutorDashboardTitle: 80, tutorDashboardDescription: 220, tutorDashboardAction: 50, tutorApplyTitle: 80, tutorApplyDescription: 220, tutorApplyAction: 50, tutorListingTitle: 80, tutorListingDescription: 220, tutorListingAction: 50 },
    gallery: { eyebrow: 80, title: 100, description: 300, caption1: 80, caption2: 80, caption3: 80, caption4: 80, caption5: 80, caption6: 80, caption7: 80, caption8: 80 },
    cta: { eyebrow: 60, title: 120, description: 300, buttonLabel: 50 },
    pages: {
      courses: {
        title: 100, description: 320,
        recordedEyebrow: 60, recordedTitle: 100, recordedDescription: 240,
        browseEyebrow: 60, browseTitle: 100, browseDescription: 240
      },
      community: { eyebrow: 80, titleLead: 70, titleAccent: 90, description: 360 },
      communityProfile: { title: 100, description: 280 },
      studentDashboard: { title: 100, description: 280 },
      teacherDashboard: { title: 100, description: 280 },
      footerTagline: 180
    },
    media: {
      founderImage: 'image', galleryImage1: 'image', galleryImage2: 'image', galleryImage3: 'image', galleryImage4: 'image', galleryImage5: 'image', galleryImage6: 'image', galleryImage7: 'image', galleryImage8: 'image',
      heroImage: 'image', heroVideo: 'video', launchCourseImage: 'image', launchCourseVideo: 'video', launchTutorImage: 'image', launchTutorVideo: 'video',
      launchTalkImage: 'image', launchTalkVideo: 'video', launchRoomsImage: 'image', launchRoomsVideo: 'video', launchQuizImage: 'image', launchQuizVideo: 'video',
      learnerCourseImage: 'image', learnerCommunityImage: 'image', learnerTutorImage: 'image', learnerProgressImage: 'image',
      tutorDashboardImage: 'image', tutorApplyImage: 'image', tutorListingImage: 'image'
    }
  }
};

function sanitizeSiteContent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'Website settings must be an object.');
  function walk(schema, value, path) {
    const output = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, 'Invalid website settings in ' + path + '.');
    for (const [key, rule] of Object.entries(schema)) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      const item = value[key];
      if (typeof rule === 'number') {
        if (typeof item !== 'string') throw fail(400, 'Website text fields must be plain text.');
        output[key] = clean(item, rule);
      } else if (rule === 'boolean') {
        if (typeof item !== 'boolean') throw fail(400, 'Website visibility settings must be on or off.');
        output[key] = item;
      } else if (rule === 'image') {
        if (typeof item !== 'string') throw fail(400, 'Image URLs must be text.');
        const url = clean(item, 1000);
        if (url && !url.startsWith('./') && !url.startsWith('/') && !/^https:\/\//i.test(url)) throw fail(400, 'Use an HTTPS image URL or a site-relative image path.');
        output[key] = url;
      } else if (rule === 'video') {
        if (typeof item !== 'string') throw fail(400, 'Video URLs must be text.');
        const url = clean(item, 1000);
        if (url && !url.startsWith('./') && !url.startsWith('/') && !/^https:\/\//i.test(url)) throw fail(400, 'Use an HTTPS video URL or a site-relative video path.');
        output[key] = url;
      } else if (Array.isArray(rule)) {
        if (typeof item !== 'string' || !rule.includes(item)) throw fail(400, 'Choose a supported website theme.');
        output[key] = item;
      } else {
        output[key] = walk(rule, item, path + '.' + key);
      }
    }
    const unknown = Object.keys(value).find(key => !Object.prototype.hasOwnProperty.call(schema, key));
    if (unknown) throw fail(400, 'Unsupported website setting: ' + path + '.' + unknown);
    return output;
  }
  return walk(SITE_CONTENT_SCHEMA, input, 'content');
}

function storedSiteContent() {
  return col('siteContent').doc('public').get().then(snap => {
    if (!snap.exists) return {};
    try { return sanitizeSiteContent(snap.data().content || {}); }
    catch (_) { return {}; }
  });
}

function streamConfig() {
  const accountId = process.env.CLOUDFLARE_STREAM_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN;
  const customerHost = String(process.env.CLOUDFLARE_STREAM_CUSTOMER_HOST || '').trim().toLowerCase();
  if (!accountId || !apiToken || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.cloudflarestream\.com$/.test(customerHost)) {
    throw fail(503, 'Secure video hosting is not configured. Add the Cloudflare Stream settings in Netlify.');
  }
  return { accountId, apiToken, customerHost };
}

function streamAllowedOrigins() {
  const raw = process.env.CONTEXT === 'production'
    ? [process.env.URL]
    : [process.env.DEPLOY_PRIME_URL || process.env.URL];
  return Array.from(new Set(raw.map(value => {
    try { return new URL(value).hostname.toLowerCase(); } catch (_) { return ''; }
  }).filter(Boolean)));
}

async function streamApi(path, options = {}) {
  const config = streamConfig();
  const headers = { Authorization: 'Bearer ' + config.apiToken };
  let body;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const result = await fetch('https://api.cloudflare.com/client/v4/accounts/' +
    encodeURIComponent(config.accountId) + '/stream' + path, {
      method: options.method || 'GET', headers, body
    });
  let payload = {};
  try { payload = await result.json(); } catch (_) {}
  if (!result.ok || payload.success !== true) {
    console.error('Cloudflare Stream API error:', result.status, Array.isArray(payload.errors) ? payload.errors.map(x => x.code).join(',') : '');
    throw fail(502, 'Secure video provider could not complete the request.');
  }
  return payload.result || {};
}

function timestampValue(value) {
  return value && typeof value.toDate === 'function' ? value.toDate().toISOString() : value || null;
}

function serialize(doc) {
  const value = doc.data();
  return Object.assign({ id: doc.id }, value, {
    createdAt: timestampValue(value.createdAt),
    updatedAt: timestampValue(value.updatedAt),
    reviewedAt: timestampValue(value.reviewedAt),
    paidAt: timestampValue(value.paidAt),
    accessStartedAt: timestampValue(value.accessStartedAt),
    accessEndsAt: timestampValue(value.accessEndsAt),
    courseBenefitsActivatedAt: timestampValue(value.courseBenefitsActivatedAt),
    courseBenefitsExpiresAt: timestampValue(value.courseBenefitsExpiresAt)
  });
}

function parseMoneyPaise(course) {
  for (const key of ['pricePaise', 'salePricePaise', 'discountedPricePaise']) {
    if (course[key] === null || course[key] === undefined || course[key] === '') continue;
    const n = Number(course[key]);
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  for (const key of ['price', 'salePrice', 'discountedPrice']) {
    if (course[key] === null || course[key] === undefined || course[key] === '') continue;
    const n = Number(course[key]);
    if (Number.isFinite(n) && n >= 0) return Math.round(n * 100);
  }
  const digits = String(course.fee || '').replace(/[^\d]/g, '');
  return digits ? Number(digits) * 100 : null;
}

function publicCourse(id, c, source) {
  const category = clean(c.category || c.tag || 'Spoken English', 80);
  const title = String(c.title || c.name || '');
  const titleTier = ['basic', 'intermediate', 'advanced'].find(tier =>
    new RegExp('\\b' + tier + '\\s+english\\b', 'i').test(title)
    || new RegExp('\\benglish\\b.{0,24}\\b' + tier + '\\b', 'i').test(title)) || '';
  const legacyBasicRecorded = id === 'class-1-basic-english-module-1'
    || (/^basic\s+english\b/i.test(title) && /\b30\s*days?\b/i.test(String(c.duration || '')) && Number(c.lectureCount || 0) > 0);
  const storedMode = clean(c.courseMode, 20).toLowerCase();
  const inferredRecorded = /recorded/i.test(category) || legacyBasicRecorded || /\brecorded\b/i.test(title)
    || (Boolean(titleTier) && /\bmodule\s*[123]\b/i.test(title));
  const inferredMode = inferredRecorded ? 'recorded'
    : /offline|in[- ]person|classroom|on[- ]site/i.test(category + ' ' + title) ? 'offline'
      : /online|live|virtual|google meet|zoom/i.test(category + ' ' + title) || c.requiresMeetLink === true || Boolean(c.liveSchedule) ? 'online' : '';
  const courseMode = ['recorded', 'online', 'offline'].includes(storedMode) ? storedMode : inferredMode;
  const storedTier = clean(c.courseTier, 20).toLowerCase();
  // The course title is the source of truth for legacy records whose saved level/tier was wrong.
  const courseTier = courseMode === 'recorded'
    ? (titleTier || (['basic', 'intermediate', 'advanced'].includes(storedTier) ? storedTier : legacyBasicRecorded ? 'basic' : ''))
    : '';
  const canonicalLevel = courseMode === 'recorded' ? courseTier : titleTier;
  const level = canonicalLevel ? canonicalLevel.charAt(0).toUpperCase() + canonicalLevel.slice(1) : clean(c.level || 'All levels', 40);
  return {
    id,
    source: source || 'lms',
    title: clean(c.title || c.name, 140),
    name: clean(c.name || c.title, 140),
    description: clean(c.description || c.shortDescription, 1600),
    shortDescription: clean(c.shortDescription || c.description, 260),
    category,
    programSectionId: clean(c.programSectionId || inferredProgramSectionId({ title, category }), 80),
    courseMode,
    courseTier,
    level,
    language: clean(c.language || 'English', 60),
    duration: clean(c.duration, 80),
    curriculumDays: Math.max(0, Math.min(30, Number(c.curriculumDays || (courseMode === 'recorded' ? 30 : 0)))),
    classCount: courseClassCount(c),
    accessValidityDays: Math.max(0, Math.min(3650, Number(c.accessValidityDays || 0))),
    thumbnailFocalX: Math.max(0, Math.min(100, Number(c.thumbnailFocalX ?? 50))),
    thumbnailFocalY: Math.max(0, Math.min(100, Number(c.thumbnailFocalY ?? 50))),
    thumbnailFit: c.thumbnailFit === 'cover' ? 'cover' : 'contain',
    googlePlayProductId: clean(c.googlePlayProductId, 100),
    benefits: {
      audioBonusMinutes: Math.max(0, Math.min(600, Number(c.benefits?.audioBonusMinutes || 0))),
      roomHostLimit: Math.max(0, Math.min(30, Number(c.benefits?.roomHostLimit || 0))),
      groupQaCount: Math.max(0, Math.min(10, Number(c.benefits?.groupQaCount || 0)))
    },
    groupQaSessions: Array.isArray(c.groupQaSessions) ? c.groupQaSessions.slice(0, 10).map(s => ({
      sessionId: clean(s.sessionId || slug(clean(s.date, 40) + '-' + clean(s.teacher, 100)), 120),
      date: clean(s.date, 40), teacher: clean(s.teacher, 100), capacity: Math.max(0, Number(s.capacity || 0)),
      bookedCount: Math.max(0, Number(s.bookedCount || 0)), bookingUrl: clean(s.bookingUrl, 700)
    })).filter(s => s.sessionId && Number.isFinite(Date.parse(s.date)) && Date.parse(s.date) > Date.now() && s.teacher && s.capacity > 0 && (/^https:\/\//i.test(s.bookingUrl) || /^\/(?!\/)/.test(s.bookingUrl))) : [],
    materialAvailability: Object.fromEntries(['workbook', 'pdf', 'vocabulary'].map(kind => [kind, materialEntries(c.materials?.[kind]).length])),
    startDate: clean(c.startDate, 24),
    endDate: clean(c.endDate, 24),
    enrollmentDeadline: clean(c.enrollmentDeadline, 24),
    instructorName: clean(c.instructorName || c.instructor || 'Englishmates', 100),
    instructorPhoto: clean(c.instructorPhoto, 500),
    hasInstructorVideo: /^[a-f0-9]{24,64}$/i.test(clean(c.instructorVideoUid, 80)),
    instructorVideoWidth: Math.max(0, Math.min(7680, Number(c.instructorVideoWidth || 0))),
    instructorVideoHeight: Math.max(0, Math.min(7680, Number(c.instructorVideoHeight || 0))),
    thumbnailUrl: clean(c.thumbnailUrl || c.bannerUrl, 700),
    pricePaise: parseMoneyPaise(c),
    originalPricePaise: Number.isFinite(Number(c.originalPricePaise)) ? Number(c.originalPricePaise) : null,
    fee: clean(c.fee, 80),
    features: Array.isArray(c.features) ? c.features.map(x => clean(x, 160)).slice(0, 20) : [],
    outcomes: Array.isArray(c.outcomes) ? c.outcomes.map(x => clean(x, 200)).slice(0, 20) : [],
    syllabus: Array.isArray(c.syllabus) ? c.syllabus.map(x => clean(x, 240)).slice(0, 30) : [],
    requirements: clean(c.requirements, 800),
    faqs: Array.isArray(c.faqs) ? c.faqs.slice(0, 12).map(x => ({
      question: clean(x.question, 180), answer: clean(x.answer, 600)
    })) : [],
    demoVideoId: clean(c.demoVideoId, 20),
    lectureCount: Number(c.lectureCount || 0),
    previewCount: Number(c.previewCount || 0),
    totalMinutes: Number(c.totalMinutes || 0),
    popularity: Number(c.popularity || c.enrollmentCount || 0),
    ratingAverage: Number(c.ratingAverage || 0),
    reviewCount: Number(c.reviewCount || 0),
    status: clean(c.status || (c.active === false || c.archived ? 'draft' : 'published'), 20),
    order: Number(c.order || 999),
    createdAt: timestampValue(c.createdAt)
  };
}

async function findCourse(courseId) {
  const lmsSnap = await col('lmsCourses').doc(courseId).get();
  if (lmsSnap.exists && lmsSnap.data().status !== 'draft') return { id: lmsSnap.id, data: lmsSnap.data(), source: 'lms' };
  const legacySnap = await db().collection('courses').doc(courseId).get();
  if (legacySnap.exists) return { id: legacySnap.id, data: legacySnap.data(), source: 'legacy' };
  if (lmsSnap.exists) return { id: lmsSnap.id, data: lmsSnap.data(), source: 'lms' };
  return null;
}

async function listPublicCourses() {
  const lms = await col('lmsCourses').get();
  const published = lms.docs
    .map(d => publicCourse(d.id, d.data(), 'lms'))
    .filter(c => c.status === 'published');
  const overrides = new Set(lms.docs.filter(d => d.data().status !== 'draft').map(d => d.id));
  const legacy = await db().collection('courses').get();
  const legacyCourses = legacy.docs
    .filter(d => !overrides.has(d.id))
    .map(d => publicCourse(d.id, d.data(), 'legacy'))
    .filter(c => c.status === 'published');
  return published.concat(legacyCourses)
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

function priceFromCourse(course) {
  const amount = parseMoneyPaise(course);
  if (amount === null) throw fail(400, 'The course fee is not configured. Please contact Englishmates.');
  return amount;
}

function profileId(uid) {
  return 'EM-' + uid.toUpperCase();
}

async function ensureProfile(uid, decoded, details = {}) {
  const ref = col('userProfiles').doc(uid);
  const profile = {
    uid,
    studentId: profileId(uid),
    name: clean(details.name || decoded.name || decoded.email.split('@')[0], 100),
    email: String(decoded.email || '').toLowerCase(),
    phone: clean(details.phone, 10).replace(/\D/g, '').slice(-10),
    qualification: clean(details.qualification, 120),
    city: clean(details.city, 100),
    state: clean(details.state, 100),
    role: 'student',
    updatedAt: now()
  };
  await db().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const current = snap.data();
      tx.set(ref, Object.assign({}, profile, {
        role: current.role || 'student',
        studentId: current.studentId || profile.studentId,
        createdAt: current.createdAt || now()
      }), { merge: true });
    } else {
      tx.set(ref, Object.assign({}, profile, { createdAt: now() }));
    }
  });
  const saved = await ref.get();
  return serialize(saved);
}

async function getContent(courseId, includeUnpublished = false) {
  const modulesSnap = await col('lmsCourseContent').doc(courseId).collection('modules').orderBy('order').get();
  const modules = [];
  for (const moduleDoc of modulesSnap.docs) {
    const lessonSnap = await moduleDoc.ref.collection('lessons').orderBy('order').get();
    modules.push(Object.assign({ id: moduleDoc.id }, moduleDoc.data(), {
      lessons: lessonSnap.docs.filter(d => includeUnpublished || d.data().published !== false).map(d => {
        const lesson = d.data();
        return {
          id: d.id,
          title: clean(lesson.title, 180),
          description: clean(lesson.description, 1200),
          notes: clean(lesson.notes, 3000),
          resourceUrl: clean(lesson.resourceUrl, 700),
          assignment: clean(lesson.assignment, 1600),
          hasVideo: Boolean(lesson.videoUid || lesson.youtubeId),
          hasAudio: Boolean(lesson.audioPath),
          mediaStatus: lesson.videoUid || lesson.youtubeId || lesson.audioPath ? 'ready' : 'awaiting_upload',
          audioUploadedAt: lesson.audioPath ? timestampValue(lesson.audioUploadedAt || lesson.createdAt) : null,
          videoUploadedAt: lesson.videoUid || lesson.youtubeId ? timestampValue(lesson.videoUploadedAt || lesson.createdAt) : null,
          hasPdfMaterials: Array.isArray(lesson.pdfMaterials) && lesson.pdfMaterials.length > 0,
          pdfFiles: materialEntries(lesson.pdfMaterials).slice(0, 25).map(file => ({
            id: crypto.createHash('sha256').update(clean(file.path, 500)).digest('hex').slice(0, 24),
            name: clean(file.name, 140) || 'Lesson workbook.pdf',
            size: Math.max(0, Number(file.size) || 0),
            uploadedAt: materialUploadDate(file)
          })),
          durationMinutes: Number(lesson.durationMinutes || 0),
          dayNumber: Math.max(0, Math.min(30, Number(lesson.dayNumber || 0))),
          order: Number(lesson.order || 0),
          preview: lesson.preview === true
        };
      })
    }));
  }
  return modules;
}

function courseClassCount(course, modules = []) {
  const lessons = modules.flatMap(module => Array.isArray(module.lessons) ? module.lessons : []);
  const configured = Math.round(Number(course?.classCount || course?.curriculumDays || 0));
  const existing = Math.max(
    Number(course?.lectureCount || 0),
    lessons.length,
    lessons.reduce((max, lesson) => Math.max(max, Number(lesson.dayNumber || 0)), 0)
  );
  return Math.max(1, Math.min(30, Math.max(configured, existing) || 30));
}

function expandCourseClassOutline(course, modules = []) {
  const count = courseClassCount(course, modules);
  const assigned = new Set();
  const unnumbered = [];
  const expanded = modules.map((module, moduleIndex) => ({
    ...module,
    lessons: [],
    __moduleIndex: moduleIndex,
    __outlineOrder: Number(module.order || moduleIndex + 1)
  }));
  modules.forEach((module, moduleIndex) => {
    (module.lessons || []).forEach(lesson => {
      const day = Math.round(Number(lesson.dayNumber || 0));
      if (day >= 1 && day <= count && !assigned.has(day)) {
        assigned.add(day);
        expanded[moduleIndex].lessons.push({ ...lesson, dayNumber: day });
      } else {
        unnumbered.push({ moduleIndex, lesson });
      }
    });
  });
  for (const item of unnumbered) {
    let day = 1;
    while (day <= count && assigned.has(day)) day += 1;
    if (day <= count) {
      assigned.add(day);
      expanded[item.moduleIndex].lessons.push({ ...item.lesson, dayNumber: day });
    }
  }
  for (let day = 1; day <= count; day += 1) {
    if (assigned.has(day)) continue;
    expanded.push({
      id: 'day-' + day,
      title: 'Day ' + day,
      order: day,
      __moduleIndex: expanded.length,
      __outlineOrder: day,
      plannedSlot: true,
      lessons: [{
        id: 'lesson-slot-' + String(day).padStart(2, '0'),
        title: 'Class ' + day,
        description: '',
        notes: '',
        resourceUrl: '',
        assignment: '',
        hasVideo: false,
        hasAudio: false,
        mediaStatus: 'awaiting_upload',
        audioUploadedAt: null,
        videoUploadedAt: null,
        hasPdfMaterials: false,
        pdfFiles: [],
        durationMinutes: 0,
        dayNumber: day,
        order: day,
        preview: false,
        plannedSlot: true
      }]
    });
  }
  return expanded
    .filter(module => module.lessons.length)
    .map(module => {
      module.lessons.sort((a, b) => Number(a.dayNumber || a.order || 0) - Number(b.dayNumber || b.order || 0));
      const firstDay = module.lessons.reduce((min, lesson) => Math.min(min, Number(lesson.dayNumber || lesson.order || 999)), 999);
      return { id: module.id, title: module.title, order: firstDay < 999 ? firstDay : module.__outlineOrder, plannedSlot: module.plannedSlot === true, lessons: module.lessons };
    })
    .sort((a, b) => Number(a.order || 999) - Number(b.order || 999));
}

async function findCourseLessonForDay(courseId, dayNumber, course = {}) {
  const modules = expandCourseClassOutline(course, await getContent(courseId, true));
  for (const module of modules) {
    const lesson = module.lessons.find(item => Number(item.dayNumber || 0) === Number(dayNumber));
    if (lesson) return { moduleId: module.id, lessonId: lesson.id, lesson };
  }
  return null;
}

async function recountCourse(courseId) {
  const modules = await col('lmsCourseContent').doc(courseId).collection('modules').get();
  let lectureCount = 0, previewCount = 0, totalMinutes = 0;
  for (const m of modules.docs) {
    const lessons = await m.ref.collection('lessons').get();
    lessons.docs.filter(d => d.data().published !== false).forEach(d => {
      lectureCount++;
      if (d.data().preview === true) previewCount++;
      totalMinutes += Number(d.data().durationMinutes || 0);
    });
  }
  await col('lmsCourses').doc(courseId).set({ lectureCount, previewCount, totalMinutes, updatedAt: now() }, { merge: true });
  return { lectureCount, previewCount, totalMinutes };
}

const materialsRoot = suffix ? 'course-materials-preview' : 'course-materials';
const MATERIAL_KINDS = ['workbook', 'pdf', 'vocabulary'];
const MATERIAL_MAX_BYTES = 25 * 1024 * 1024;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

function youtubeIdFrom(value) {
  const text = clean(value, 300);
  if (YT_ID.test(text)) return text;
  const m = text.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

function materialEntries(value) {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items.filter(item => item && item.path);
}

function materialMeta(value) {
  return materialEntries(value).map(file => ({
    path: clean(file.path, 300), name: clean(file.name, 140), size: Number(file.size || 0),
    uploadedAt: materialUploadDate(file)
  }));
}

function materialUploadDate(file) {
  const explicit = timestampValue(file && (file.uploadedAt || file.createdAt));
  if (explicit && Number.isFinite(Date.parse(explicit))) return new Date(explicit).toISOString();
  const path = String(file && file.path || '');
  const match = path.match(/\/(?:workbook|pdf|vocabulary)\/(\d{13})-/i);
  if (match) {
    const millis = Number(match[1]);
    if (millis >= Date.UTC(2000, 0, 1) && millis <= Date.now() + 24 * 60 * 60 * 1000) return new Date(millis).toISOString();
  }
  return null;
}

async function hasActiveEnrollment(uid, courseId) {
  const id = crypto.createHash('sha256').update(uid + ':' + courseId).digest('hex').slice(0, 40);
  const snap = await col('enrollments').doc(id).get();
  if (!snap.exists || snap.data().status !== 'active') return null;
  const end = snap.data().accessEndsAt;
  const endMs = end && typeof end.toMillis === 'function' ? end.toMillis() : Number(end || 0);
  return endMs && endMs <= Date.now() ? null : { id, data: snap.data() };
}

const CONTENT_SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_CONTENT_SESSION_LIMIT = 3;

function isAdminUser(user) {
  return Boolean(user && String(user.email || '').toLowerCase() === String(process.env.LMS_ADMIN_EMAIL || 'bddayma12@gmail.com').toLowerCase() && user.firebase?.sign_in_provider === 'password');
}

const contentSessionId = contentSecurity.contentSessionId;

async function sessionLimit() {
  const snap = await col('contentSecuritySettings').doc('public').get();
  const configured = Number(snap.exists ? snap.data().sessionLimit : DEFAULT_CONTENT_SESSION_LIMIT);
  return Math.max(1, Math.min(5, Number.isFinite(configured) ? Math.floor(configured) : DEFAULT_CONTENT_SESSION_LIMIT));
}

async function contentSessionRecord(user, event, courseId, allowSessionLimitOverflow = false) {
  const id = contentSessionId(user);
  const ref = col('lmsContentSessions').doc(id);
  const registryRef = col('lmsContentSessionRegistry').doc(user.uid);
  const sessionsRef = col('lmsContentSessions');
  const limit = await sessionLimit();
  const currentTime = Date.now();
  const cutoff = currentTime - CONTENT_SESSION_IDLE_MS;
  const profileSnap = await col('userProfiles').doc(user.uid).get();
  const profile = profileSnap.exists ? profileSnap.data() : {};
  const phone = String(profile.phone || '').replace(/\D/g, '').slice(-10);
  let blocked = '';
  await db().runTransaction(async tx => {
    const [currentSnap, sessionsSnap, registrySnap] = await Promise.all([
      tx.get(ref), tx.get(sessionsRef.where('uid', '==', user.uid)), tx.get(registryRef)
    ]);
    if (currentSnap.exists && currentSnap.data().revokedAt) {
      blocked = 'revoked';
      return;
    }
    const active = sessionsSnap.docs.filter(doc => !doc.data().revokedAt && Number(doc.data().lastSeenAtMs || 0) > cutoff);
    if (!currentSnap.exists && active.length >= limit && !allowSessionLimitOverflow) {
      blocked = 'limit';
      return;
    }
    tx.set(ref, {
      uid: user.uid,
      email: String(user.email || '').toLowerCase(),
      studentId: clean(profile.studentId, 80) || profileId(user.uid),
      studentName: clean(profile.name || user.name || String(user.email || '').split('@')[0], 100),
      maskedPhone: phone ? '•••• ' + phone.slice(-4) : '',
      browser: contentSecurity.browserLabel(event),
      authTimeMs: Number(user.auth_time) * 1000,
      createdAt: currentSnap.exists ? (currentSnap.data().createdAt || now()) : now(),
      lastSeenAt: now(), lastSeenAtMs: currentTime,
      lastCourseId: clean(courseId, 120), revokedAt: null,
      updatedAt: now()
    }, { merge: true });
    // Reading and updating one per-student registry document serializes parallel sign-ins.
    tx.set(registryRef, {
      uid: user.uid,
      activeSessionIds: [...new Set(active.map(doc => doc.id).concat(id))].slice(0, 6),
      updatedAt: now()
    }, { merge: true });
  });
  if (blocked === 'revoked') throw fail(403, 'This learning session was revoked. Sign out and sign in again to continue.');
  if (blocked === 'limit') {
    await logContentSecurityEvent(user, 'session-limit-blocked', courseId, id, { outcome: 'blocked', resourceType: 'session' });
    throw fail(409, 'Learning access is active on another sign-in session. Use “Reset my other learning sessions” or ask the admin to reset your devices.');
  }
  return {
    id,
    studentId: clean(profile.studentId, 80) || profileId(user.uid),
    name: clean(profile.name || user.name || String(user.email || '').split('@')[0], 100),
    maskedPhone: phone ? '•••• ' + phone.slice(-4) : '',
    sessionTag: id.slice(0, 8).toUpperCase(),
    limit
  };
}

function watermarkPayload(session) {
  return {
    name: session.name,
    studentId: session.studentId,
    maskedPhone: session.maskedPhone,
    sessionTag: session.sessionTag
  };
}

async function logContentSecurityEvent(user, eventType, courseId, sessionId, details = {}) {
  try {
    await col('contentSecurityEvents').add({
      uid: user.uid, email: String(user.email || '').toLowerCase(),
      eventType: clean(eventType, 60), courseId: clean(courseId, 120),
      sessionId: clean(sessionId, 40), outcome: clean(details.outcome || 'allowed', 24),
      resourceType: clean(details.resourceType || '', 40), resourceId: clean(details.resourceId || '', 120),
      createdAt: now(), createdAtMs: Date.now()
    });
  } catch (error) {
    console.warn('Could not record LMS content-security event:', error && error.message);
  }
}

async function enforceContentRateLimit(user, action, maximum, windowMs = 10 * 60 * 1000) {
  const id = crypto.createHash('sha256').update(user.uid + ':' + action).digest('hex').slice(0, 40);
  const ref = col('lmsContentRateLimits').doc(id);
  const currentTime = Date.now();
  let blocked = false;
  await db().runTransaction(async tx => {
    const snap = await tx.get(ref);
    const previous = snap.exists ? snap.data() : {};
    const start = Number(previous.windowStartedAtMs || 0);
    const sameWindow = start > 0 && currentTime - start < windowMs;
    const count = sameWindow ? Number(previous.count || 0) : 0;
    if (count >= maximum) { blocked = true; return; }
    tx.set(ref, {
      uid: user.uid, action, windowStartedAtMs: sameWindow ? start : currentTime,
      count: count + 1, updatedAt: now()
    }, { merge: true });
  });
  if (blocked) {
    await logContentSecurityEvent(user, 'content-rate-limit-blocked', '', '', { outcome: 'blocked', resourceType: action });
    throw fail(429, 'You have opened protected content too many times in a short period. Wait a few minutes and try again.');
  }
}

const validMaterialMetadata = contentSecurity.validMaterialMetadata;

function recordedBenefitRefs(uid, enrollmentId) {
  const callSuffix = suffix;
  return {
    balance: db().collection('callingCourseBenefits' + callSuffix).doc(uid),
    grant: db().collection('callingCourseBenefitGrants' + callSuffix).doc(enrollmentId)
  };
}

function grantCourseBenefits(tx, uid, enrollmentId, courseBenefits, balanceSnap, grantSnap) {
  if (!courseBenefits || grantSnap.exists) return {};
  const audioMinutes = Math.max(0, Math.min(600, Number(courseBenefits.audioBonusMinutes || 0)));
  const roomHostLimit = Math.max(0, Math.min(30, Number(courseBenefits.roomHostLimit || 0)));
  const groupQaCount = Math.max(0, Math.min(10, Number(courseBenefits.groupQaCount || 0)));
  if (!audioMinutes && !roomHostLimit && !groupQaCount) return {};
  const current = balanceSnap.exists ? balanceSnap.data() : {};
  const currentEnd = current.cycleEndsAt && typeof current.cycleEndsAt.toMillis === 'function' ? current.cycleEndsAt.toMillis() : Number(current.cycleEndsAt || 0);
  const time = Date.now();
  const activeCycle = currentEnd > time;
  const cycleId = activeCycle ? String(current.cycleId || '') : crypto.randomBytes(12).toString('hex');
  const targetMinutes = activeCycle ? Math.max(Number(current.entitlementMinutes || 0), audioMinutes) : audioMinutes;
  const deltaMinutes = activeCycle ? Math.max(0, targetMinutes - Number(current.entitlementMinutes || 0)) : audioMinutes;
  const startsAt = activeCycle ? current.cycleStartsAt : admin.firestore.Timestamp.fromMillis(time);
  const endsAt = activeCycle ? current.cycleEndsAt : admin.firestore.Timestamp.fromMillis(time + 30 * 24 * 60 * 60 * 1000);
  const balanceRef = recordedBenefitRefs(uid, enrollmentId).balance;
  const grantRef = recordedBenefitRefs(uid, enrollmentId).grant;
  const next = {
    uid, cycleId, cycleStartsAt: startsAt, cycleEndsAt: endsAt,
    entitlementMinutes: targetMinutes,
    remainingSeconds: (activeCycle ? Number(current.remainingSeconds || 0) : 0) + deltaMinutes * 60,
    consumedSeconds: activeCycle ? Number(current.consumedSeconds || 0) : 0,
    roomHostLimit: activeCycle ? Math.max(Number(current.roomHostLimit || 0), roomHostLimit) : roomHostLimit,
    roomsHosted: activeCycle ? Number(current.roomsHosted || 0) : 0,
    groupQaCount: activeCycle ? Math.max(Number(current.groupQaCount || 0), groupQaCount) : groupQaCount,
    groupQaUsedCount: activeCycle ? Number(current.groupQaUsedCount || 0) : 0,
    updatedAt: now()
  };
  tx.set(balanceRef, next, { merge: true });
  tx.create(grantRef, { uid, enrollmentId, cycleId, audioMinutes: deltaMinutes, roomHostLimit, groupQaCount, createdAt: now() });
  return {
    courseBenefitsCycleId: cycleId,
    courseBenefitsActivatedAt: startsAt,
    courseBenefitsExpiresAt: endsAt,
    courseBenefitsGrantedMinutes: deltaMinutes
  };
}

async function adminDashboard() {
  const [courses, enrollments, payments] = await Promise.all([
    col('lmsCourses').get(),
    col('enrollments').orderBy('updatedAt', 'desc').limit(300).get(),
    col('payments').orderBy('updatedAt', 'desc').limit(300).get()
  ]);
  const courseMap = new Map(courses.docs.map(d => [d.id, d.data()]));
  const enrollmentRows = enrollments.docs.map(d => {
    const item = serialize(d);
    const course = courseMap.get(item.courseId) || {};
    item.totalLessons = Number(course.lectureCount || item.totalLessons || 0);
    item.completedLessons = Number(item.completedLessons || 0);
    item.progressPercent = item.totalLessons ? Math.min(100, Math.round(item.completedLessons * 100 / item.totalLessons)) : 0;
    return item;
  });
  const sortRecent = a => a.sort((x, y) => String(y.updatedAt || y.createdAt || '').localeCompare(String(x.updatedAt || x.createdAt || '')));
  return {
    courses: courses.docs.map(d => {
      const item = serialize(d);
      const normalized = publicCourse(d.id, d.data(), 'lms');
      item.courseMode = normalized.courseMode;
      item.courseTier = normalized.courseTier;
      item.level = normalized.level;
      const m = item.materials || {};
      item.materials = { workbook: materialMeta(m.workbook), pdf: materialMeta(m.pdf), vocabulary: materialMeta(m.vocabulary) };
      return item;
    }),
    enrollments: sortRecent(enrollmentRows),
    payments: sortRecent(payments.docs.map(serialize))
  };
}

async function activateRazorpayEnrollment(user, paymentRef, paymentId, remotePayment) {
  const paymentSnap = await paymentRef.get();
  if (!paymentSnap.exists || paymentSnap.data().uid !== user.uid || paymentSnap.data().method !== 'razorpay') throw fail(404, 'Razorpay course order not found.');
  const payment = paymentSnap.data();
  if (remotePayment.order_id !== paymentRef.id || Number(remotePayment.amount) !== Number(payment.amountPaise) || remotePayment.currency !== 'INR' || remotePayment.status !== 'captured') {
    throw fail(409, 'Razorpay has not confirmed a captured payment for this course yet.');
  }
  const enrollmentRef = col('enrollments').doc(payment.enrollmentId);
  let alreadyPaid = false;
  await db().runTransaction(async tx => {
    const [freshPayment, enrollmentSnap] = await Promise.all([tx.get(paymentRef), tx.get(enrollmentRef)]);
    if (!freshPayment.exists || freshPayment.data().uid !== user.uid || !enrollmentSnap.exists || enrollmentSnap.data().uid !== user.uid) throw fail(404, 'The course enrollment could not be found.');
    const currentPayment = freshPayment.data();
    const enrollment = enrollmentSnap.data();
    if (currentPayment.status === 'paid' && enrollment.status === 'active' && enrollment.paymentStatus === 'paid') {
      alreadyPaid = true;
      return;
    }
    if (!['created', 'authorized', 'abandoned', 'expired'].includes(currentPayment.status)) throw fail(409, 'This payment order is no longer available. Refresh your course dashboard.');
    if (enrollment.status === 'active' || ['paid', 'not_required'].includes(enrollment.paymentStatus)) throw fail(409, 'Course access has already been activated through another payment method. Contact Englishmates before paying again.');

    const benefitSnapshot = enrollment.courseBenefitSnapshot;
    const benefitRefs = benefitSnapshot ? recordedBenefitRefs(enrollment.uid, payment.enrollmentId) : null;
    let benefitPatch = {};
    if (benefitRefs) {
      const [balanceSnap, grantSnap] = await Promise.all([tx.get(benefitRefs.balance), tx.get(benefitRefs.grant)]);
      benefitPatch = grantCourseBenefits(tx, enrollment.uid, payment.enrollmentId, benefitSnapshot, balanceSnap, grantSnap);
    }
    const capturedAt = admin.firestore.Timestamp.now();
    const accessEndsAt = Number(enrollment.accessValidityDays || 0) > 0
      ? admin.firestore.Timestamp.fromMillis(Date.now() + Number(enrollment.accessValidityDays) * 24 * 60 * 60 * 1000)
      : null;
    const updatedAt = now();
    tx.update(paymentRef, { status: 'paid', paymentId, paidAt: capturedAt, verifiedAt: updatedAt, updatedAt });
    tx.update(enrollmentRef, {
      status: 'active', paymentStatus: 'paid', paymentMethod: 'razorpay', paymentId,
      accessStartedAt: capturedAt, accessEndsAt, paidAt: capturedAt,
      reviewedBy: 'Razorpay verification', reviewedAt: updatedAt, updatedAt,
      ...benefitPatch
    });
    const notificationRef = col('userNotifications').doc();
    tx.create(notificationRef, {
      uid: enrollment.uid, type: 'payment', title: 'Razorpay payment confirmed',
      message: 'Your payment for ' + clean(enrollment.courseName, 140) + ' was verified. Course access is now active.',
      read: false, createdAt: updatedAt
    });
    const auditRef = col('adminLogs').doc();
    tx.create(auditRef, {
      actorUid: user.uid, actorEmail: user.email, action: 'verify-razorpay-course-payment',
      enrollmentId: payment.enrollmentId, paymentId: paymentRef.id, razorpayPaymentId: paymentId,
      amountPaise: Number(payment.amountPaise), createdAt: updatedAt
    });
  });
  return { alreadyPaid, enrollmentId: payment.enrollmentId };
}

async function handle(event) {
  if (event.httpMethod === 'OPTIONS') return cors.options(event);
  if (event.httpMethod !== 'POST') return response(event, 405, { ok: false, error: 'POST required.' });

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch (_) { return response(event, 400, { ok: false, error: 'Invalid request body.' }); }
  const action = clean(body.action, 60);

  try {
    db();
    if (action === 'referral-center') {
      const user = await userFromEvent(event);
      const ownerRef = col('referralOwners').doc(user.uid);
      let code = '';
      for (let attempt = 0; attempt < 3 && !code; attempt++) {
        const candidate = crypto.randomBytes(6).toString('hex').toUpperCase();
        const codeRef = col('referralCodes').doc(candidate);
        code = await db().runTransaction(async tx => {
          const existingOwner = await tx.get(ownerRef);
          const collision = await tx.get(codeRef);
          const savedCode = existingOwner.exists ? clean(existingOwner.data().code, 12).toUpperCase() : '';
          const savedCodeRef = /^[A-F0-9]{12}$/.test(savedCode) && savedCode !== candidate
            ? col('referralCodes').doc(savedCode)
            : null;
          const savedCodeSnap = savedCodeRef ? await tx.get(savedCodeRef) : collision;
          if (savedCode && /^[A-F0-9]{12}$/.test(savedCode)) {
            if (savedCodeSnap.exists && clean(savedCodeSnap.data().ownerUid, 128) === user.uid) return savedCode;
            if (!savedCodeSnap.exists) {
              tx.create(savedCodeRef || codeRef, {
                ownerUid: user.uid, ownerEmail: String(user.email || '').toLowerCase(), createdAt: now()
              });
              return savedCode;
            }
          }
          if (collision.exists) {
            if (clean(collision.data().ownerUid, 128) !== user.uid) return '';
            tx.set(ownerRef, { code: candidate, updatedAt: now() }, { merge: true });
            return candidate;
          }
          tx.create(codeRef, { ownerUid: user.uid, ownerEmail: String(user.email || '').toLowerCase(), createdAt: now() });
          tx.set(ownerRef, { code: candidate, createdAt: now(), updatedAt: now() }, { merge: true });
          return candidate;
        });
      }
      if (!code) throw fail(503, 'Could not create your invite link. Please try again.');
      const [settingsResult, enrollmentResult] = await Promise.allSettled([
        col('referralPrograms').doc('public').get(),
        col('enrollments').where('referredByUid', '==', user.uid).limit(500).get()
      ]);
      const settingsSnap = settingsResult.status === 'fulfilled' ? settingsResult.value : null;
      const enrollmentSnap = enrollmentResult.status === 'fulfilled' ? enrollmentResult.value : null;
      if (!settingsSnap || !enrollmentSnap) {
        console.warn('Referral progress could not be loaded for student', user.uid, {
          settings: settingsResult.status,
          enrollments: enrollmentResult.status
        });
      }
      const saved = settingsSnap && settingsSnap.exists ? settingsSnap.data() : {};
      const program = {
        enabled: saved.enabled !== false,
        milestone: Math.max(1, Math.min(50, Number(saved.milestone || 3))),
        rewardTitle: clean(saved.rewardTitle || 'Englishmates Ambassador badge', 80),
        rewardDescription: clean(saved.rewardDescription || 'Refer friends who complete their first paid course enrollment to unlock this milestone.', 240)
      };
      const referrals = new Map();
      (enrollmentSnap?.docs || []).forEach(doc => {
        const item = doc.data();
        if (!item.uid || item.uid === user.uid) return;
        const current = referrals.get(item.uid) || { qualified: false };
        if (item.status === 'active' && item.paymentStatus === 'paid') current.qualified = true;
        referrals.set(item.uid, current);
      });
      const qualified = Array.from(referrals.values()).filter(item => item.qualified).length;
      return response(event, 200, { ok: true, code, program, statsUnavailable: !settingsSnap || !enrollmentSnap, stats: {
        invited: referrals.size, qualified, pending: Math.max(0, referrals.size - qualified),
        rewardEligible: program.enabled && qualified >= program.milestone
      } });
    }

    if (action === 'admin-referral-program') {
      await requireAdmin(event);
      const [settingsSnap, enrollments] = await Promise.all([
        col('referralPrograms').doc('public').get(),
        col('enrollments').where('referredByUid', '!=', '').limit(1000).get()
      ]);
      const saved = settingsSnap.exists ? settingsSnap.data() : {};
      const refs = new Map();
      enrollments.docs.forEach(doc => {
        const item = doc.data();
        if (!item.referredByUid || !item.uid || item.uid === item.referredByUid) return;
        const key = item.referredByUid + ':' + item.uid;
        const entry = refs.get(key) || { qualified: false };
        if (item.status === 'active' && item.paymentStatus === 'paid') entry.qualified = true;
        refs.set(key, entry);
      });
      return response(event, 200, { ok: true, program: {
        enabled: saved.enabled !== false,
        milestone: Math.max(1, Math.min(50, Number(saved.milestone || 3))),
        rewardTitle: clean(saved.rewardTitle || 'Englishmates Ambassador badge', 80),
        rewardDescription: clean(saved.rewardDescription || 'Refer friends who complete their first paid course enrollment to unlock this milestone.', 240)
      }, stats: { invited: refs.size, qualified: Array.from(refs.values()).filter(item => item.qualified).length } });
    }

    if (action === 'save-referral-program') {
      const actor = await requireAdmin(event);
      const milestone = Math.round(Number(body.milestone || 3));
      if (!Number.isFinite(milestone) || milestone < 1 || milestone > 50) throw fail(400, 'Referral milestone must be between 1 and 50.');
      const program = {
        enabled: body.enabled === true,
        milestone,
        rewardTitle: clean(body.rewardTitle || 'Englishmates Ambassador badge', 80),
        rewardDescription: clean(body.rewardDescription || 'Refer friends who complete their first paid course enrollment to unlock this milestone.', 240),
        updatedAt: now(), updatedBy: actor.email
      };
      await col('referralPrograms').doc('public').set(program, { merge: true });
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'save-referral-program', milestone, enabled: program.enabled, createdAt: now() });
      return response(event, 200, { ok: true, program });
    }

    if (action === 'public-site-content') {
      return response(event, 200, { ok: true, content: await storedSiteContent() });
    }

    if (action === 'admin-site-content') {
      await requireAdmin(event);
      const snap = await col('siteContent').doc('public').get();
      return response(event, 200, {
        ok: true,
        content: snap.exists ? sanitizeSiteContent(snap.data().content || {}) : {},
        updatedAt: snap.exists ? timestampValue(snap.data().updatedAt) : null
      });
    }

    if (action === 'save-site-content') {
      const actor = await requireAdmin(event);
      const content = sanitizeSiteContent(body.content);
      await col('siteContent').doc('public').set({
        content,
        updatedAt: now(),
        updatedBy: actor.email
      });
      await col('adminLogs').add({
        actorUid: actor.uid, actorEmail: actor.email, action: 'save-site-content',
        changedSections: Object.keys(content), createdAt: now()
      });
      return response(event, 200, { ok: true, content, message: 'Website content saved.' });
    }

    if (action === 'upload-site-image') {
      await requireAdmin(event);
      const fileName = clean(body.fileName, 100).replace(/[^A-Za-z0-9._-]/g, '_') || 'site-image';
      const contentType = clean(body.contentType, 80).toLowerCase();
      const encoded = String(body.base64 || '');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType) || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw fail(400, 'Choose a JPEG, PNG or WebP image.');
      const bytes = Buffer.from(encoded, 'base64');
      // The base64 JSON payload must remain below the Netlify function request limit.
      if (!bytes.length || bytes.length > 4 * 1024 * 1024) throw fail(413, 'Website images must be 4 MB or smaller.');
      if (!validImageBytes(bytes, contentType)) throw fail(400, 'The uploaded file is not a valid image.');
      const extension = contentType === 'image/jpeg' ? 'jpg' : contentType === 'image/png' ? 'png' : 'webp';
      const root = suffix ? 'site-media-preview' : 'site-media';
      const path = root + '/' + crypto.randomUUID() + '-' + fileName.replace(/\.[^.]*$/, '').slice(0, 60) + '.' + extension;
      const token = crypto.randomUUID();
      await admin.storage().bucket().file(path).save(bytes, {
        resumable: false,
        metadata: {
          contentType,
          cacheControl: 'public, max-age=31536000, immutable',
          metadata: { firebaseStorageDownloadTokens: token }
        }
      });
      const bucketName = admin.storage().bucket().name;
      const url = 'https://firebasestorage.googleapis.com/v0/b/' + encodeURIComponent(bucketName) + '/o/' + encodeURIComponent(path) + '?alt=media&token=' + token;
      return response(event, 200, { ok: true, url });
    }

    if (action === 'admin-course-sections') {
      await requireAdmin(event);
      return response(event, 200, { ok: true, sections: await listCourseSections(true) });
    }

    if (action === 'save-course-section') {
      const actor = await requireAdmin(event);
      const title = clean(body.title, 70);
      const description = clean(body.description, 260);
      const sectionId = slug(body.sectionId || title);
      if (!sectionId || sectionId === 'all' || title.length < 3 || description.length < 12) throw fail(400, 'Enter a valid section name and a description of at least 12 characters.');
      const duplicate = (await listCourseSections(true)).find(section => section.id !== sectionId && section.title.toLowerCase() === title.toLowerCase());
      if (duplicate) throw fail(409, 'A section with that name already exists. Edit it from the section list.');
      const accent = ['cyan', 'violet', 'emerald', 'amber', 'rose'].includes(body.accent) ? body.accent : 'cyan';
      const section = {
        title, description,
        order: Math.max(1, Math.min(999, Math.round(Number(body.order || 999)))),
        status: body.status === 'archived' ? 'archived' : 'published',
        accent,
        updatedAt: now(), updatedBy: actor.email
      };
      await col('courseSections').doc(sectionId).set(section, { merge: true });
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'save-course-section', sectionId, status: section.status, createdAt: now() });
      return response(event, 200, { ok: true, section: Object.assign({ id: sectionId }, section) });
    }

    if (action === 'archive-course-section') {
      const actor = await requireAdmin(event);
      const sectionId = slug(body.sectionId);
      if (!sectionId) throw fail(400, 'Choose a course section to archive.');
      const sectionRef = col('courseSections').doc(sectionId);
      const sectionSnap = await sectionRef.get();
      if (!sectionSnap.exists && !DEFAULT_COURSE_SECTIONS.some(section => section.id === sectionId)) throw fail(404, 'Course section not found.');
      await sectionRef.set({ status: 'archived', updatedAt: now(), updatedBy: actor.email }, { merge: true });
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'archive-course-section', sectionId, createdAt: now() });
      return response(event, 200, { ok: true });
    }

    if (action === 'public-courses') {
      const [courses, sections] = await Promise.all([listPublicCourses(), listCourseSections(false)]);
      return response(event, 200, { ok: true, courses, sections });
    }

    if (action === 'public-course') {
      const id = clean(body.courseId, 120);
      const found = id ? await findCourse(id) : null;
      if (!found) return response(event, 404, { ok: false, error: 'Course not found.' });
      const item = publicCourse(found.id, found.data, found.source);
      if (item.status !== 'published') return response(event, 404, { ok: false, error: 'Course not found.' });
      return response(event, 200, { ok: true, course: item });
    }

    if (action === 'admin-content-security') {
      await requireAdmin(event);
      const [settingsSnap, sessionsSnap, eventsSnap] = await Promise.all([
        col('contentSecuritySettings').doc('public').get(),
        col('lmsContentSessions').orderBy('lastSeenAtMs', 'desc').limit(200).get(),
        col('contentSecurityEvents').orderBy('createdAtMs', 'desc').limit(100).get()
      ]);
      const cutoff = Date.now() - CONTENT_SESSION_IDLE_MS;
      const sessions = sessionsSnap.docs.map(doc => {
        const item = doc.data();
        return {
          id: doc.id, uid: clean(item.uid, 128), email: clean(item.email, 180),
          studentId: clean(item.studentId, 80), studentName: clean(item.studentName, 100),
          maskedPhone: clean(item.maskedPhone, 20), browser: clean(item.browser, 50),
          lastSeenAtMs: Number(item.lastSeenAtMs || 0),
          status: item.revokedAt ? 'revoked' : (Number(item.lastSeenAtMs || 0) > cutoff ? 'active' : 'expired')
        };
      }).filter(item => item.status !== 'expired');
      const events = eventsSnap.docs.map(doc => {
        const item = doc.data();
        return {
          id: doc.id, email: clean(item.email, 180), eventType: clean(item.eventType, 60),
          courseId: clean(item.courseId, 120), sessionId: clean(item.sessionId, 40),
          outcome: clean(item.outcome, 24), resourceType: clean(item.resourceType, 40),
          resourceId: clean(item.resourceId, 120), createdAtMs: Number(item.createdAtMs || 0)
        };
      });
      return response(event, 200, {
        ok: true, sessionLimit: Math.max(1, Math.min(5, Number(settingsSnap.exists ? settingsSnap.data().sessionLimit : DEFAULT_CONTENT_SESSION_LIMIT) || DEFAULT_CONTENT_SESSION_LIMIT)),
        sessions, events
      });
    }

    if (action === 'save-content-security-settings') {
      const actor = await requireAdmin(event);
      const sessionLimitValue = Number(body.sessionLimit);
      if (!Number.isInteger(sessionLimitValue) || sessionLimitValue < 1 || sessionLimitValue > 5) throw fail(400, 'Choose a learning-session limit from 1 to 5.');
      await col('contentSecuritySettings').doc('public').set({ sessionLimit: sessionLimitValue, updatedAt: now(), updatedBy: actor.email }, { merge: true });
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'save-content-security-settings', sessionLimit: sessionLimitValue, createdAt: now() });
      return response(event, 200, { ok: true, sessionLimit: sessionLimitValue });
    }

    if (action === 'revoke-content-session') {
      const actor = await requireAdmin(event);
      const sessionId = clean(body.sessionId, 40);
      if (!/^[a-f0-9]{40}$/i.test(sessionId)) throw fail(400, 'Choose a valid learning session.');
      const ref = col('lmsContentSessions').doc(sessionId), snap = await ref.get();
      if (!snap.exists) throw fail(404, 'Learning session not found.');
      await ref.set({ revokedAt: now(), revokedBy: actor.email, updatedAt: now() }, { merge: true });
      await logContentSecurityEvent({ uid: snap.data().uid, email: snap.data().email }, 'session-revoked-by-admin', snap.data().lastCourseId, sessionId, { outcome: 'revoked' });
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'revoke-content-session', sessionId, studentUid: snap.data().uid, createdAt: now() });
      return response(event, 200, { ok: true });
    }

    if (action === 'reset-content-sessions') {
      const actor = await requireAdmin(event);
      const uid = clean(body.uid, 128);
      if (!uid || uid.length > 128) throw fail(400, 'Choose a student account.');
      const snapshot = await col('lmsContentSessions').where('uid', '==', uid).get();
      const active = snapshot.docs.filter(doc => !doc.data().revokedAt);
      for (let offset = 0; offset < active.length; offset += 450) {
        const batch = db().batch();
        active.slice(offset, offset + 450).forEach(doc => batch.set(doc.ref, { revokedAt: now(), revokedBy: actor.email, updatedAt: now() }, { merge: true }));
        await batch.commit();
      }
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'reset-content-sessions', studentUid: uid, revokedCount: active.length, createdAt: now() });
      return response(event, 200, { ok: true, revokedCount: active.length });
    }

    if (action === 'reset-other-content-sessions') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      if (!courseId) throw fail(400, 'Choose a course before resetting learning sessions.');
      if (!await hasActiveEnrollment(user.uid, courseId)) throw fail(403, 'An active course enrollment is required to manage learning sessions.');
      await enforceContentRateLimit(user, 'reset-other-sessions', 5, 60 * 60 * 1000);
      const current = await contentSessionRecord(user, event, courseId, true);
      const sessionsSnap = await col('lmsContentSessions').where('uid', '==', user.uid).get();
      let revokedCount = 0;
      const revoke = sessionsSnap.docs.filter(doc => doc.id !== current.id && !doc.data().revokedAt);
      revokedCount = revoke.length;
      for (let offset = 0; offset < revoke.length; offset += 450) {
        const batch = db().batch();
        revoke.slice(offset, offset + 450).forEach(doc => batch.set(doc.ref, { revokedAt: now(), revokedBy: 'student-session-reset', updatedAt: now() }, { merge: true }));
        await batch.commit();
      }
      await logContentSecurityEvent(user, 'student-reset-other-sessions', courseId, current.id, { outcome: 'revoked' });
      return response(event, 200, { ok: true, revokedCount, watermark: watermarkPayload(current) });
    }

    if (action === 'course-instructor-playback') {
      const courseId = clean(body.courseId, 120);
      const found = courseId ? await findCourse(courseId) : null;
      if (!found || publicCourse(found.id, found.data, found.source).status !== 'published') throw fail(404, 'Published course not found.');
      const videoUid = clean(found.data.instructorVideoUid, 80);
      if (!/^[a-f0-9]{24,64}$/i.test(videoUid)) throw fail(404, 'This course has no instructor introduction video.');
      const video = await streamApi('/' + encodeURIComponent(videoUid));
      if (video.requireSignedURLs !== true) throw fail(503, 'Instructor video playback is not protected. Ask the admin to upload it again.');
      if (video.readyToStream !== true) throw fail(409, 'The instructor video is still processing. Please try again shortly.');
      const tokenResult = await streamApi('/' + encodeURIComponent(videoUid) + '/token', {
        method: 'POST',
        body: { exp: Math.floor(Date.now() / 1000) + 30 * 60, downloadable: false }
      });
      const token = clean(tokenResult.token, 4096);
      if (!token) throw fail(502, 'Secure video provider did not return an instructor playback token.');
      const { customerHost } = streamConfig();
      return response(event, 200, {
        ok: true,
        playbackUrl: 'https://' + customerHost + '/' + encodeURIComponent(token) + '/iframe'
      });
    }

    if (action === 'book-group-qa') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      const sessionId = slug(body.sessionId);
      if (!courseId || !sessionId) throw fail(400, 'Choose a course Q&A session.');
      const enrollment = await hasActiveEnrollment(user.uid, courseId);
      if (!enrollment || enrollment.data.courseMode !== 'recorded' || !enrollment.data.courseTier || Number(enrollment.data.courseBenefitSnapshot?.groupQaCount || 0) < 1) throw fail(403, 'An active recorded-course enrollment with a group tutor Q&A benefit is required to reserve this session.');
      const cycleId = clean(enrollment.data.courseBenefitsCycleId, 100);
      if (!cycleId) throw fail(403, 'This enrollment does not include a current group Q&A allowance.');
      const courseRef = col('lmsCourses').doc(courseId);
      const benefitRef = db().collection('callingCourseBenefits' + suffix).doc(user.uid);
      const bookingId = crypto.createHash('sha256').update(user.uid + ':' + courseId + ':' + cycleId + ':' + sessionId).digest('hex').slice(0, 40);
      const bookingRef = col('courseQaBookings').doc(bookingId);
      let result;
      await db().runTransaction(async tx => {
        const enrollmentRef = col('enrollments').doc(enrollment.id);
        const [courseSnap, enrollmentSnap, benefitSnap, bookingSnap] = await Promise.all([
          tx.get(courseRef), tx.get(enrollmentRef), tx.get(benefitRef), tx.get(bookingRef)
        ]);
        if (!courseSnap.exists || courseSnap.data().status !== 'published') throw fail(404, 'This recorded course is not available.');
        if (!enrollmentSnap.exists || enrollmentSnap.data().status !== 'active' || enrollmentSnap.data().courseBenefitsCycleId !== cycleId || Number(enrollmentSnap.data().courseBenefitSnapshot?.groupQaCount || 0) < 1) throw fail(403, 'Your course Q&A entitlement is not active.');
        const accessEnd = enrollmentSnap.data().accessEndsAt && typeof enrollmentSnap.data().accessEndsAt.toMillis === 'function' ? enrollmentSnap.data().accessEndsAt.toMillis() : Number(enrollmentSnap.data().accessEndsAt || 0);
        if (accessEnd && accessEnd <= Date.now()) throw fail(403, 'Your course content access period has ended.');
        const benefit = benefitSnap.data() || {};
        const benefitEnd = benefit.cycleEndsAt && typeof benefit.cycleEndsAt.toMillis === 'function' ? benefit.cycleEndsAt.toMillis() : Number(benefit.cycleEndsAt || 0);
        if (benefit.cycleId !== cycleId || benefitEnd <= Date.now()) throw fail(403, 'Your 30-day group Q&A entitlement has ended.');
        if (bookingSnap.exists) { result = { alreadyBooked: true, bookingUrl: bookingSnap.data().bookingUrl }; return; }
        const groupQaCount = Number(benefit.groupQaCount || 0);
        const groupQaUsedCount = Number(benefit.groupQaUsedCount || 0);
        if (!groupQaCount || groupQaUsedCount >= groupQaCount) throw fail(403, 'Your group tutor Q&A allowance for this 30-day period is used.');
        const sessions = Array.isArray(courseSnap.data().groupQaSessions) ? courseSnap.data().groupQaSessions : [];
        const index = sessions.findIndex(session => slug(session.sessionId || clean(session.date, 40) + '-' + clean(session.teacher, 100)) === sessionId);
        if (index < 0) throw fail(404, 'This group Q&A session is no longer available.');
        const session = sessions[index];
        const sessionDate = Date.parse(session.date || '');
        const bookingUrl = clean(session.bookingUrl, 700);
        if (!Number.isFinite(sessionDate) || sessionDate <= Date.now() || !session.teacher || !Number(session.capacity) || !(/^https:\/\//i.test(bookingUrl) || /^\/(?!\/)/.test(bookingUrl))) throw fail(409, 'This Q&A booking is not fully configured or has already passed.');
        const bookedCount = Number(session.bookedCount || 0);
        if (bookedCount >= Number(session.capacity)) throw fail(409, 'This group Q&A is full.');
        const updatedSessions = sessions.map((entry, entryIndex) => entryIndex === index ? Object.assign({}, entry, { bookedCount: bookedCount + 1 }) : entry);
        tx.update(courseRef, { groupQaSessions: updatedSessions, updatedAt: now() });
        tx.update(benefitRef, { groupQaUsedCount: groupQaUsedCount + 1, updatedAt: now() });
        tx.create(bookingRef, { uid: user.uid, courseId, courseName: enrollment.data.courseName, enrollmentId: enrollment.id, cycleId, sessionId, date: session.date, teacher: session.teacher, bookingUrl, status: 'reserved', createdAt: now() });
        result = { alreadyBooked: false, bookingUrl, date: session.date, teacher: session.teacher };
      });
      return response(event, 200, { ok: true, ...result });
    }

    if (action === 'course-reviews') {
      const courseId = clean(body.courseId, 120);
      if (!courseId) throw fail(400, 'Choose a course.');
      const course = await findCourse(courseId);
      if (!course || publicCourse(course.id, course.data, course.source).status !== 'published') throw fail(404, 'Course not found.');
      const snapshot = await col('courseReviews').where('courseId', '==', courseId).limit(30).get();
      const reviews = snapshot.docs.map(d => ({
        name: clean(d.data().name, 100), rating: Number(d.data().rating || 0),
        text: clean(d.data().text, 600), createdAt: timestampValue(d.data().createdAt)
      })).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      return response(event, 200, { ok: true, reviews });
    }

    if (action === 'submit-course-review') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      const rating = Number(body.rating);
      const text = clean(body.text, 600);
      if (!courseId || !Number.isInteger(rating) || rating < 1 || rating > 5 || text.length < 5) throw fail(400, 'Choose a 1–5 rating and write at least five characters.');
      const active = await hasActiveEnrollment(user.uid, courseId);
      if (!active) throw fail(403, 'Only enrolled students can review this course.');
      const courseRef = col('lmsCourses').doc(courseId);
      const reviewId = crypto.createHash('sha256').update(user.uid + ':' + courseId).digest('hex').slice(0, 40);
      const reviewRef = col('courseReviews').doc(reviewId);
      await db().runTransaction(async tx => {
        const [courseSnap, reviewSnap, profileSnap] = await Promise.all([
          tx.get(courseRef), tx.get(reviewRef), tx.get(col('userProfiles').doc(user.uid))
        ]);
        if (!courseSnap.exists || courseSnap.data().status !== 'published') throw fail(404, 'Course not found.');
        const prior = reviewSnap.exists ? reviewSnap.data() : null;
        const count = Number(courseSnap.data().reviewCount || 0);
        const previousRating = prior ? Number(prior.rating || 0) : 0;
        const nextCount = prior ? count : count + 1;
        const total = Number(courseSnap.data().ratingTotal || (Number(courseSnap.data().ratingAverage || 0) * count)) - previousRating + rating;
        const name = clean((profileSnap.exists && profileSnap.data().name) || user.name || String(user.email).split('@')[0], 100);
        tx.set(reviewRef, { uid: user.uid, courseId, name, rating, text, createdAt: now(), updatedAt: now() }, { merge: true });
        tx.set(courseRef, { ratingTotal: total, reviewCount: nextCount, ratingAverage: nextCount ? Math.round((total / nextCount) * 10) / 10 : 0, updatedAt: now() }, { merge: true });
      });
      return response(event, 200, { ok: true });
    }

    if (action === 'save-profile') {
      const user = await userFromEvent(event);
      const profile = await ensureProfile(user.uid, user, body.profile || {});
      return response(event, 200, { ok: true, profile });
    }

    if (action === 'my-enrollments') {
      const user = await userFromEvent(event);
      const snapshot = await col('enrollments').where('uid', '==', user.uid).limit(100).get();
      const profileSnap = await col('userProfiles').doc(user.uid).get();
      const profile = profileSnap.exists ? serialize(profileSnap) : null;
      const enrollments = [];
      for (const doc of snapshot.docs.slice(0, 30)) {
        const item = serialize(doc);
        const accessEnd = item.accessEndsAt ? Date.parse(item.accessEndsAt) : 0;
        item.accessExpired = item.status === 'active' && Boolean(accessEnd && accessEnd <= Date.now());
        if (item.accessExpired) item.status = 'expired';
        const courseSnap = await col('lmsCourses').doc(item.courseId).get();
        item.totalLessons = Number((courseSnap.exists && courseSnap.data().lectureCount) || item.totalLessons || 0);
        item.completedLessons = Number(item.completedLessons || 0);
        item.progressPercent = item.totalLessons ? Math.min(100, Math.round(item.completedLessons * 100 / item.totalLessons)) : 0;
        enrollments.push(item);
      }
      enrollments.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      const [paymentSnap, notificationSnap] = await Promise.all([
        col('payments').where('uid', '==', user.uid).limit(100).get(),
        col('userNotifications').where('uid', '==', user.uid).limit(40).get()
      ]);
      const payments = paymentSnap.docs.map(d => {
        const p = d.data();
        return { id: d.id, enrollmentId: p.enrollmentId, courseName: clean(p.courseName, 140), amountPaise: Number(p.amountPaise || 0), status: clean(p.status, 30), method: clean(p.method, 30), provider: clean(p.provider, 30), orderId: clean(p.orderId, 100), expiresAtMs: Number(p.expiresAtMs || 0), utr: clean(p.utr, 40), createdAt: timestampValue(p.createdAt), updatedAt: timestampValue(p.updatedAt) };
      }).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
      const notifications = notificationSnap.docs.map(serialize).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      return response(event, 200, { ok: true, profile, enrollments, payments, notifications });
    }

    if (action === 'get-certificate') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      const enrollment = await hasActiveEnrollment(user.uid, courseId);
      if (!enrollment) throw fail(403, 'An active enrollment is required.');
      const courseSnap = await col('lmsCourses').doc(courseId).get();
      const total = Number((courseSnap.exists && courseSnap.data().lectureCount) || enrollment.data.totalLessons || 0);
      const completed = Number(enrollment.data.completedLessons || 0);
      if (!total || completed < total) throw fail(409, 'Complete all published lessons before requesting a certificate.');
      const certificateId = 'EMC-' + crypto.createHash('sha256').update(user.uid + ':' + courseId).digest('hex').slice(0, 10).toUpperCase();
      const ref = col('certificates').doc(certificateId);
      await db().runTransaction(async tx => {
        const existing = await tx.get(ref);
        if (!existing.exists) tx.create(ref, {
          certificateId, uid: user.uid, studentId: enrollment.data.studentId,
          studentName: enrollment.data.studentName, courseId,
          courseName: enrollment.data.courseName, completedLessons: completed,
          totalLessons: total, issuedAt: now()
        });
      });
      const certificate = await ref.get();
      return response(event, 200, { ok: true, certificate: serialize(certificate) });
    }

    if (action === 'mark-notifications-read') {
      const user = await userFromEvent(event);
      const snapshot = await col('userNotifications').where('uid', '==', user.uid).limit(40).get();
      const batch = db().batch();
      snapshot.docs.forEach(d => batch.set(d.ref, { read: true, updatedAt: now() }, { merge: true }));
      if (!snapshot.empty) await batch.commit();
      return response(event, 200, { ok: true });
    }

    if (action === 'enroll') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      const name = clean(body.name, 100);
      const phone = clean(body.phone, 32).replace(/\D/g, '').slice(-10);
      const qualification = clean(body.qualification, 120);
      const city = clean(body.city, 100);
      const state = clean(body.state, 100);
      if (!courseId || name.length < 2 || !/^\d{10}$/.test(phone) || !qualification || !city || !state) {
        throw fail(400, 'Enter your name, 10-digit mobile number, qualification, city and state.');
      }
      const course = await findCourse(courseId);
      if (!course) throw fail(404, 'Course not found.');
      const p = publicCourse(course.id, course.data, course.source);
      if (p.status !== 'published') throw fail(400, 'This course is not open for enrollment.');
      const amount = priceFromCourse(course.data);
      if (!Number.isFinite(amount) || amount <= 0) throw fail(400, 'This course needs a confirmed fee before registration can continue. Contact Englishmates.');
      if (p.enrollmentDeadline && /^\d{4}-\d{2}-\d{2}$/.test(p.enrollmentDeadline) && p.enrollmentDeadline < new Date().toISOString().slice(0, 10)) throw fail(400, 'Enrollment for this course has closed.');
      const profile = await ensureProfile(user.uid, user, { name, phone, qualification, city, state });
      const enrollmentId = crypto.createHash('sha256').update(user.uid + ':' + courseId).digest('hex').slice(0, 40);
      const ref = col('enrollments').doc(enrollmentId);
      const attributionRef = col('referralAttributions').doc(user.uid);
      const referralCode = clean(body.referralCode, 100).toUpperCase();
      if (referralCode && !/^[A-F0-9]{12}$/.test(referralCode)) throw fail(400, 'Enter a valid 12-character referral code or leave it blank.');
      const referralCodeRef = /^[A-F0-9]{12}$/.test(referralCode)
        ? col('referralCodes').doc(referralCode)
        : null;
      const recordedBenefits = p.courseMode === 'recorded' && p.courseTier ? p.benefits : null;
      let alreadyExists = false;
      let referralApplied = false;
      let referralStatus = referralCode ? 'unrecognized' : 'not-provided';
      await db().runTransaction(async tx => {
        alreadyExists = false;
        referralApplied = false;
        referralStatus = referralCode ? 'unrecognized' : 'not-provided';
        const reads = [tx.get(ref), tx.get(attributionRef)];
        if (referralCodeRef) reads.push(tx.get(referralCodeRef));
        const [snap, attributionSnap, referralCodeSnap] = await Promise.all(reads);
        if (snap.exists) { alreadyExists = true; referralStatus = 'already-enrolled'; return; }
        if (referralCode && !attributionSnap.exists && (!referralCodeSnap || !referralCodeSnap.exists)) {
          throw fail(400, 'This referral code was not found. Check the code or leave it blank to continue.');
        }
        if (referralCode && !attributionSnap.exists && clean(referralCodeSnap?.data()?.ownerUid, 128) === user.uid) {
          throw fail(400, 'You cannot use your own referral code. Remove it to continue.');
        }
        const data = {
          uid: user.uid, studentId: profile.studentId, studentName: name,
          email: String(user.email).toLowerCase(), phone, qualification, city, state,
          courseId, courseName: p.title, courseSource: course.source,
          courseStartDate: p.startDate, courseEndDate: p.endDate, duration: p.duration,
        courseMode: p.courseMode, courseTier: p.courseTier, curriculumDays: p.curriculumDays,
          accessValidityDays: p.accessValidityDays, courseBenefitSnapshot: recordedBenefits,
          amountPaise: amount, totalLessons: Number(p.lectureCount || 0), completedLessons: 0,
          paymentStatus: 'unpaid', status: 'pending_payment',
          createdAt: now(), updatedAt: now()
        };
        const referralOwnerUid = referralCodeSnap && referralCodeSnap.exists
          ? clean(referralCodeSnap.data().ownerUid, 128)
          : '';
        const referrerCandidate = attributionSnap.exists
          ? clean(attributionSnap.data().referrerUid, 128)
          : referralOwnerUid;
        const referredByUid = referrerCandidate !== user.uid ? referrerCandidate : '';
        if (attributionSnap.exists) referralStatus = 'already-attributed';
        else if (referralOwnerUid === user.uid) referralStatus = 'self-referral';
        if (!attributionSnap.exists && referredByUid) {
          tx.create(attributionRef, { referrerUid: referredByUid, referredUid: user.uid, createdAt: now() });
          referralStatus = 'applied';
          referralApplied = true;
        }
        if (referredByUid && referredByUid !== user.uid) {
          data.referredByUid = referredByUid;
        }
        tx.create(ref, data);
      });
      const enrollment = serialize(await ref.get());
      return response(event, 200, { ok: true, existing: alreadyExists, referralApplied: referralApplied && !alreadyExists, referralStatus, enrollment });
    }

    if (action === 'create-payment') {
      await userFromEvent(event);
      throw fail(410, 'Manual UPI course checkout has been replaced by Razorpay. Use the Razorpay payment button on your dashboard.');
    }

    if (action === 'create-razorpay-order') {
      const user = await userFromEvent(event);
      const enrollmentId = clean(body.enrollmentId, 100);
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(enrollmentId)) throw fail(400, 'Choose a valid course enrollment.');
      const enrollmentRef = col('enrollments').doc(enrollmentId);
      const enrollmentSnap = await enrollmentRef.get();
      if (!enrollmentSnap.exists || enrollmentSnap.data().uid !== user.uid) throw fail(404, 'Enrollment not found.');
      const enrollment = enrollmentSnap.data();
      if (enrollment.status === 'active' && enrollment.paymentStatus === 'paid') return response(event, 200, { ok: true, alreadyPaid: true });
      if (enrollment.status !== 'pending_payment' || enrollment.paymentStatus === 'under_review') throw fail(409, 'This course is not waiting for a Razorpay payment. Refresh your dashboard.');
      const amountPaise = Math.round(Number(enrollment.amountPaise || 0));
      if (amountPaise <= 0) throw fail(400, 'A confirmed course fee is required before payment.');
      if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
        const missing = [!process.env.RAZORPAY_KEY_ID && 'RAZORPAY_KEY_ID', !process.env.RAZORPAY_KEY_SECRET && 'RAZORPAY_KEY_SECRET'].filter(Boolean);
        throw fail(503, 'Razorpay course checkout is not configured for this deployment.',
          'Razorpay checkout is not configured for this deploy. Add ' + missing.join(' and ') + ' to this Netlify deploy context, then redeploy.');
      }

      const prior = await col('payments').where('enrollmentId', '==', enrollmentId).limit(20).get();
      const pendingReview = prior.docs.find(doc => doc.data().status === 'under_review');
      if (pendingReview) throw fail(409, 'A payment proof is already awaiting admin review.');
      const priorOrders = prior.docs
        .filter(doc => doc.data().method === 'razorpay' && ['created','authorized','abandoned'].includes(doc.data().status))
        .sort((a, b) => Date.parse(timestampValue(b.data().createdAt) || '') - Date.parse(timestampValue(a.data().createdAt) || ''));
      for (const openOrder of priorOrders) {
        const payment = openOrder.data();
        const orderPayments = await razorpayRequest('/orders/' + encodeURIComponent(openOrder.id) + '/payments');
        const captured = (orderPayments.items || []).find(item => item.order_id === openOrder.id && Number(item.amount) === amountPaise && item.currency === 'INR' && item.status === 'captured');
        if (captured) {
          await activateRazorpayEnrollment(user, openOrder.ref, captured.id, captured);
          return response(event, 200, { ok: true, alreadyPaid: true });
        }
        const authorized = (orderPayments.items || []).some(item => item.order_id === openOrder.id && item.status === 'authorized');
        if (authorized) {
          await openOrder.ref.set({ status: 'authorized', updatedAt: now() }, { merge: true });
          throw fail(409, 'Razorpay has authorized a payment and is confirming it. Check your course dashboard again shortly.');
        }
        if (Number(payment.expiresAtMs || 0) > Date.now()) {
          await openOrder.ref.set({ status: 'created', updatedAt: now() }, { merge: true });
          return response(event, 200, {
            ok: true, keyId: process.env.RAZORPAY_KEY_ID, orderId: openOrder.id,
            amount: amountPaise, currency: 'INR', courseName: enrollment.courseName,
            studentName: enrollment.studentName, email: user.email, expiresAtMs: payment.expiresAtMs
          });
        }
        await openOrder.ref.set({ status: 'expired', updatedAt: now() }, { merge: true });
      }

      const expiresAtMs = Date.now() + 15 * 60 * 1000;
      const order = await razorpayRequest('/orders', 'POST', {
        amount: amountPaise, currency: 'INR',
        receipt: 'lms-' + enrollmentId.slice(0, 18) + '-' + crypto.randomBytes(6).toString('hex'),
        expire_by: Math.floor(expiresAtMs / 1000),
        notes: { uid: user.uid, enrollmentId, courseId: enrollment.courseId, product: 'englishmates-course-enrollment' }
      });
      if (!order.id || Number(order.amount) !== amountPaise || order.currency !== 'INR') throw fail(502, 'Razorpay returned an invalid course payment order.');
      await col('payments').doc(order.id).create({
        enrollmentId, uid: user.uid, courseId: enrollment.courseId,
        courseName: enrollment.courseName, amountPaise, currency: 'INR',
        method: 'razorpay', provider: 'razorpay', orderId: order.id,
        status: 'created', expiresAtMs, createdAt: now(), updatedAt: now()
      });
      return response(event, 201, {
        ok: true, keyId: process.env.RAZORPAY_KEY_ID, orderId: order.id,
        amount: order.amount, currency: order.currency,
        courseName: enrollment.courseName, studentName: enrollment.studentName,
        email: user.email, expiresAtMs
      });
    }

    if (action === 'verify-razorpay-payment') {
      const user = await userFromEvent(event);
      const orderId = clean(body.razorpay_order_id, 100);
      const paymentId = clean(body.razorpay_payment_id, 100);
      const signature = clean(body.razorpay_signature, 100);
      if (!orderId || !paymentId || !signature) throw fail(400, 'Razorpay payment verification details are incomplete.');
      const paymentRef = col('payments').doc(orderId);
      const saved = await paymentRef.get();
      if (!saved.exists || saved.data().uid !== user.uid || saved.data().method !== 'razorpay' || saved.data().provider !== 'razorpay') throw fail(403, 'This Razorpay order does not belong to your account.');
      const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '').update(orderId + '|' + paymentId).digest('hex');
      if (!safeEqualHex(signature, expected)) throw fail(400, 'Razorpay signature verification failed.');
      const remote = await razorpayRequest('/payments/' + encodeURIComponent(paymentId));
      const result = await activateRazorpayEnrollment(user, paymentRef, paymentId, remote);
      return response(event, 200, { ok: true, alreadyPaid: result.alreadyPaid, enrollmentId: result.enrollmentId });
    }

    if (action === 'reconcile-razorpay-payment') {
      const user = await userFromEvent(event);
      const orderId = clean(body.orderId, 100);
      if (!orderId) throw fail(400, 'Choose a Razorpay order to check.');
      const paymentRef = col('payments').doc(orderId);
      const saved = await paymentRef.get();
      if (!saved.exists || saved.data().uid !== user.uid || saved.data().method !== 'razorpay' || saved.data().provider !== 'razorpay') throw fail(404, 'Razorpay course order not found.');
      if (saved.data().status === 'paid') return response(event, 200, { ok: true, paid: true });
      const orderPayments = await razorpayRequest('/orders/' + encodeURIComponent(orderId) + '/payments');
      const captured = (orderPayments.items || []).find(item => item.order_id === orderId && Number(item.amount) === Number(saved.data().amountPaise) && item.currency === 'INR' && item.status === 'captured');
      if (!captured) {
        const authorized = (orderPayments.items || []).some(item => item.order_id === orderId && item.status === 'authorized');
        const expired = Number(saved.data().expiresAtMs || 0) > 0 && Number(saved.data().expiresAtMs) <= Date.now();
        if (authorized) await paymentRef.set({ status: 'authorized', updatedAt: now() }, { merge: true });
        else if (expired) await paymentRef.set({ status: 'expired', updatedAt: now() }, { merge: true });
        return response(event, 200, { ok: true, paid: false, authorized, message: authorized ? 'Razorpay payment is authorized and awaiting capture confirmation.' : 'No captured Razorpay payment was found for this order yet.' });
      }
      const result = await activateRazorpayEnrollment(user, paymentRef, captured.id, captured);
      return response(event, 200, { ok: true, paid: true, alreadyPaid: result.alreadyPaid });
    }

    if (action === 'abandon-razorpay-order') {
      const user = await userFromEvent(event);
      const orderId = clean(body.orderId, 100);
      if (!orderId) throw fail(400, 'Payment order not found.');
      const paymentRef = col('payments').doc(orderId);
      const saved = await paymentRef.get();
      if (!saved.exists || saved.data().uid !== user.uid || saved.data().method !== 'razorpay') throw fail(404, 'Razorpay course order not found.');
      if (saved.data().status === 'paid') return response(event, 200, { ok: true, paid: true });
      const orderPayments = await razorpayRequest('/orders/' + encodeURIComponent(orderId) + '/payments');
      const captured = (orderPayments.items || []).find(item => item.order_id === orderId && Number(item.amount) === Number(saved.data().amountPaise) && item.currency === 'INR' && item.status === 'captured');
      if (captured) {
        await activateRazorpayEnrollment(user, paymentRef, captured.id, captured);
        return response(event, 200, { ok: true, paid: true });
      }
      const authorized = (orderPayments.items || []).some(item => item.order_id === orderId && item.status === 'authorized');
      if (authorized) {
        await paymentRef.set({ status: 'authorized', updatedAt: now() }, { merge: true });
        return response(event, 200, { ok: true, authorized: true });
      }
      await db().runTransaction(async tx => {
        const fresh = await tx.get(paymentRef);
        if (fresh.exists && fresh.data().uid === user.uid && ['created','authorized'].includes(fresh.data().status)) {
          const nextStatus = Number(fresh.data().expiresAtMs || 0) > 0 && Number(fresh.data().expiresAtMs) <= Date.now() ? 'expired' : 'abandoned';
          tx.update(paymentRef, { status: nextStatus, updatedAt: now() });
        }
      });
      return response(event, 200, { ok: true, abandoned: true });
    }

    if (action === 'request-cash-approval') {
      const user = await userFromEvent(event);
      const enrollmentId = clean(body.enrollmentId, 120);
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(enrollmentId)) throw fail(400, 'Choose a valid course enrollment.');
      const enrollmentRef = col('enrollments').doc(enrollmentId);
      const enrollmentSnap = await enrollmentRef.get();
      if (!enrollmentSnap.exists || enrollmentSnap.data().uid !== user.uid) throw fail(404, 'Enrollment not found.');
      const enrollment = enrollmentSnap.data();
      if (Number(enrollment.amountPaise || 0) <= 0) throw fail(400, 'This course does not have a payable fee.');
      if (enrollment.status === 'active' && enrollment.paymentStatus === 'paid') return response(event, 200, { ok: true, alreadyPaid: true });
      if (!['pending_payment','pending_review'].includes(enrollment.status)) throw fail(409, 'This course is not waiting for payment approval.');

      const existingPayments = await col('payments').where('enrollmentId', '==', enrollmentId).limit(20).get();
      if (existingPayments.docs.some(doc => doc.data().status === 'under_review' && !(doc.data().method === 'cash' && doc.id === 'cashreview_' + enrollmentId))) {
        throw fail(409, 'Another payment is already waiting for review.');
      }
      for (const paymentDoc of existingPayments.docs) {
        const payment = paymentDoc.data();
        if (payment.method !== 'razorpay' || !['created','authorized','abandoned','expired'].includes(payment.status)) continue;
        const orderPayments = await razorpayRequest('/orders/' + encodeURIComponent(paymentDoc.id) + '/payments');
        const captured = (orderPayments.items || []).find(item => item.order_id === paymentDoc.id && Number(item.amount) === Number(payment.amountPaise) && item.currency === 'INR' && item.status === 'captured');
        if (captured) {
          await activateRazorpayEnrollment(user, paymentDoc.ref, captured.id, captured);
          return response(event, 200, { ok: true, alreadyPaid: true });
        }
        const authorized = (orderPayments.items || []).some(item => item.order_id === paymentDoc.id && item.status === 'authorized');
        if (authorized) {
          await paymentDoc.ref.set({ status: 'authorized', updatedAt: now() }, { merge: true });
          throw fail(409, 'Razorpay is still confirming a payment. Cash approval must wait until that payment is resolved.');
        }
        if (!Number(payment.expiresAtMs || 0) || Number(payment.expiresAtMs) > Date.now()) throw fail(409, 'A Razorpay checkout is still open. Finish or wait for it to expire before requesting cash approval.');
        await paymentDoc.ref.set({ status: 'expired', updatedAt: now() }, { merge: true });
      }

      const cashPaymentRef = col('payments').doc('cashreview_' + enrollmentId);
      let requestResult = { alreadyRequested: false, alreadyPaid: false };
      await db().runTransaction(async tx => {
        const [freshEnrollment, cashPayment, paymentRows] = await Promise.all([
          tx.get(enrollmentRef), tx.get(cashPaymentRef),
          tx.get(col('payments').where('enrollmentId', '==', enrollmentId).limit(20))
        ]);
        if (!freshEnrollment.exists || freshEnrollment.data().uid !== user.uid) throw fail(404, 'Enrollment not found.');
        if (freshEnrollment.data().status === 'active' && freshEnrollment.data().paymentStatus === 'paid') { requestResult.alreadyPaid = true; return; }
        if (!['pending_payment','pending_review'].includes(freshEnrollment.data().status)) throw fail(409, 'This course is not waiting for payment approval.');
        if (cashPayment.exists && cashPayment.data().method === 'cash' && cashPayment.data().status === 'under_review') { requestResult.alreadyRequested = true; return; }
        if (paymentRows.docs.some(doc => doc.data().status === 'paid')) throw fail(409, 'A payment is already recorded for this course.');
        if (paymentRows.docs.some(doc => doc.data().status === 'under_review' && !(doc.data().method === 'cash' && doc.id === cashPaymentRef.id))) throw fail(409, 'Another payment is already waiting for review.');
        if (paymentRows.docs.some(doc => doc.data().method === 'razorpay' && (['created','authorized'].includes(doc.data().status) || (['abandoned','expired'].includes(doc.data().status) && Number(doc.data().expiresAtMs || 0) > Date.now())))) throw fail(409, 'A Razorpay payment is still open or awaiting confirmation.');
        const paymentTime = now();
        tx.set(cashPaymentRef, {
          enrollmentId, uid: user.uid, courseId: freshEnrollment.data().courseId,
          courseName: freshEnrollment.data().courseName, amountPaise: Number(freshEnrollment.data().amountPaise),
          currency: 'INR', method: 'cash', provider: 'manual', status: 'under_review',
          utr: '', proofPath: '', createdAt: cashPayment.exists ? cashPayment.data().createdAt : paymentTime,
          updatedAt: paymentTime, studentRequestedAt: paymentTime
        }, { merge: true });
        tx.update(enrollmentRef, { status: 'pending_review', paymentStatus: 'under_review', paymentMethod: 'cash', updatedAt: paymentTime });
      });
      return response(event, 200, { ok: true, ...requestResult, message: requestResult.alreadyPaid ? 'Your course is already active.' : requestResult.alreadyRequested ? 'Your cash payment is already waiting for admin approval.' : 'Cash payment submitted for admin approval.' });
    }

    if (action === 'verify-google-play-purchase') {
      const user = await userFromEvent(event);
      const enrollmentId = clean(body.enrollmentId, 100);
      const purchaseToken = clean(body.purchaseToken, 5000);
      if (!enrollmentId || purchaseToken.length < 20) throw fail(400, 'Google Play purchase details are incomplete.');
      const enrollmentRef = col('enrollments').doc(enrollmentId);
      const enrollmentSnap = await enrollmentRef.get();
      if (!enrollmentSnap.exists || enrollmentSnap.data().uid !== user.uid) throw fail(404, 'Enrollment not found.');
      const enrollment = enrollmentSnap.data();
      if (enrollment.status === 'active' && enrollment.paymentStatus === 'paid') return response(event, 200, { ok: true, alreadyPaid: true, message: 'This course is already active.' });
      if (Number(enrollment.amountPaise || 0) < 1) throw fail(400, 'This enrollment does not require payment.');
      const course = await findCourse(clean(enrollment.courseId, 120));
      if (!course) throw fail(404, 'Course not found.');
      const productId = publicCourse(course.id, course.data, course.source).googlePlayProductId;
      if (!productId) throw fail(409, 'Google Play Billing is not configured for this course yet. Ask the admin to add its Play product ID in Admin LMS.');
      const existingPayments = await col('payments').where('enrollmentId', '==', enrollmentId).limit(20).get();
      if (existingPayments.docs.some(doc => ['created', 'under_review', 'paid'].includes(doc.data().status))) throw fail(409, 'A payment for this enrollment is already in progress. Refresh your dashboard or finish that payment before starting another.');
      const purchase = await googlePlay.verifyProductPurchase({ productId, purchaseToken });
      if (purchase.purchaseState !== 0) throw fail(409, 'Google Play has not confirmed a completed purchase. No course access was changed.');
      if (purchase.currency !== 'INR' || purchase.amountPaise !== Number(enrollment.amountPaise)) {
        await googlePlay.refundProductOrder({ orderId: purchase.orderId, revoke: true });
        throw fail(409, 'The Google Play price does not match this course fee. Google Play refunded and revoked the order; check that the Play product price matches the course fee in Admin LMS.');
      }
      const tokenHash = crypto.createHash('sha256').update(purchaseToken).digest('hex');
      const paymentId = 'play_' + tokenHash.slice(0, 48);
      const paymentRef = col('payments').doc(paymentId);
      const purchaseRef = col('googlePlayPurchaseTokens').doc(tokenHash);
      await db().runTransaction(async tx => {
        const [tokenSnap, paymentSnap, freshEnrollment, otherPayments] = await Promise.all([
          tx.get(purchaseRef), tx.get(paymentRef), tx.get(enrollmentRef),
          tx.get(col('payments').where('enrollmentId', '==', enrollmentId).limit(20))
        ]);
        if (!freshEnrollment.exists || freshEnrollment.data().uid !== user.uid) throw fail(404, 'Enrollment not found.');
        if (tokenSnap.exists) {
          const saved = tokenSnap.data();
          if (saved.uid !== user.uid || saved.productId !== productId || saved.kind !== 'course' || saved.enrollmentId !== enrollmentId) throw fail(409, 'This Google Play purchase is already linked to another item or account. Contact support if this is your purchase.');
          return;
        }
        if (paymentSnap.exists) throw fail(409, 'This Google Play purchase is already recorded. Refresh your enrollments.');
        if (otherPayments.docs.some(doc => doc.id !== paymentId && ['created', 'under_review', 'paid'].includes(doc.data().status))) throw fail(409, 'A payment for this enrollment is already in progress. Refresh your dashboard before retrying.');
        if (freshEnrollment.data().status === 'active' && freshEnrollment.data().paymentStatus === 'paid') throw fail(409, 'This course is already active.');
        tx.create(purchaseRef, {
          uid: user.uid, kind: 'course', productId, tokenHash, orderId: clean(purchase.orderId, 100),
          paymentId, enrollmentId, state: 'verified', createdAt: now(), updatedAt: now()
        });
        tx.create(paymentRef, {
          enrollmentId, uid: user.uid, courseId: enrollment.courseId,
          courseName: enrollment.courseName, amountPaise: purchase.amountPaise,
          currency: purchase.currency, method: 'google_play', provider: 'google_play', productId,
          googlePlayOrderId: clean(purchase.orderId, 100), googlePlayTokenHash: tokenHash,
          status: 'under_review', utr: 'Google Play · ' + clean(purchase.orderId, 80), proofPath: '',
          createdAt: now(), updatedAt: now()
        });
        tx.update(enrollmentRef, { status: 'pending_review', paymentStatus: 'under_review', paymentMethod: 'google_play', updatedAt: now() });
      });
      await googlePlay.consumeProductPurchase({ productId, purchaseToken, consumptionState: purchase.consumptionState });
      return response(event, 200, { ok: true, pendingReview: true, message: 'Google Play confirmed the payment. Your enrollment is now waiting for admin approval.' });
    }

    if (action === 'upload-payment-proof') {
      await userFromEvent(event);
      throw fail(410, 'Course payments must use Razorpay. If you paid cash, request admin approval from your student dashboard.');
    }

    if (action === 'payment-proof-url') {
      await requireAdmin(event);
      const paymentId = clean(body.paymentId, 120);
      const paymentSnap = await col('payments').doc(paymentId).get();
      if (!paymentSnap.exists || !paymentSnap.data().proofPath) throw fail(404, 'Payment proof not found.');
      const path = String(paymentSnap.data().proofPath);
      if (!path.startsWith(proofRoot + '/')) throw fail(403, 'Payment proof belongs to another deployment.');
      const signed = await admin.storage().bucket().file(path).getSignedUrl({
        action: 'read', expires: Date.now() + 5 * 60 * 1000
      });
      return response(event, 200, { ok: true, url: signed[0] });
    }

    if (action === 'upload-course-thumbnail') {
      await requireAdmin(event);
      const courseId = slug(body.courseId);
      const fileName = clean(body.fileName, 100).replace(/[^A-Za-z0-9._-]/g, '_') || 'cover';
      const contentType = clean(body.contentType, 80).toLowerCase();
      const encoded = String(body.base64 || '');
      if (!courseId || !['image/jpeg', 'image/png', 'image/webp'].includes(contentType) || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw fail(400, 'Upload a JPEG, PNG or WebP course image.');
      const bytes = Buffer.from(encoded, 'base64');
      if (!bytes.length || bytes.length > 3 * 1024 * 1024) throw fail(413, 'Course image must be 3 MB or smaller.');
      if (!validImageBytes(bytes, contentType)) throw fail(400, 'The uploaded file is not a valid image.');
      const courseSnap = await col('lmsCourses').doc(courseId).get();
      if (!courseSnap.exists) throw fail(404, 'Save the course before uploading its thumbnail.');
      const root = suffix ? 'course-thumbnails-preview' : 'course-thumbnails';
      const path = root + '/' + courseId + '/' + fileName;
      const token = crypto.randomUUID();
      await admin.storage().bucket().file(path).save(bytes, {
        resumable: false,
        metadata: {
          contentType, cacheControl: 'public, max-age=3600',
          metadata: { firebaseStorageDownloadTokens: token }
        }
      });
      const bucketName = admin.storage().bucket().name;
      const url = 'https://firebasestorage.googleapis.com/v0/b/' + encodeURIComponent(bucketName) + '/o/' + encodeURIComponent(path) + '?alt=media&token=' + token;
      return response(event, 200, { ok: true, thumbnailUrl: url });
    }

    if (action === 'submit-payment') {
      await userFromEvent(event);
      throw fail(410, 'Course payments must use Razorpay. If you paid cash, request admin approval from your student dashboard.');
    }

    if (action === 'public-lessons') {
      // Public outline: titles, lengths and which lessons are free. Never includes video IDs or notes.
      const courseId = clean(body.courseId, 120);
      if (!courseId) throw fail(400, 'Choose a course.');
      const found = await findCourse(courseId);
      if (!found || publicCourse(found.id, found.data, found.source).status !== 'published') throw fail(404, 'Course not found.');
      const content = expandCourseClassOutline(found.data, await getContent(courseId));
      return response(event, 200, { ok: true, modules: content.map(m => ({
        id: m.id, title: m.title,
        lessons: m.lessons.map(l => ({ id: l.id, title: l.title, durationMinutes: l.durationMinutes, dayNumber: l.dayNumber, preview: l.preview && (l.hasVideo || l.hasAudio), hasVideo: l.hasVideo, hasAudio: l.hasAudio, mediaStatus: l.mediaStatus, videoUploadedAt: l.videoUploadedAt, audioUploadedAt: l.audioUploadedAt, locked: !(l.preview && (l.hasVideo || l.hasAudio)) }))
      })) });
    }

    if (action === 'lesson-list') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      if (!courseId) throw fail(400, 'Choose a course.');
      const isAdmin = isAdminUser(user);
      const activeEnrollment = isAdmin ? null : await hasActiveEnrollment(user.uid, courseId);
      const hasAccess = isAdmin || Boolean(activeEnrollment);
      const session = isAdmin ? null : await contentSessionRecord(user, event, courseId);
      if (session) await enforceContentRateLimit(user, 'lesson-list', 30);
      const course = await findCourse(courseId);
      if (!course) throw fail(404, 'Course not found.');
      const content = expandCourseClassOutline(course.data, await getContent(courseId));
      const progress = activeEnrollment ? await col('studentProgress').where('enrollmentId', '==', activeEnrollment.id).get() : { docs: [] };
      const completed = new Set(progress.docs.filter(p => p.data().completed === true).map(p => p.data().lessonId));
      const modules = content.map(m => Object.assign({}, m, { lessons: m.lessons.map(l => {
        const hasMedia = l.hasVideo || l.hasAudio;
        const effectivePreview = l.preview && hasMedia;
        const locked = !hasAccess && !effectivePreview;
        const lesson = Object.assign({}, l, { preview: effectivePreview, mediaPending: !hasMedia, locked, completed: completed.has(l.id) });
        if (!hasAccess) { lesson.notes = ''; lesson.assignment = ''; lesson.resourceUrl = ''; lesson.hasPdfMaterials = false; lesson.pdfFiles = []; }
        return lesson;
      }) }));
      return response(event, 200, {
        ok: true, enrolled: hasAccess,
        watermark: session ? watermarkPayload(session) : null,
        lastLessonId: activeEnrollment ? String(activeEnrollment.data.lastLessonId || '') : '',
        course: publicCourse(course.id, course.data, course.source), modules
      });
    }

    if (action === 'lesson-playback') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      const moduleId = clean(body.moduleId, 120);
      const lessonId = clean(body.lessonId, 120);
      if (!courseId || !moduleId || !lessonId) throw fail(400, 'Choose a course lesson.');
      const isAdmin = isAdminUser(user);
      const lessonSnap = await col('lmsCourseContent').doc(courseId).collection('modules').doc(moduleId).collection('lessons').doc(lessonId).get();
      if (!lessonSnap.exists || lessonSnap.data().published === false) throw fail(404, 'Published lesson not found.');
      const lesson = lessonSnap.data();
      // Free demo lessons are open to any signed-in, verified student; everything else needs an active enrollment.
      if (!isAdmin && lesson.preview !== true && !await hasActiveEnrollment(user.uid, courseId)) {
        await logContentSecurityEvent(user, 'lesson-playback-denied', courseId, '', { outcome: 'denied', resourceType: 'lesson', resourceId: lessonId });
        throw fail(403, 'Enroll in this course to unlock this lesson.');
      }
      const session = isAdmin ? null : await contentSessionRecord(user, event, courseId);
      if (session) await enforceContentRateLimit(user, 'lesson-playback', 40);
      if (session) await logContentSecurityEvent(user, 'lesson-playback-authorized', courseId, session.id, { resourceType: 'lesson', resourceId: lessonId });
      if (lesson.audioPath && lesson.videoProvider === 'firebase-audio') {
        const path = clean(lesson.audioPath, 500);
        const prefix = materialsRoot + '/' + courseId + '/audio/';
        const fileName = path.startsWith(prefix) ? path.slice(prefix.length) : '';
        const audioTypes = new Set(['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/aac', 'audio/x-m4a']);
        if (!fileName || fileName.includes('/') || fileName.includes('\\') || path.includes('..') || !/\.(mp3|m4a|wav|ogg|aac)$/i.test(fileName)) {
          throw fail(409, 'This audio lesson has an invalid storage location. Ask the admin to upload it again.');
        }
        const file = admin.storage().bucket().file(path);
        const [exists] = await file.exists();
        if (!exists) throw fail(404, 'This audio lesson is not available yet. Please contact the instructor.');
        const [metadata] = await file.getMetadata();
        const contentType = String(metadata.contentType || '').toLowerCase();
        if (!audioTypes.has(contentType) || Number(metadata.size || 0) < 1 || Number(metadata.size || 0) > 50 * 1024 * 1024) {
          throw fail(409, 'This audio file did not pass the storage checks. Ask the admin to upload it again.');
        }
        const safeName = fileName.replace(/[^\w.\- ]/g, '_');
        const [playbackUrl] = await file.getSignedUrl({
          action: 'read', expires: Date.now() + 20 * 60 * 1000,
          responseDisposition: 'inline; filename="' + safeName + '"',
          responseType: contentType
        });
        return response(event, 200, {
          ok: true, provider: 'firebase-audio', watermark: session ? watermarkPayload(session) : null,
          playbackUrl, contentType, expiresInSeconds: 20 * 60
        });
      }
      if (lesson.videoProvider === 'youtube' && YT_ID.test(String(lesson.youtubeId || ''))) {
        // Unlisted YouTube video: the ID is released only after login + enrollment (or free-demo) checks.
        return response(event, 200, {
          ok: true, provider: 'youtube',
          watermark: session ? watermarkPayload(session) : null,
          playbackUrl: 'https://www.youtube-nocookie.com/embed/' + lesson.youtubeId + '?rel=0&modestbranding=1&playsinline=1'
        });
      }
      const videoUid = clean(lesson.videoUid, 80);
      if (!videoUid || lesson.videoProvider !== 'cloudflare-stream') throw fail(409, 'This lesson must be re-uploaded to secure video hosting before it can play.');
      const video = await streamApi('/' + encodeURIComponent(videoUid));
      if (video.requireSignedURLs !== true) throw fail(503, 'This video is not protected by signed playback. Ask the admin to re-upload it.');
      if (video.readyToStream !== true) throw fail(409, 'This lesson is still being prepared. Please try again in a minute.');
      const tokenResult = await streamApi('/' + encodeURIComponent(videoUid) + '/token', {
        method: 'POST',
        body: {
          exp: Math.floor(Date.now() / 1000) + Math.max(20 * 60, Math.min(4 * 60 * 60, (Number(lesson.durationMinutes || 30) + 15) * 60)),
          downloadable: false
        }
      });
      const token = clean(tokenResult.token, 4096);
      if (!token) throw fail(502, 'Secure video provider did not return a playback token.');
      const { customerHost } = streamConfig();
      return response(event, 200, {
        ok: true,
        watermark: session ? watermarkPayload(session) : null,
        playbackUrl: 'https://' + customerHost + '/' + encodeURIComponent(token) + '/iframe'
      });
    }

    if (action === 'track-lesson') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      const lessonId = clean(body.lessonId, 120);
      const enrollment = await hasActiveEnrollment(user.uid, courseId);
      if (!enrollment) throw fail(403, 'An active enrollment is required.');
      const modules = await col('lmsCourseContent').doc(courseId).collection('modules').get();
      let exists = false;
      for (const moduleDoc of modules.docs) {
        const snap = await moduleDoc.ref.collection('lessons').doc(lessonId).get();
        if (snap.exists && snap.data().published !== false) { exists = true; break; }
      }
      if (!exists) throw fail(404, 'Lesson not found.');
      await col('enrollments').doc(enrollment.id).set({ lastLessonId: lessonId, updatedAt: now() }, { merge: true });
      return response(event, 200, { ok: true });
    }

    if (action === 'mark-progress') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      const lessonId = clean(body.lessonId, 120);
      if (!courseId || !lessonId) throw fail(400, 'Choose a lesson.');
      const enrollment = await hasActiveEnrollment(user.uid, courseId);
      if (!enrollment) throw fail(403, 'An active enrollment is required.');
      const modules = await col('lmsCourseContent').doc(courseId).collection('modules').get();
      let lessonRef = null;
      for (const moduleDoc of modules.docs) {
        const candidate = moduleDoc.ref.collection('lessons').doc(lessonId);
        const lessonSnap = await candidate.get();
        if (lessonSnap.exists) { lessonRef = candidate; break; }
      }
      if (!lessonRef) throw fail(404, 'Lesson not found.');
      const progressId = crypto.createHash('sha256').update(user.uid + ':' + courseId + ':' + lessonId).digest('hex').slice(0, 40);
      const progressRef = col('studentProgress').doc(progressId);
      const enrollmentRef = col('enrollments').doc(enrollment.id);
      await db().runTransaction(async tx => {
        const [progressSnap, enrollmentSnap] = await Promise.all([tx.get(progressRef), tx.get(enrollmentRef)]);
        if (!enrollmentSnap.exists || enrollmentSnap.data().status !== 'active') throw fail(403, 'Your enrollment is no longer active.');
        const accessEnd = enrollmentSnap.data().accessEndsAt && typeof enrollmentSnap.data().accessEndsAt.toMillis === 'function' ? enrollmentSnap.data().accessEndsAt.toMillis() : Number(enrollmentSnap.data().accessEndsAt || 0);
        if (accessEnd && accessEnd <= Date.now()) throw fail(403, 'Your course content access period has ended.');
        if (!progressSnap.exists || progressSnap.data().completed !== true) {
          tx.set(progressRef, {
            uid: user.uid, courseId, enrollmentId: enrollment.id, lessonId,
            completed: true, completedAt: now(), updatedAt: now()
          }, { merge: true });
          tx.update(enrollmentRef, {
            completedLessons: admin.firestore.FieldValue.increment(1),
            lastLessonId: lessonId, updatedAt: now()
          });
        } else {
          tx.update(enrollmentRef, { lastLessonId: lessonId, updatedAt: now() });
        }
      });
      return response(event, 200, { ok: true });
    }

    if (action === 'admin-dashboard') {
      await requireAdmin(event);
      return response(event, 200, Object.assign({ ok: true }, await adminDashboard()));
    }

    if (action === 'sync-recorded-course-benefits') {
      const actor = await requireAdmin(event);
      const activeEnrollments = await col('enrollments').where('status', '==', 'active').limit(500).get();
      let considered = 0, granted = 0, skipped = 0;
      for (const enrollmentDoc of activeEnrollments.docs) {
        const enrollment = enrollmentDoc.data();
        if (!['paid', 'not_required'].includes(enrollment.paymentStatus)) { skipped++; continue; }
        const accessEnd = enrollment.accessEndsAt && typeof enrollment.accessEndsAt.toMillis === 'function' ? enrollment.accessEndsAt.toMillis() : Number(enrollment.accessEndsAt || 0);
        if (accessEnd && accessEnd <= Date.now()) { skipped++; continue; }
        const found = await findCourse(clean(enrollment.courseId, 120));
        if (!found) { skipped++; continue; }
        const course = publicCourse(found.id, found.data, found.source);
        if (course.courseMode !== 'recorded' || !course.courseTier) { skipped++; continue; }
        considered++;
        const courseBenefits = enrollment.courseBenefitSnapshot || course.benefits;
        const refs = recordedBenefitRefs(enrollment.uid, enrollmentDoc.id);
        let newlyGranted = false;
        await db().runTransaction(async tx => {
          const [freshEnrollment, balanceSnap, grantSnap] = await Promise.all([tx.get(enrollmentDoc.ref), tx.get(refs.balance), tx.get(refs.grant)]);
          if (!freshEnrollment.exists || freshEnrollment.data().status !== 'active' || !['paid', 'not_required'].includes(freshEnrollment.data().paymentStatus)) return;
          if (grantSnap.exists) return;
          const benefitPatch = grantCourseBenefits(tx, enrollment.uid, enrollmentDoc.id, courseBenefits, balanceSnap, grantSnap);
          if (!Object.keys(benefitPatch).length) return;
          tx.update(enrollmentDoc.ref, {
            courseMode: 'recorded', courseTier: course.courseTier, curriculumDays: course.curriculumDays,
            courseBenefitSnapshot: courseBenefits, ...benefitPatch, updatedAt: now()
          });
          newlyGranted = true;
        });
        if (newlyGranted) granted++; else skipped++;
      }
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'sync-recorded-course-benefits', considered, granted, skipped, createdAt: now() });
      return response(event, 200, { ok: true, considered, granted, skipped });
    }

    if (action === 'import-legacy-courses') {
      const actor = await requireAdmin(event);
      const legacy = await db().collection('courses').get();
      let imported = 0;
      let skipped = 0;
      for (const document of legacy.docs) {
        const ref = col('lmsCourses').doc(document.id);
        const oldCourse = document.data();
        const inferred = publicCourse(document.id, oldCourse, 'legacy');
        const recordedDefaults = inferred.courseMode === 'recorded' && inferred.courseTier ? {
          courseMode: inferred.courseMode, courseTier: inferred.courseTier,
          curriculumDays: inferred.curriculumDays || 30,
          ...(inferred.courseTier === 'basic' && !oldCourse.benefits ? { benefits: { audioBonusMinutes: 30, roomHostLimit: 0, groupQaCount: 0 } } : {})
        } : {};
        const amount = parseMoneyPaise(oldCourse);
        const created = await db().runTransaction(async tx => {
          const existing = await tx.get(ref);
          if (existing.exists) return false;
          tx.create(ref, Object.assign({}, oldCourse, recordedDefaults, {
            title: clean(oldCourse.title || oldCourse.name, 140),
            pricePaise: amount,
            originalPricePaise: amount,
            status: oldCourse.archived === true ? 'archived' : 'draft',
            importedFrom: 'courses',
            legacyCourseId: document.id,
            updatedAt: now(),
            createdAt: oldCourse.createdAt || now()
          }));
          return true;
        });
        if (created) imported += 1;
        else skipped += 1;
      }
      await col('adminLogs').add({
        actorUid: actor.uid, actorEmail: actor.email, action: 'import-legacy-courses',
        imported, skipped, total: legacy.size, createdAt: now()
      });
      return response(event, 200, { ok: true, imported, skipped, total: legacy.size });
    }

    if (action === 'save-course') {
      const actor = await requireAdmin(event);
      const title = clean(body.title, 140);
      const description = clean(body.description, 1600);
      const pricePaise = Math.round(Number(body.pricePaise));
      const originalPricePaise = Math.round(Number(body.originalPricePaise || body.pricePaise));
      const googlePlayProductId = clean(body.googlePlayProductId, 100);
      if (title.length < 3 || description.length < 10 || !Number.isFinite(pricePaise) || pricePaise < 0 || !Number.isFinite(originalPricePaise) || originalPricePaise < pricePaise) {
        throw fail(400, 'Enter a course title, description and valid prices.');
      }
      if (googlePlayProductId && !/^[A-Za-z0-9._-]{1,100}$/.test(googlePlayProductId)) throw fail(400, 'Google Play product ID may contain only letters, numbers, dots, underscores and hyphens.');
      const explicitCourseId = slug(body.courseId);
      const baseCourseId = explicitCourseId || slug(title) || ('course-' + crypto.randomBytes(8).toString('hex'));
      let courseId = baseCourseId;
      let old;
      if (explicitCourseId) {
        const ref = col('lmsCourses').doc(courseId);
        const [existingLms, existingLegacy] = await Promise.all([
          ref.get(), db().collection('courses').doc(courseId).get()
        ]);
        if (!existingLms.exists && existingLegacy.exists) {
          throw fail(409, 'Import this older course into LMS drafts before editing it.');
        }
        old = existingLms;
      } else {
        for (let suffixNumber = 2; suffixNumber < 1000; suffixNumber += 1) {
          const [existingLms, existingLegacy] = await Promise.all([
            col('lmsCourses').doc(courseId).get(),
            db().collection('courses').doc(courseId).get()
          ]);
          if (!existingLms.exists && !existingLegacy.exists) {
            old = existingLms;
            break;
          }
          const suffix = '-' + suffixNumber;
          courseId = baseCourseId.slice(0, 72 - suffix.length) + suffix;
        }
        if (!old) throw fail(409, 'Could not find an unused course ID. Enter a unique ID and try again.');
      }
      const ref = col('lmsCourses').doc(courseId);
      if (googlePlayProductId) {
        const duplicateProducts = await col('lmsCourses').where('googlePlayProductId', '==', googlePlayProductId).limit(5).get();
        if (duplicateProducts.docs.some(doc => doc.id !== courseId)) throw fail(409, 'That Google Play product ID is already assigned to another course. Use a unique one-time product ID for each course.');
      }
      const savedMode = ['recorded', 'online', 'offline'].includes(clean(body.courseMode, 20).toLowerCase()) ? clean(body.courseMode, 20).toLowerCase() : '';
      const savedTier = ['basic', 'intermediate', 'advanced'].includes(clean(body.courseTier, 20).toLowerCase()) ? clean(body.courseTier, 20).toLowerCase() : '';
      const tierInTitle = ['basic', 'intermediate', 'advanced'].find(tier =>
        new RegExp('\\b' + tier + '\\s+english\\b', 'i').test(title)
        || new RegExp('\\benglish\\b.{0,24}\\b' + tier + '\\b', 'i').test(title)) || '';
      const savedLevel = savedMode === 'recorded' && savedTier
        ? savedTier.charAt(0).toUpperCase() + savedTier.slice(1)
        : tierInTitle ? tierInTitle.charAt(0).toUpperCase() + tierInTitle.slice(1) : clean(body.level || 'Beginner', 40);
      const previousInstructorVideoUid = old && old.exists ? clean(old.data().instructorVideoUid, 80) : '';
      const instructorVideoUid = clean(body.instructorVideoUid || previousInstructorVideoUid, 80);
      let instructorVideoUploadRef = null;
      if (instructorVideoUid && !/^[a-f0-9]{24,64}$/i.test(instructorVideoUid)) throw fail(400, 'Upload a valid instructor introduction video.');
      if (instructorVideoUid && instructorVideoUid !== previousInstructorVideoUid) {
        instructorVideoUploadRef = col('lmsVideoUploads').doc(instructorVideoUid);
        const uploadSnap = await instructorVideoUploadRef.get();
        const upload = uploadSnap.exists ? uploadSnap.data() : null;
        if (!upload || upload.creatorUid !== actor.uid || upload.purpose !== 'course-instructor'
          || upload.consumedAt || Date.parse(upload.expiresAt || '') < Date.now()) {
          throw fail(403, 'The instructor video upload expired or is not linked to this admin session. Upload it again.');
        }
      }
      const data = {
        title, name: title, description,
        shortDescription: clean(body.shortDescription || description, 260),
        category: clean(body.category || 'Spoken English', 80),
        programSectionId: slug(body.programSectionId || inferredProgramSectionId({ title, category: body.category })),
        courseMode: savedMode,
        courseTier: savedTier,
        level: savedLevel,
        language: clean(body.language || 'English', 60),
        duration: clean(body.duration, 80),
        curriculumDays: Math.max(0, Math.min(30, Math.round(Number(body.curriculumDays || 0)))),
        classCount: Math.max(1, Math.min(30, Math.round(Number(body.classCount || body.curriculumDays || 30)))),
        accessValidityDays: Math.max(0, Math.min(3650, Math.round(Number(body.accessValidityDays || 0)))),
        thumbnailFocalX: Math.max(0, Math.min(100, Math.round(Number(body.thumbnailFocalX ?? 50)))),
        thumbnailFocalY: Math.max(0, Math.min(100, Math.round(Number(body.thumbnailFocalY ?? 50)))),
        thumbnailFit: body.thumbnailFit === 'cover' ? 'cover' : 'contain',
        benefits: {
          audioBonusMinutes: Math.max(0, Math.min(600, Math.round(Number(body.benefits?.audioBonusMinutes || 0)))),
          roomHostLimit: Math.max(0, Math.min(30, Math.round(Number(body.benefits?.roomHostLimit || 0)))),
          groupQaCount: Math.max(0, Math.min(10, Math.round(Number(body.benefits?.groupQaCount || 0))))
        },
        groupQaSessions: Array.isArray(body.groupQaSessions) ? body.groupQaSessions.slice(0, 10).map(session => {
          const date = clean(session.date, 40), teacher = clean(session.teacher, 100);
          const sessionId = slug(session.sessionId || date + '-' + teacher);
          const previous = old && old.exists ? (old.data().groupQaSessions || []).find(item => slug(item.sessionId || clean(item.date, 40) + '-' + clean(item.teacher, 100)) === sessionId) : null;
          return {
            sessionId, date, teacher,
            capacity: Math.max(0, Math.min(100, Math.round(Number(session.capacity || 0)))),
            bookedCount: Number(previous?.bookedCount || 0), bookingUrl: clean(session.bookingUrl, 700)
          };
        }) : [],
        startDate: clean(body.startDate, 24),
        endDate: clean(body.endDate, 24),
        enrollmentDeadline: clean(body.enrollmentDeadline, 24),
        instructorName: clean(body.instructorName || 'Englishmates', 100),
        instructorPhoto: clean(body.instructorPhoto, 500),
        instructorVideoUid,
        instructorVideoWidth: Math.max(0, Math.min(7680, Math.round(Number(body.instructorVideoWidth || (old && old.exists ? old.data().instructorVideoWidth : 0))))),
        instructorVideoHeight: Math.max(0, Math.min(7680, Math.round(Number(body.instructorVideoHeight || (old && old.exists ? old.data().instructorVideoHeight : 0))))),
        thumbnailUrl: clean(body.thumbnailUrl || (old && old.exists ? old.data().thumbnailUrl || old.data().bannerUrl : ''), 700),
        pricePaise, originalPricePaise, googlePlayProductId,
        fee: '₹' + (pricePaise / 100).toLocaleString('en-IN'),
        features: Array.isArray(body.features) ? body.features.map(x => clean(x, 160)).slice(0, 20) : [],
        outcomes: Array.isArray(body.outcomes) ? body.outcomes.map(x => clean(x, 200)).slice(0, 20) : [],
        syllabus: Array.isArray(body.syllabus) ? body.syllabus.map(x => clean(x, 240)).slice(0, 30) : [],
        requirements: clean(body.requirements, 800),
        faqs: Array.isArray(body.faqs) ? body.faqs.slice(0, 12).map(x => ({ question: clean(x.question, 180), answer: clean(x.answer, 600) })) : [],
        demoVideoId: clean(body.demoVideoId, 20),
        popularity: Math.max(0, Number(body.popularity || 0)),
        status: body.status === 'published' ? 'published' : 'draft',
        order: Math.max(1, Number(body.order || 999)),
        updatedAt: now()
      };
      const sectionExists = (await listCourseSections(true)).some(section => section.id === data.programSectionId);
      if (!sectionExists) throw fail(400, 'Choose an existing course section. Add a new one in Course sections first.');
      if (old && old.exists) {
        const previous = publicCourse(courseId, old.data(), 'lms');
        if (previous.courseMode === 'recorded' && previous.courseTier
          && (data.courseMode !== 'recorded' || data.courseTier !== previous.courseTier)) {
          throw fail(409, 'This course already uses the ' + previous.courseTier + ' tier. Keep its tier unchanged to preserve existing course access. Other courses may use the same tier.');
        }
      }
      if (data.courseMode === 'recorded') {
        data.curriculumDays = data.curriculumDays || 30;
        data.classCount = data.classCount || data.curriculumDays;
        if (!data.courseTier) throw fail(400, 'Choose Basic, Intermediate or Advanced for this recorded course.');
        if (data.status === 'published' && data.accessValidityDays < 1) throw fail(400, 'Set course access validity in days before publishing a recorded course.');
        if (data.groupQaSessions.some(session => !session.sessionId || !Number.isFinite(Date.parse(session.date)) || !session.teacher || !session.capacity || !(/^https:\/\//i.test(session.bookingUrl) || /^\/(?!\/)/.test(session.bookingUrl)))) throw fail(400, 'Each group Q&A needs a date, teacher, seat limit and secure booking URL.');
        if (data.groupQaSessions.some(session => session.bookedCount > session.capacity)) throw fail(409, 'A group Q&A session already has more reservations than the new capacity. Keep its capacity at or above the booked count.');
        if (data.status === 'published') {
          const content = await getContent(courseId);
          const lessons = content.flatMap(module => module.lessons);
          if (lessons.length > 30) throw fail(400, 'A 30-day recorded course can contain up to 30 published lessons.');
        }
      }
      if (!old.exists) data.createdAt = now();
      // Save the course, upload ownership and audit record together. A failed audit
      // write must not leave a successfully created course looking like a failure.
      const batch = db().batch();
      if (old.exists) batch.set(ref, data, { merge: true });
      else batch.create(ref, data);
      if (instructorVideoUploadRef) batch.set(instructorVideoUploadRef, { consumedAt: now(), courseId }, { merge: true });
      batch.create(col('adminLogs').doc(), { actorUid: actor.uid, actorEmail: actor.email, action: 'save-course', courseId, status: data.status, createdAt: now() });
      try { await batch.commit(); }
      catch (error) {
        if (error.code === 6 || error.code === 'already-exists') throw fail(409, 'A course with this ID was just created. Refresh the course list and edit it, or try again with a different ID.');
        throw error;
      }
      return response(event, 200, { ok: true, course: Object.assign({ id: courseId }, data), materialsRoot });
    }

    if (action === 'archive-course') {
      const actor = await requireAdmin(event);
      const courseId = clean(body.courseId, 120);
      if (!courseId) throw fail(400, 'Course ID is required.');
      await col('lmsCourses').doc(courseId).set({ status: 'archived', updatedAt: now() }, { merge: true });
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'archive-course', courseId, createdAt: now() });
      return response(event, 200, { ok: true });
    }

    if (action === 'create-recorded-outline') {
      const actor = await requireAdmin(event);
      const courseId = slug(body.courseId);
      const found = courseId ? await findCourse(courseId) : null;
      if (!found) throw fail(404, 'Choose a saved course first.');
      const course = found.data;
      const existing = await getContent(courseId, true);
      const maxSlots = courseClassCount(course, existing);
      const requestedCount = Number(body.count);
      if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > maxSlots) {
        throw fail(400, 'Choose between 1 and ' + maxSlots + ' lesson slots for this course.');
      }
      const existingByDay = new Map();
      for (const module of existing) for (const lesson of module.lessons) {
        if (lesson.dayNumber && !existingByDay.has(lesson.dayNumber)) existingByDay.set(lesson.dayNumber, { moduleId: module.id, lesson });
      }
      const root = col('lmsCourseContent').doc(courseId).collection('modules');
      const created = [], retained = [];
      const unnumbered = existing.flatMap(module => module.lessons.filter(lesson => !lesson.dayNumber).map(lesson => ({ moduleId: module.id, lesson })));
      for (let dayNumber = 1; dayNumber <= requestedCount; dayNumber++) {
        let already = existingByDay.get(dayNumber);
        if (!already && unnumbered.length) {
          already = unnumbered.shift();
          const moduleRef = root.doc(already.moduleId);
          await moduleRef.collection('lessons').doc(already.lesson.id).set({ dayNumber, updatedAt: now() }, { merge: true });
          already.lesson.dayNumber = dayNumber;
          existingByDay.set(dayNumber, already);
        }
        if (already) {
          retained.push(dayNumber);
          if (!already.lesson.hasVideo && !already.lesson.hasAudio) {
            await root.doc(already.moduleId).collection('lessons').doc(already.lesson.id).set({
              mediaStatus: 'awaiting_upload', published: true, preview: false, updatedAt: now()
            }, { merge: true });
          }
          continue;
        }
        const moduleId = 'day-' + dayNumber;
        const moduleRef = root.doc(moduleId);
        await moduleRef.set({ title: 'Day ' + dayNumber, order: dayNumber, updatedAt: now() }, { merge: true });
        const lessonId = 'lesson-slot-' + String(dayNumber).padStart(2, '0');
        await moduleRef.collection('lessons').doc(lessonId).set({
          title: 'Class ' + dayNumber,
          description: '',
          videoUid: null,
          youtubeId: null,
          videoProvider: null,
          audioPath: null,
          mediaStatus: 'awaiting_upload',
          durationMinutes: 0,
          dayNumber,
          order: dayNumber,
          preview: false,
          published: true,
          createdAt: now(),
          updatedAt: now()
        }, { merge: true });
        created.push(dayNumber);
      }
      const totals = await recountCourse(courseId);
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'create-recorded-outline', courseId, requestedCount, createdCount: created.length, createdAt: now() });
      return response(event, 200, { ok: true, requestedCount, created, retained, lectureCount: totals.lectureCount, maxSlots });
    }

    if (action === 'create-stream-upload') {
      const actor = await requireAdmin(event);
      const origins = streamAllowedOrigins();
      if (!origins.length) throw fail(503, 'Netlify must provide the site URL before secure video uploads can be enabled.');
      const purpose = body.purpose === 'course-instructor' ? 'course-instructor' : 'lesson';
      const minutes = Number(body.durationMinutes || 0);
      if (purpose === 'lesson' && (!Number.isFinite(minutes) || minutes < 1 || minutes > 180)) throw fail(400, 'Enter a lesson length from 1 to 180 minutes.');
      const created = await streamApi('/direct_upload', {
        method: 'POST',
        body: {
          maxDurationSeconds: purpose === 'course-instructor' ? 60 : Math.min(10800, Math.round(minutes * 60 + 120)),
          expiry: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
          requireSignedURLs: true,
          allowedOrigins: origins
        }
      });
      const uid = clean(created.uid, 80);
      const uploadURL = clean(created.uploadURL, 500);
      if (!/^[a-f0-9]{24,64}$/i.test(uid) || !uploadURL.startsWith('https://upload.videodelivery.net/')) {
        throw fail(502, 'Secure video provider returned an invalid upload session.');
      }
      await col('lmsVideoUploads').doc(uid).set({
        uid, creatorUid: actor.uid, purpose, allowedOrigins: origins,
        createdAt: now(), expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
      });
      return response(event, 200, { ok: true, uid, uploadURL });
    }

    if (action === 'save-lesson') {
      const actor = await requireAdmin(event);
      const courseId = clean(body.courseId, 120);
      const moduleTitle = clean(body.moduleTitle, 120) || 'Course videos';
      const title = clean(body.title, 180);
      const description = clean(body.description, 1200);
      const youtubeId = body.youtubeUrl || body.youtubeId ? youtubeIdFrom(body.youtubeUrl || body.youtubeId) : '';
      if ((body.youtubeUrl || body.youtubeId) && !youtubeId) throw fail(400, 'That is not a valid YouTube link.');
      const videoUid = youtubeId ? '' : clean(body.videoUid, 80);
      if (!courseId || moduleTitle.length < 2 || title.length < 2 || (!youtubeId && !/^[a-f0-9]{24,64}$/i.test(videoUid))) {
        throw fail(400, 'Add a YouTube link or upload a secure course video, then enter the course and lesson title.');
      }
      const courseSnap = await col('lmsCourses').doc(courseId).get();
      if (!courseSnap.exists) throw fail(404, 'Save or import this LMS course before adding lessons.');
      const pendingRef = youtubeId ? null : col('lmsVideoUploads').doc(videoUid);
      if (pendingRef) {
        const pendingSnap = await pendingRef.get();
        const pending = pendingSnap.exists ? pendingSnap.data() : null;
        if (!pending || pending.creatorUid !== actor.uid || pending.purpose === 'course-instructor' || pending.consumedAt || Date.parse(pending.expiresAt || '') < Date.now()) {
          throw fail(403, 'This secure upload expired or was not created by your admin session. Upload the video again.');
        }
      }
      const course = courseSnap.data();
      const requestedDay = Number(body.dayNumber || 0);
      if (requestedDay && (!Number.isInteger(requestedDay) || requestedDay < 1 || requestedDay > 30)) throw fail(400, 'Class number must be from 1 to 30.');
      const savedModules = await getContent(courseId, true);
      const courseDays = courseClassCount(course, savedModules);
      const expanded = expandCourseClassOutline(course, savedModules);
      const occupied = new Set(expanded.flatMap(module => module.lessons)
        .filter(lesson => lesson.hasVideo || lesson.hasAudio).map(lesson => Number(lesson.dayNumber)));
      const dayNumber = requestedDay || Array.from({ length: courseDays }, (_, index) => index + 1).find(day => !occupied.has(day)) || 0;
      if (!dayNumber) throw fail(409, 'Every class slot already has a recording. Choose a class number to replace one.');
      if (dayNumber > courseDays) throw fail(400, 'This class number is beyond the course outline.');
      const existingSlot = await findCourseLessonForDay(courseId, dayNumber, course);
      const moduleId = existingSlot?.moduleId || 'day-' + dayNumber;
      const moduleRef = col('lmsCourseContent').doc(courseId).collection('modules').doc(moduleId);
      const moduleSnap = await moduleRef.get();
      const effectiveModuleTitle = moduleSnap.exists ? clean(moduleSnap.data()?.title, 120) || 'Class ' + dayNumber : 'Class ' + dayNumber;
      await moduleRef.set({ title: effectiveModuleTitle, order: Math.max(1, Number(body.moduleOrder || dayNumber || 1)), updatedAt: now() }, { merge: true });
      let lessonOrder = existingSlot ? Number(existingSlot.lesson.order || dayNumber || 1) : Math.round(Number(body.order || dayNumber));
      if (!Number.isFinite(lessonOrder) || lessonOrder < 1) {
        const existing = await moduleRef.collection('lessons').get();
        lessonOrder = existing.docs.reduce((max, d) => Math.max(max, Number(d.data().order || 0)), 0) + 1;
      }
      const lessonId = existingSlot?.lessonId || 'lesson-slot-' + String(dayNumber).padStart(2, '0');
      const lessonRef = moduleRef.collection('lessons').doc(lessonId);
      const existingLessonSnap = await lessonRef.get();
      const previousLesson = existingLessonSnap.exists ? existingLessonSnap.data() : {};
      const videoChanged = !existingLessonSnap.exists
        || String(previousLesson.videoUid || '') !== videoUid
        || String(previousLesson.youtubeId || '') !== youtubeId
        || String(previousLesson.videoProvider || '') !== (youtubeId ? 'youtube' : 'cloudflare-stream');
      const videoUploadedAt = videoChanged ? now() : (previousLesson.videoUploadedAt || previousLesson.createdAt || null);
      const previousAudioPath = clean(previousLesson.audioPath, 500);
      await lessonRef.set({
        title, description,
        videoUid: youtubeId ? null : videoUid,
        videoProvider: youtubeId ? 'youtube' : 'cloudflare-stream',
        youtubeId: youtubeId || null,
        audioPath: null, audioContentType: null, audioSize: 0, mediaStatus: 'ready',
        durationMinutes: youtubeId
          ? Math.max(0, Math.min(180, Math.round(Number(body.durationMinutes || 0))))
          : Math.max(1, Math.min(180, Number(body.durationMinutes || 1))),
        dayNumber,
        order: lessonOrder,
        preview: body.preview === true, published: body.published !== false,
        notes: clean(body.notes, 3000), resourceUrl: clean(body.resourceUrl, 700), assignment: clean(body.assignment, 1600),
        videoUploadedAt, createdAt: previousLesson.createdAt || now(), updatedAt: now()
      }, { merge: true });
      if (previousAudioPath && previousAudioPath.startsWith(materialsRoot + '/' + courseId + '/audio/')) await admin.storage().bucket().file(previousAudioPath).delete().catch(() => {});
      if (pendingRef) await pendingRef.delete();
      const { lectureCount } = await recountCourse(courseId);
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'save-lesson', courseId, moduleId, lessonId, videoProvider: youtubeId ? 'youtube' : 'cloudflare-stream', published: body.published !== false, createdAt: now() });
      return response(event, 200, { ok: true, moduleId, lessonId, order: lessonOrder, lectureCount });
    }
    if (action === 'save-audio-lesson') {
      const actor = await requireAdmin(event);
      const courseId = slug(body.courseId);
      const title = clean(body.title, 180);
      const audioPath = clean(body.audioPath, 500);
      const durationMinutes = Math.round(Number(body.durationMinutes || 0));
      const dayNumber = Math.round(Number(body.dayNumber || 0));
      const requestedLessonId = slug(body.lessonId);
      if (!courseId || title.length < 2) throw fail(400, 'Choose a course and enter a title for this audio class.');
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 30) throw fail(400, 'Choose a course day from 1 to 30.');
      if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 180) throw fail(400, 'Audio classes must be 1 to 180 minutes long.');
      const courseRef = col('lmsCourses').doc(courseId);
      const courseSnap = await courseRef.get();
      if (!courseSnap.exists) throw fail(404, 'Save the course before adding audio classes.');
      const course = courseSnap.data();
      if (String(course.courseMode || '').toLowerCase() !== 'recorded') throw fail(400, 'Audio lessons can only be added to a recorded course.');
      if (dayNumber > courseClassCount(course, await getContent(courseId, true))) throw fail(400, 'The class number is beyond this course outline.');
      const prefix = materialsRoot + '/' + courseId + '/audio/';
      const fileName = audioPath.startsWith(prefix) ? audioPath.slice(prefix.length) : '';
      if (!fileName || fileName.includes('/') || fileName.includes('\\') || audioPath.includes('..') || !/\.(mp3|m4a|wav|ogg|aac)$/i.test(fileName)) {
        throw fail(400, 'Choose an audio file uploaded for this course.');
      }
      const file = admin.storage().bucket().file(audioPath);
      const [exists] = await file.exists();
      if (!exists) throw fail(400, 'The audio upload was not found. Upload it again.');
      const [metadata] = await file.getMetadata();
      const allowedTypes = new Set(['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/aac', 'audio/x-m4a']);
      const contentType = String(metadata.contentType || '').toLowerCase();
      const size = Number(metadata.size || 0);
      if (!allowedTypes.has(contentType) || size < 1 || size > 50 * 1024 * 1024) throw fail(413, 'Choose an MP3, M4A, WAV, OGG or AAC audio file up to 50 MB.');
      const moduleTitle = 'Day ' + dayNumber;
      const recordedSlot = await findCourseLessonForDay(courseId, dayNumber, course);
      const moduleId = recordedSlot?.moduleId || 'day-' + dayNumber;
      const moduleRef = col('lmsCourseContent').doc(courseId).collection('modules').doc(moduleId);
      const lessonsRef = moduleRef.collection('lessons');
      const allModules = await col('lmsCourseContent').doc(courseId).collection('modules').get();
      let lessonCount = 0;
      for (const moduleDoc of allModules.docs) lessonCount += (await moduleDoc.ref.collection('lessons').get()).size;
      const lessonId = recordedSlot?.lessonId || requestedLessonId || ('lesson-slot-' + String(dayNumber).padStart(2, '0'));
      const lessonRef = lessonsRef.doc(lessonId);
      const previousSnap = await lessonRef.get();
      if (!previousSnap.exists && lessonCount >= 30) throw fail(400, 'This recorded course can contain up to 30 lessons.');
      const previous = previousSnap.exists ? previousSnap.data() : {};
      const previousPath = clean(previous.audioPath, 500);
      const existing = await lessonsRef.get();
      const order = previousSnap.exists ? Number(previous.order || 1) : existing.docs.reduce((max, doc) => Math.max(max, Number(doc.data().order || 0)), 0) + 1;
      await moduleRef.set({ title: moduleTitle, order: Math.min(dayNumber, courseClassCount(course, await getContent(courseId, true))), updatedAt: now() }, { merge: true });
      await lessonRef.set({
        title, description: clean(body.description, 1200), videoUid: null, youtubeId: null,
        videoProvider: 'firebase-audio', audioPath, audioContentType: contentType, audioSize: size, mediaStatus: 'ready',
        durationMinutes, dayNumber, order, preview: body.preview === true, published: true,
        audioUploadedAt: now(), createdAt: previous.createdAt || now(), updatedAt: now()
      }, { merge: true });
      if (previousPath && previousPath !== audioPath && previousPath.startsWith(prefix)) await admin.storage().bucket().file(previousPath).delete().catch(() => {});
      const { lectureCount } = await recountCourse(courseId);
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'save-audio-lesson', courseId, moduleId, lessonId, fileSize: size, createdAt: now() });
      return response(event, 200, { ok: true, moduleId, lessonId, order, lectureCount });
    }
    if (action === 'save-course-files') {
      // Admin uploads the file straight to Firebase Storage from the browser, then records it here.
      const actor = await requireAdmin(event);
      const courseId = slug(body.courseId);
      if (!courseId) throw fail(400, 'Choose a course.');
      const ref = col('lmsCourses').doc(courseId);
      const courseSnap = await ref.get();
      if (!courseSnap.exists) throw fail(404, 'Save the course before adding files.');
      const current = (courseSnap.data().materials) || {};
      const next = Object.assign({}, current);
      const bucket = admin.storage().bucket();
      const toDelete = [];
      for (const kind of MATERIAL_KINDS) {
        if (!(kind in (body.files || {}))) continue;
        const incoming = body.files[kind];
        const incomingList = incoming === null ? [] : (Array.isArray(incoming) ? incoming : [incoming]);
        if (incomingList.length > 25) throw fail(400, 'A course can have up to 25 files in each materials section.');
        const normalized = [];
        const seenPaths = new Set();
        for (const entry of incomingList) {
          const path = clean(entry && entry.path, 300);
          const expectedPrefix = materialsRoot + '/' + courseId + '/' + kind + '/';
          const fileName = path.startsWith(expectedPrefix) ? path.slice(expectedPrefix.length) : '';
          const hasInvalidSegment = path.split('/').some(segment => !segment || segment === '.' || segment === '..');
          if (!fileName || fileName.includes('/') || fileName.includes('\\') || hasInvalidSegment) throw fail(400, 'Invalid course attachment location. Refresh the page and reselect the file.');
          if (seenPaths.has(path)) throw fail(400, 'The same file cannot be attached more than once.');
          seenPaths.add(path);
          const name = clean(entry && entry.name, 140) || 'file';
          const allowed = kind === 'pdf' ? /\.pdf$/i.test(name) : kind === 'vocabulary' ? /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|csv|zip)$/i.test(name) : /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|zip)$/i.test(name);
          if (!allowed) throw fail(400, kind === 'pdf' ? 'PDFs must use the .pdf file extension.' : kind === 'vocabulary' ? 'Use PDF, Office, CSV or ZIP files for vocabulary packs.' : 'This workbook file type is not supported.');
          const [exists] = await bucket.file(path).exists();
          if (!exists) throw fail(400, 'An uploaded file could not be found. Please upload it again.');
          const [meta] = await bucket.file(path).getMetadata();
          if (!validMaterialMetadata(kind, name, meta.contentType, meta.size)) throw fail(400, 'The uploaded file type or MIME type does not match its file name, or it exceeds the 25 MB limit. Remove it, choose a supported file, and upload it again.');
          const previous = materialEntries(current[kind]).find(file => file.path === path);
          const uploadedAt = materialUploadDate(previous || {}) || (previous ? null : new Date().toISOString());
          normalized.push({ path, name, size: Number(meta.size || 0), uploadedAt });
        }
        const retainedPaths = new Set(normalized.map(file => file.path));
        for (const previous of materialEntries(current[kind])) {
          if (!retainedPaths.has(previous.path)) toDelete.push(previous.path);
        }
        if (normalized.length) next[kind] = normalized;
        else delete next[kind];
      }
      await ref.set({ materials: next, updatedAt: now() }, { merge: true });
      await Promise.all([...new Set(toDelete)].map(p => bucket.file(p).delete().catch(() => {})));
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'save-course-files', courseId, createdAt: now() });
      return response(event, 200, { ok: true, materials: { workbook: materialMeta(next.workbook), pdf: materialMeta(next.pdf), vocabulary: materialMeta(next.vocabulary) } });
    }

    if (action === 'course-materials') {
      // Workbook / PDF: only for an enrolled student (or the admin). Links expire in 20 minutes.
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120);
      if (!courseId) throw fail(400, 'Choose a course.');
      const isAdmin = isAdminUser(user);
      const activeEnrollment = isAdmin ? null : await hasActiveEnrollment(user.uid, courseId);
      if (!isAdmin && !activeEnrollment) {
        await logContentSecurityEvent(user, 'course-materials-denied', courseId, '', { outcome: 'denied', resourceType: 'course-files' });
        throw fail(403, 'Enroll in this course to open its practice files.');
      }
      const session = isAdmin ? null : await contentSessionRecord(user, event, courseId);
      if (session) await enforceContentRateLimit(user, 'course-materials', 30);
      const found = await col('lmsCourses').doc(courseId).get();
      const materials = found.exists ? (found.data().materials || {}) : {};
      const bucket = admin.storage().bucket();
      const files = {};
      for (const kind of MATERIAL_KINDS) {
        const entries = materialEntries(materials[kind]);
        const results = [];
        for (const f of entries) {
          if (!String(f.path).startsWith(materialsRoot + '/' + courseId + '/' + kind + '/') || String(f.path).includes('..')) continue;
          const filename = String(f.name || kind).replace(/[^\w.\- ]/g, '_');
          const expires = Date.now() + 20 * 60 * 1000;
          const [url] = await bucket.file(f.path).getSignedUrl({
            action: 'read', expires, responseDisposition: 'inline; filename="' + filename + '"'
          });
          const [downloadUrl] = await bucket.file(f.path).getSignedUrl({
            action: 'read', expires, responseDisposition: 'attachment; filename="' + filename + '"'
          });
          results.push({ name: f.name, size: f.size, uploadedAt: materialUploadDate(f), url, downloadUrl });
        }
        if (results.length) files[kind] = results;
      }
      if (session) await logContentSecurityEvent(user, 'course-materials-authorized', courseId, session.id, { resourceType: 'course-files' });
      return response(event, 200, { ok: true, watermark: session ? watermarkPayload(session) : null, files });
    }

    if (action === 'admin-lessons') {
      await requireAdmin(event);
      const courseId = clean(body.courseId, 120);
      if (!courseId) throw fail(400, 'Choose a course.');
      const found = await findCourse(courseId);
      if (!found) throw fail(404, 'Course not found.');
      const modules = expandCourseClassOutline(found.data, await getContent(courseId, true));
      for (const module of modules) {
        for (const lesson of module.lessons) {
          const snap = await col('lmsCourseContent').doc(courseId).collection('modules').doc(module.id).collection('lessons').doc(lesson.id).get();
          lesson.pdfMaterials = snap.exists ? materialEntries(snap.data().pdfMaterials).filter(file =>
            String(file.path || '').startsWith(materialsRoot + '/' + courseId + '/pdf/') && !String(file.path || '').includes('..')
          ).map(file => ({ path: clean(file.path, 500), name: clean(file.name, 140), size: Math.max(0, Number(file.size) || 0) })) : [];
        }
      }
      return response(event, 200, { ok: true, courseId, storageCourseId: slug(courseId), materialsRoot, modules });
    }

    if (action === 'save-lesson-materials') {
      const actor = await requireAdmin(event);
      const courseId = slug(body.courseId);
      const moduleId = slug(body.moduleId);
      const lessonId = slug(body.lessonId);
      const prefix = materialsRoot + '/' + courseId + '/pdf/lesson-' + moduleId + '-' + lessonId + '-';
      const lessonRef = col('lmsCourseContent').doc(courseId).collection('modules').doc(moduleId).collection('lessons').doc(lessonId);
      let lessonSnap = await lessonRef.get();
      if (!courseId || !moduleId || !lessonId) throw fail(400, 'Choose a class first.');
      if (!lessonSnap.exists) {
        const courseFound = await findCourse(courseId);
        const lessonMatch = /^lesson-slot-(\d{2})$/.exec(lessonId);
        const moduleMatch = /^day-(\d{1,2})$/.exec(moduleId);
        const dayNumber = lessonMatch ? Number(lessonMatch[1]) : moduleMatch ? Number(moduleMatch[1]) : 0;
        const maxSlots = courseFound ? courseClassCount(courseFound.data, await getContent(courseId, true)) : 0;
        if (!courseFound || !dayNumber || dayNumber > maxSlots || moduleId !== 'day-' + dayNumber || lessonId !== 'lesson-slot-' + String(dayNumber).padStart(2, '0')) {
          throw fail(404, 'Save the course outline before adding its PDF or workbook.');
        }
        const moduleRef = col('lmsCourseContent').doc(courseId).collection('modules').doc(moduleId);
        await moduleRef.set({ title: 'Class ' + dayNumber, order: dayNumber, updatedAt: now() }, { merge: true });
        await lessonRef.set({ title: 'Class ' + dayNumber, dayNumber, order: dayNumber, mediaStatus: 'awaiting_upload', published: true, preview: false, createdAt: now(), updatedAt: now() }, { merge: true });
        lessonSnap = await lessonRef.get();
      }
      const incoming = Array.isArray(body.files) ? body.files : [];
      if (incoming.length > 25) throw fail(400, 'A lesson can have up to 25 PDFs or workbooks.');
      const bucket = admin.storage().bucket(), normalized = [], seen = new Set();
      for (const entry of incoming) {
        const path = clean(entry && entry.path, 500), name = clean(entry && entry.name, 140) || 'workbook.pdf';
        if (!path.startsWith(prefix) || path.includes('..') || !/\.pdf$/i.test(name) || !/\.pdf$/i.test(path) || seen.has(path)) throw fail(400, 'Choose PDF files assigned to this lesson only.');
        seen.add(path);
        const file = bucket.file(path), [exists] = await file.exists();
        if (!exists) throw fail(400, 'An uploaded lesson PDF could not be found. Upload it again.');
        const [meta] = await file.getMetadata();
        if (String(meta.contentType || '').toLowerCase() !== 'application/pdf') throw fail(400, 'Lesson attachments must be PDF files.');
        if (Number(meta.size || 0) < 1 || Number(meta.size || 0) > MATERIAL_MAX_BYTES) throw fail(413, 'Each lesson PDF must be 25 MB or smaller.');
        normalized.push({ path, name, size: Number(meta.size || 0), updatedAt: new Date().toISOString() });
      }
      const previous = materialEntries(lessonSnap.data().pdfMaterials);
      const kept = new Set(normalized.map(file => file.path));
      await lessonRef.set({ pdfMaterials: normalized, updatedAt: now() }, { merge: true });
      await Promise.all(previous.filter(file => String(file.path || '').startsWith(prefix) && !kept.has(file.path)).map(file => bucket.file(file.path).delete().catch(() => {})));
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'save-lesson-materials', courseId, moduleId, lessonId, fileCount: normalized.length, createdAt: now() });
      return response(event, 200, { ok: true, files: normalized.map(({ name, size }) => ({ name, size })) });
    }

    if (action === 'lesson-materials') {
      const user = await userFromEvent(event);
      const courseId = clean(body.courseId, 120), moduleId = clean(body.moduleId, 120), lessonId = clean(body.lessonId, 120);
      if (!courseId || !moduleId || !lessonId) throw fail(400, 'Choose a lesson first.');
      const isAdmin = isAdminUser(user);
      const lessonRef = col('lmsCourseContent').doc(courseId).collection('modules').doc(moduleId).collection('lessons').doc(lessonId);
      const lessonSnap = await lessonRef.get();
      if (!lessonSnap.exists || lessonSnap.data().published === false) throw fail(404, 'Published lesson not found.');
      if (!isAdmin && lessonSnap.data().preview !== true && !await hasActiveEnrollment(user.uid, courseId)) {
        await logContentSecurityEvent(user, 'lesson-materials-denied', courseId, '', { outcome: 'denied', resourceType: 'lesson-pdf', resourceId: lessonId });
        throw fail(403, 'Enroll in this course to open this lesson’s PDF or workbook.');
      }
      const session = isAdmin ? null : await contentSessionRecord(user, event, courseId);
      if (session) await enforceContentRateLimit(user, 'lesson-materials', 30);
      const prefix = materialsRoot + '/' + courseId + '/pdf/lesson-' + slug(moduleId) + '-' + slug(lessonId) + '-';
      const files = [];
      for (const item of materialEntries(lessonSnap.data().pdfMaterials)) {
        const path = clean(item.path, 500), name = clean(item.name, 140) || 'lesson-workbook.pdf';
        if (!path.startsWith(prefix) || path.includes('..') || !/\.pdf$/i.test(path)) continue;
        const file = admin.storage().bucket().file(path), [exists] = await file.exists();
        if (!exists) continue;
        const expires = Date.now() + 20 * 60 * 1000;
        const filename = name.replace(/[^\w.\- ]/g, '_');
        const [url] = await file.getSignedUrl({ action: 'read', expires, responseDisposition: 'inline; filename="' + filename + '"' });
        const [downloadUrl] = await file.getSignedUrl({ action: 'read', expires, responseDisposition: 'attachment; filename="' + filename + '"' });
        files.push({
          id: crypto.createHash('sha256').update(path).digest('hex').slice(0, 24),
          name, size: Math.max(0, Number(item.size) || 0), uploadedAt: materialUploadDate(item), url, downloadUrl
        });
      }
      if (session) await logContentSecurityEvent(user, 'lesson-materials-authorized', courseId, session.id, { resourceType: 'lesson-pdf', resourceId: lessonId });
      return response(event, 200, { ok: true, watermark: session ? watermarkPayload(session) : null, files });
    }

    if (action === 'reorder-course-content') {
      const actor = await requireAdmin(event);
      const courseId = clean(body.courseId, 120);
      const requested = Array.isArray(body.modules) ? body.modules : [];
      if (!courseId || requested.length > 50) throw fail(400, 'Choose a course with up to 50 modules.');
      const modulesRef = col('lmsCourseContent').doc(courseId).collection('modules');
      const moduleSnap = await modulesRef.get();
      const existingIds = new Set(moduleSnap.docs.map(doc => doc.id));
      const requestedIds = requested.map(item => slug(item && item.id));
      if (requestedIds.length !== existingIds.size || new Set(requestedIds).size !== existingIds.size || requestedIds.some(id => !existingIds.has(id))) throw fail(409, 'Refresh this course. Its module list changed before reordering.');
      const writes = [];
      for (let moduleIndex = 0; moduleIndex < requested.length; moduleIndex++) {
        const moduleId = requestedIds[moduleIndex];
        const moduleRef = modulesRef.doc(moduleId);
        writes.push({ ref: moduleRef, data: { order: moduleIndex + 1, updatedAt: now() } });
        const lessonSnap = await moduleRef.collection('lessons').get();
        const lessons = Array.isArray(requested[moduleIndex].lessons) ? requested[moduleIndex].lessons : [];
        const lessonIds = lessons.map(item => slug(item && item.id));
        const existingLessonIds = new Set(lessonSnap.docs.map(doc => doc.id));
        if (lessonIds.length !== existingLessonIds.size || new Set(lessonIds).size !== existingLessonIds.size || lessonIds.some(id => !existingLessonIds.has(id))) throw fail(409, 'Refresh this course. Its lesson list changed before reordering.');
        lessons.forEach((lesson, lessonIndex) => writes.push({ ref: moduleRef.collection('lessons').doc(lessonIds[lessonIndex]), data: { order: lessonIndex + 1, updatedAt: now() } }));
      }
      for (let index = 0; index < writes.length; index += 400) {
        const batch = db().batch();
        writes.slice(index, index + 400).forEach(write => batch.set(write.ref, write.data, { merge: true }));
        await batch.commit();
      }
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'reorder-course-content', courseId, createdAt: now() });
      return response(event, 200, { ok: true });
    }

    if (action === 'set-lesson-preview') {
      const actor = await requireAdmin(event);
      const courseId = clean(body.courseId, 120);
      const moduleId = clean(body.moduleId, 120);
      const lessonId = clean(body.lessonId, 120);
      if (!courseId || !moduleId || !lessonId) throw fail(400, 'Choose a lesson.');
      const ref = col('lmsCourseContent').doc(courseId).collection('modules').doc(moduleId).collection('lessons').doc(lessonId);
      const snap = await ref.get();
      if (!snap.exists) throw fail(404, 'Lesson not found.');
      const lesson = snap.data();
      const hasMedia = Boolean(lesson.videoUid || lesson.youtubeId || lesson.audioPath);
      if (body.preview === true && !hasMedia) throw fail(400, 'Add this class audio or video before enabling a free demo.');
      await ref.set({ preview: body.preview === true, updatedAt: now() }, { merge: true });
      await recountCourse(courseId);
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'set-lesson-preview', courseId, moduleId, lessonId, preview: body.preview === true, createdAt: now() });
      return response(event, 200, { ok: true, preview: body.preview === true });
    }

    if (action === 'publish-announcement') {
      const actor = await requireAdmin(event);
      const courseId = clean(body.courseId, 120);
      const title = clean(body.title, 140);
      const message = clean(body.message, 600);
      const courseSnap = await col('lmsCourses').doc(courseId).get();
      if (!courseSnap.exists || courseSnap.data().status !== 'published') throw fail(404, 'Publish the course before announcing it.');
      if (title.length < 3 || message.length < 5) throw fail(400, 'Enter an announcement title and message.');
      const enrolled = await col('enrollments').where('courseId', '==', courseId).limit(500).get();
      const recipients = enrolled.docs.filter(d => d.data().status === 'active');
      for (let start = 0; start < recipients.length; start += 450) {
        const batch = db().batch();
        recipients.slice(start, start + 450).forEach(d => {
          batch.set(col('userNotifications').doc(), {
            uid: d.data().uid, type: 'announcement', courseId, courseName: d.data().courseName,
            title, message, read: false, createdAt: now()
          });
        });
        await batch.commit();
      }
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'publish-announcement', courseId, recipientCount: recipients.length, createdAt: now() });
      return response(event, 200, { ok: true, recipients: recipients.length });
    }

    if (action === 'set-enrollment-status') {
      const actor = await requireAdmin(event);
      const enrollmentId = clean(body.enrollmentId, 120);
      const status = body.status === 'suspended' ? 'suspended' : body.status === 'active' ? 'active' : '';
      if (!enrollmentId || !status) throw fail(400, 'Choose active or suspended.');
      const ref = col('enrollments').doc(enrollmentId);
      const snap = await ref.get();
      if (!snap.exists) throw fail(404, 'Enrollment not found.');
      const e = snap.data();
      if (status === 'active' && !['paid', 'not_required'].includes(e.paymentStatus)) {
        throw fail(409, 'Confirm payment before restoring course access.');
      }
      await ref.set({ status, updatedAt: now(), reviewedBy: actor.email }, { merge: true });
      await col('adminLogs').add({ actorUid: actor.uid, actorEmail: actor.email, action: 'set-enrollment-status', enrollmentId, status, createdAt: now() });
      return response(event, 200, { ok: true });
    }

    if (action === 'record-cash-payment') {
      const actor = await requireAdmin(event);
      const enrollmentId = clean(body.enrollmentId, 120);
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(enrollmentId)) throw fail(400, 'Choose a valid enrollment.');
      const enrollmentRef = col('enrollments').doc(enrollmentId);
      const cashPaymentRef = col('payments').doc('cash_' + enrollmentId);
      const beforeCash = await col('payments').where('enrollmentId', '==', enrollmentId).limit(20).get();
      for (const paymentDoc of beforeCash.docs) {
        const payment = paymentDoc.data();
        if (payment.method !== 'razorpay' || !['created','authorized','abandoned','expired'].includes(payment.status)) continue;
        const orderPayments = await razorpayRequest('/orders/' + encodeURIComponent(paymentDoc.id) + '/payments');
        const captured = (orderPayments.items || []).find(item => item.order_id === paymentDoc.id && Number(item.amount) === Number(payment.amountPaise) && item.currency === 'INR' && item.status === 'captured');
        if (captured) {
          await activateRazorpayEnrollment({ uid: payment.uid, email: payment.email || '' }, paymentDoc.ref, captured.id, captured);
          throw fail(409, 'Razorpay payment was confirmed and course access is active. Cash was not recorded.');
        }
        const authorized = (orderPayments.items || []).some(item => item.order_id === paymentDoc.id && item.status === 'authorized');
        if (authorized) {
          await paymentDoc.ref.set({ status: 'authorized', updatedAt: now() }, { merge: true });
          throw fail(409, 'Razorpay is still confirming this payment. Cash cannot be recorded until it is resolved.');
        }
        if (!Number(payment.expiresAtMs || 0) || Number(payment.expiresAtMs) > Date.now()) throw fail(409, 'A Razorpay checkout is still open. Wait for it to expire or finish before recording cash.');
        await paymentDoc.ref.set({ status: 'expired', updatedAt: now() }, { merge: true });
      }
      let result = { alreadyRecorded: false };
      await db().runTransaction(async tx => {
        const [enrollmentSnap, cashPaymentSnap] = await Promise.all([
          tx.get(enrollmentRef), tx.get(cashPaymentRef)
        ]);
        if (!enrollmentSnap.exists) throw fail(404, 'Enrollment not found.');
        const enrollment = enrollmentSnap.data();
        if (cashPaymentSnap.exists) {
          if (cashPaymentSnap.data().method === 'cash' && cashPaymentSnap.data().status === 'paid' && enrollment.status === 'active') {
            result = { alreadyRecorded: true };
            return;
          }
          throw fail(409, 'A cash payment record already exists for this enrollment. Review it before making another change.');
        }
        if (Number(enrollment.amountPaise || 0) <= 0) throw fail(400, 'This enrollment has no fee to record as cash.');
        if (enrollment.paymentStatus === 'paid' || enrollment.paymentStatus === 'not_required' || enrollment.status === 'active') {
          throw fail(409, 'This enrollment is already active or paid.');
        }

        const existingPayments = await tx.get(col('payments').where('enrollmentId', '==', enrollmentId).limit(20));
        if (existingPayments.docs.some(doc => doc.data().status === 'paid')) {
          throw fail(409, 'A payment is already recorded as paid for this enrollment.');
        }
        if (existingPayments.docs.some(doc => doc.data().status === 'under_review')) {
          throw fail(409, 'A UPI payment proof is awaiting review. Review it before recording a cash payment.');
        }
        if (existingPayments.docs.some(doc => doc.data().method === 'razorpay' && (['created','authorized'].includes(doc.data().status) || (doc.data().status === 'abandoned' && Number(doc.data().expiresAtMs || 0) > Date.now())))) {
          throw fail(409, 'A Razorpay payment is still open or awaiting confirmation. Check it before recording cash.');
        }

        const benefitSnapshot = enrollment.courseBenefitSnapshot;
        const benefitRefs = benefitSnapshot ? recordedBenefitRefs(enrollment.uid, enrollmentId) : null;
        let benefitPatch = {};
        if (benefitRefs) {
          const [balanceSnap, grantSnap] = await Promise.all([tx.get(benefitRefs.balance), tx.get(benefitRefs.grant)]);
          benefitPatch = grantCourseBenefits(tx, enrollment.uid, enrollmentId, benefitSnapshot, balanceSnap, grantSnap);
        }
        const activatedAt = admin.firestore.Timestamp.now();
        const accessEndsAt = Number(enrollment.accessValidityDays || 0) > 0
          ? admin.firestore.Timestamp.fromMillis(Date.now() + Number(enrollment.accessValidityDays) * 24 * 60 * 60 * 1000)
          : null;
        const paymentTime = now();
        existingPayments.docs.filter(doc => doc.data().status === 'created').forEach(doc => {
          tx.update(doc.ref, {
            status: 'cancelled', reviewedBy: actor.email,
            reviewNote: 'Replaced by an administrator-recorded cash payment.',
            reviewedAt: paymentTime, updatedAt: paymentTime
          });
        });
        tx.create(cashPaymentRef, {
          enrollmentId, uid: enrollment.uid, courseId: enrollment.courseId,
          courseName: enrollment.courseName, amountPaise: Number(enrollment.amountPaise),
          currency: 'INR', method: 'cash', status: 'paid', utr: '', proofPath: '',
          createdAt: paymentTime, updatedAt: paymentTime, paidAt: activatedAt,
          reviewedAt: paymentTime, reviewedBy: actor.email
        });
        tx.update(enrollmentRef, {
          status: 'active', paymentStatus: 'paid', paymentMethod: 'cash',
          accessStartedAt: activatedAt, accessEndsAt, paidAt: activatedAt,
          reviewedBy: actor.email, reviewedAt: paymentTime, updatedAt: paymentTime,
          ...benefitPatch
        });
        const notificationRef = col('userNotifications').doc();
        tx.create(notificationRef, {
          uid: enrollment.uid, type: 'payment',
          title: 'Cash payment recorded',
          message: 'Your cash payment for ' + clean(enrollment.courseName, 140) + ' was recorded. Course access is now active.',
          read: false, createdAt: paymentTime
        });
        const auditRef = col('adminLogs').doc();
        tx.create(auditRef, {
          actorUid: actor.uid, actorEmail: actor.email, action: 'record-cash-payment',
          enrollmentId, paymentId: cashPaymentRef.id, amountPaise: Number(enrollment.amountPaise), createdAt: paymentTime
        });
      });
      return response(event, 200, { ok: true, alreadyRecorded: result.alreadyRecorded });
    }

    if (action === 'review-payment') {
      const actor = await requireAdmin(event);
      const paymentId = clean(body.paymentId, 120);
      const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : '';
      if (!paymentId || !decision) throw fail(400, 'Choose approve or reject.');
      const paymentRef = col('payments').doc(paymentId);
      let result;
      const pendingPayment = await paymentRef.get();
      if (!pendingPayment.exists || pendingPayment.data().status !== 'under_review') throw fail(409, 'This payment is not awaiting review.');
      if (decision === 'reject' && pendingPayment.data().method === 'google_play') {
        await googlePlay.refundProductOrder({ orderId: pendingPayment.data().googlePlayOrderId, revoke: true });
      }
      await db().runTransaction(async tx => {
        const paymentSnap = await tx.get(paymentRef);
        if (!paymentSnap.exists || paymentSnap.data().status !== 'under_review') throw fail(409, 'This payment is not awaiting review.');
        const payment = paymentSnap.data();
        const enrollmentRef = col('enrollments').doc(payment.enrollmentId);
        const enrollmentSnap = await tx.get(enrollmentRef);
        if (!enrollmentSnap.exists) throw fail(404, 'Enrollment not found.');
        const approved = decision === 'approve';
        const nextPayment = approved ? 'paid' : 'rejected';
        const enrollment = enrollmentSnap.data();
        const benefitSnapshot = enrollment.courseBenefitSnapshot;
        const benefitRefs = approved && benefitSnapshot ? recordedBenefitRefs(enrollment.uid, payment.enrollmentId) : null;
        let benefitPatch = {};
        if (benefitRefs) {
          const [balanceSnap, grantSnap] = await Promise.all([tx.get(benefitRefs.balance), tx.get(benefitRefs.grant)]);
          benefitPatch = grantCourseBenefits(tx, enrollment.uid, payment.enrollmentId, benefitSnapshot, balanceSnap, grantSnap);
        }
        const activatedAt = approved ? admin.firestore.Timestamp.now() : null;
        const accessEndsAt = approved && Number(enrollment.accessValidityDays || 0) > 0
          ? admin.firestore.Timestamp.fromMillis(Date.now() + Number(enrollment.accessValidityDays) * 24 * 60 * 60 * 1000)
          : null;
        tx.update(paymentRef, {
          status: nextPayment, reviewedBy: actor.email, reviewedAt: now(), reviewNote: clean(body.note, 500), updatedAt: now(),
          ...(approved ? { paidAt: activatedAt } : {})
        });
        tx.update(enrollmentRef, {
          paymentStatus: nextPayment,
          status: approved ? 'active' : 'pending_payment',
          ...(approved ? { paymentMethod: payment.method === 'cash' ? 'cash' : payment.method === 'razorpay' ? 'razorpay' : 'upi', paidAt: activatedAt } : {}),
          ...(approved ? { accessStartedAt: activatedAt, accessEndsAt } : {}),
          ...benefitPatch,
          reviewedBy: actor.email, reviewedAt: now(), updatedAt: now()
        });
        const notificationRef = col('userNotifications').doc();
        tx.set(notificationRef, {
          uid: enrollmentSnap.data().uid, type: 'payment',
          title: approved ? 'Payment approved' : 'Payment needs attention',
          message: approved ? 'Your payment for ' + enrollmentSnap.data().courseName + ' was approved. Course access is now active.' : 'Your payment for ' + enrollmentSnap.data().courseName + ' was not approved. You can submit a new payment proof.',
          read: false, createdAt: now()
        });
        result = { enrollmentId: payment.enrollmentId, paymentStatus: nextPayment };
        const auditRef = col('adminLogs').doc();
        tx.set(auditRef, {
          actorUid: actor.uid, actorEmail: actor.email, action: 'review-payment',
          paymentId, enrollmentId: payment.enrollmentId, decision, createdAt: now()
        });
      });
      return response(event, 200, { ok: true, result });
    }

    return response(event, 400, { ok: false, error: 'Unknown LMS action.' });
  } catch (error) {
    const status = Number(error?.statusCode || 500);
    const requestId = status >= 500 ? crypto.randomBytes(6).toString('hex').toUpperCase() : '';
    if (status >= 500) {
      console.error('LMS API failure:', JSON.stringify({
        requestId,
        action,
        code: String(error && (error.code || error.errorInfo?.code) || '').slice(0, 80),
        name: String(error && error.name || 'Error').slice(0, 80),
        message: String(error && error.message || 'Unknown server error').slice(0, 300)
      }));
    }
    const permissionError = ['permission-denied', 7].includes(error?.code);
    const unavailable = ['unavailable', 'deadline-exceeded', 14, 4].includes(error?.code);
    const fallback = status < 500
      ? error?.message
      : permissionError
        ? 'Firebase denied the LMS server access. Check the service account permissions in the configured project. Reference ' + requestId + '.'
        : unavailable
          ? 'Firebase is temporarily unavailable. Refresh the course list before retrying. Reference ' + requestId + '.'
          : (action === 'save-course'
        ? 'Course saving failed in the LMS backend. Reference ' + requestId + '. The error is recorded in Netlify Function logs.'
        : 'The LMS request could not be completed. Reference ' + requestId + '. The error is recorded in Netlify Function logs.');
    return response(event, status, { ok: false, error: error?.publicMessage || fallback, ...(requestId ? { requestId } : {}) });
  }
}

exports.handler = handle;
