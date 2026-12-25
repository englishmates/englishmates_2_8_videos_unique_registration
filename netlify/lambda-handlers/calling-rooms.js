const crypto = require('crypto');
const {
  admin, COLLECTIONS, audit, authenticatedUser, blockId, clean, consumeLimit,
  containsContactDetails, httpError, requireAdmin, requireCommunityLearner,
  requireEligible, ownProfile, reply, safeAvatar, store
} = require('../lib/calling');
const cors = require('../lib/cors');

const TOPICS = ['Daily conversation', 'Travel stories', 'Job interviews', 'Public speaking', 'Debate club', 'Everyday English', 'Study and careers', 'Custom topic'];
const LEVELS = ['Beginner', 'Elementary', 'Intermediate', 'Upper Intermediate', 'Advanced', 'All levels'];
const DURATIONS = [15, 30, 45];
const CAPACITIES = [3, 4, 5, 6, 8];
const QUIZ_SECONDS_PER_QUESTION = 15;
const QUIZ_QUESTION_COUNT = 10;
const MIN_CUSTOM_QUIZ_QUESTIONS = 3;
const STALE_MEMBER_MS = 180000;
const STALE_HOST_MS = 300000;

const CURATED_QUIZ_BANK = [
  { prompt: 'She ___ to work by bus every morning.', options: ['go', 'goes', 'going', 'gone'], correctIndex: 1, explanation: 'Use “goes” with he, she, or it in the simple present.' },
  { prompt: 'Choose the correct sentence.', options: ['He don’t like tea.', 'He doesn’t likes tea.', 'He doesn’t like tea.', 'He not like tea.'], correctIndex: 2, explanation: 'After “doesn’t”, use the base verb “like”.' },
  { prompt: 'I have lived here ___ 2020.', options: ['for', 'since', 'during', 'from'], correctIndex: 1, explanation: 'Use “since” with a starting point in time.' },
  { prompt: 'If I ___ more time, I would practise every day.', options: ['have', 'had', 'will have', 'am having'], correctIndex: 1, explanation: 'The second conditional uses “if + past simple”.' },
  { prompt: 'The meeting was cancelled ___ the heavy rain.', options: ['because', 'because of', 'although', 'despite of'], correctIndex: 1, explanation: 'Use “because of” before a noun phrase.' },
  { prompt: 'Please ___ the lights before you leave.', options: ['turn off', 'turn out', 'turn down', 'turn up'], correctIndex: 0, explanation: '“Turn off” means to switch something off.' },
  { prompt: 'What does “reliable” mean?', options: ['Easy to replace', 'Can be trusted', 'Very expensive', 'Hard to notice'], correctIndex: 1, explanation: 'A reliable person or thing can be trusted to work well.' },
  { prompt: 'She gave me ___ useful advice.', options: ['a', 'an', 'the', 'no article'], correctIndex: 3, explanation: '“Advice” is uncountable, so no article is needed here.' },
  { prompt: 'By next week, we ___ the project.', options: ['finish', 'finished', 'will have finished', 'have finish'], correctIndex: 2, explanation: 'Use the future perfect for an action completed before a future time.' },
  { prompt: 'I am looking forward ___ you.', options: ['to meet', 'meeting', 'to meeting', 'meet'], correctIndex: 2, explanation: 'In “look forward to”, “to” is a preposition, so use a gerund.' },
  { prompt: 'Could you tell me where ___?', options: ['is the station', 'the station is', 'was station', 'does the station'], correctIndex: 1, explanation: 'Indirect questions use statement word order: subject before verb.' },
  { prompt: 'Choose the best ending: “Although she was tired, …”', options: ['but she finished her work.', 'she finished her work.', 'because she finished her work.', 'so she was tired.'], correctIndex: 1, explanation: '“Although” already shows contrast; do not add “but”.' },
  { prompt: 'What is closest in meaning to “accurate”?', options: ['Correct and exact', 'Quick and loud', 'Old and familiar', 'Simple to carry'], correctIndex: 0, explanation: '“Accurate” means correct and free from mistakes.' },
  { prompt: 'If you “put off” a meeting, you …', options: ['cancel it forever', 'move it to a later time', 'attend it early', 'forget its location'], correctIndex: 1, explanation: '“Put off” means postpone or delay.' },
  { prompt: 'Which is the most polite request?', options: ['Give me your notes.', 'You give me the notes.', 'Could you share your notes, please?', 'Share notes now.'], correctIndex: 2, explanation: '“Could you …, please?” is a polite way to make a request.' },
  { prompt: 'Neither the coach nor the players ___ ready.', options: ['is', 'are', 'was', 'be'], correctIndex: 1, explanation: 'With “neither … nor”, the verb commonly agrees with the nearer subject: “players”.' },
  { prompt: 'The report ___ yesterday.', options: ['sent', 'was sent', 'is sending', 'has send'], correctIndex: 1, explanation: 'Use “was + past participle” for the past simple passive.' },
  { prompt: 'Which phrase is correct?', options: ['less people', 'fewer people', 'fewest people than', 'little people'], correctIndex: 1, explanation: 'Use “fewer” with countable plural nouns such as “people”.' },
  { prompt: 'If you need help, don’t hesitate ___ me.', options: ['ask', 'asking', 'to ask', 'asked'], correctIndex: 2, explanation: '“Hesitate” is followed by the infinitive: “to ask”.' },
  { prompt: 'The idiom “break the ice” means to …', options: ['start a friendly conversation', 'end a friendship', 'make a serious mistake', 'avoid meeting people'], correctIndex: 0, explanation: '“Break the ice” means to make people feel more comfortable at the start of a conversation.' },
  { prompt: 'Which sentence is in the present perfect?', options: ['I finish my work yesterday.', 'I have finished my work.', 'I am finish my work.', 'I will finished my work.'], correctIndex: 1, explanation: 'The present perfect uses “have/has + past participle”.' },
  { prompt: 'Choose the correct word: “This is the ___ route to the station.”', options: ['more short', 'shortest', 'most short', 'shorterest'], correctIndex: 1, explanation: 'Use “the shortest” for the superlative form of a short adjective.' },
  { prompt: 'What does “once in a blue moon” mean?', options: ['Very often', 'At night', 'Very rarely', 'At the right time'], correctIndex: 2, explanation: '“Once in a blue moon” means very rarely.' },
  { prompt: 'Choose the correct sentence.', options: ['I wish I was more confident.', 'I wish I were more confident.', 'I wish I am more confident.', 'I wish I will be more confident.'], correctIndex: 1, explanation: '“I wish I were …” is a standard form for an unreal present situation.' },
  { prompt: 'Which sentence uses “used to” correctly?', options: ['I used to live near the school.', 'I use to lived near the school.', 'I used living near the school.', 'I am used to live near the school.'], correctIndex: 0, explanation: 'Use “used to + base verb” for a past habit or situation.' },
  { prompt: 'Choose the correct connector: “I studied hard, ___ I passed the exam.”', options: ['because', 'so', 'although', 'unless'], correctIndex: 1, explanation: '“So” introduces the result.' },
  { prompt: 'What is a “colleague”?', options: ['A person you work with', 'A person who lives next door', 'A person who sells a house', 'A person who teaches music'], correctIndex: 0, explanation: 'A colleague is someone you work with.' },
  { prompt: 'Which is the correct indirect question?', options: ['Do you know what time is it?', 'Do you know what time it is?', 'Do you know what is time?', 'Do you know what time does it?'], correctIndex: 1, explanation: 'Indirect questions use statement word order: “what time it is”.' },
  { prompt: '“I would rather ___ at home tonight.”', options: ['stay', 'to stay', 'staying', 'stayed'], correctIndex: 0, explanation: '“Would rather” is followed by the base verb.' },
  { prompt: 'What does “take responsibility” mean?', options: ['Accept that something is your duty', 'Avoid making a choice', 'Ask someone else to decide', 'Finish a task quickly'], correctIndex: 0, explanation: 'To take responsibility is to accept ownership of a duty or action.' }
];

function now() { return Date.now(); }
function stampMs(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  const number = Number(value);
  if (Number.isFinite(number)) return number;
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}
function uidFor(members) {
  const used = new Set((members || []).map(item => Number(item.rtcUid)));
  let value;
  do { value = crypto.randomInt(10000, 2000000000); } while (used.has(value));
  return value;
}
function memberFor(profile, uid, role, rtcUid) {
  return { memberId: crypto.randomBytes(12).toString('hex'), uid, alias: clean(profile.alias, 32) || 'English learner', level: LEVELS.includes(profile.level) ? profile.level : 'Beginner', avatarURL: safeAvatar(profile.avatarURL), role, rtcUid, joinedAt: admin.firestore.Timestamp.now(), lastSeenAt: admin.firestore.Timestamp.now() };
}
function publicRoom(id, room, viewerUid) {
  const members = Array.isArray(room.members) ? room.members : [];
  const host = members.find(member => member.uid === room.hostUid);
  return {
    id, title: room.title, topic: room.topic, prompt: room.prompt || '',
    level: room.level, durationMinutes: room.durationMinutes, expiresAt: stampMs(room.expiresAt) ? new Date(stampMs(room.expiresAt)).toISOString() : null,
    status: room.status, capacity: room.capacity, memberCount: members.length,
    hostAlias: host?.alias || room.hostAlias || 'Room host',
    members: members.map(member => ({ memberId: member.memberId, alias: member.alias || 'English learner', level: member.level || 'Beginner', role: member.role === 'host' ? 'Host' : 'Learner', isYou: member.uid === viewerUid, ...(members.some(item => item.uid === viewerUid) ? { avatarURL: safeAvatar(member.avatarURL), rtcUid: member.rtcUid } : {}) })),
    isMember: members.some(member => member.uid === viewerUid),
    seatsLeft: Math.max(0, Number(room.capacity || 0) - members.length),
    quizActive: room.quiz?.status === 'active',
    ...(viewerUid && members.some(member => member.uid === viewerUid) && room.quiz ? { quiz: publicQuiz(room.quiz, members, viewerUid) } : {})
  };
}
async function currentRoomView(db, current, viewerUid) {
  const view = publicRoom(current.id, current.data, viewerUid);
  const members = current.data.members || [];
  await Promise.all(members.map(async (member, index) => {
    if (Object.prototype.hasOwnProperty.call(member, 'avatarURL')) return;
    try {
      const profile = await db.collection(COLLECTIONS.profiles).doc(member.uid).get();
      view.members[index].avatarURL = safeAvatar(profile.data()?.avatarURL);
    } catch (_) {}
  }));
  return view;
}
function publicQuiz(quiz, members, viewerUid) {
  const index = Math.max(0, Number(quiz.currentQuestionIndex || 0));
  const answers = quiz.answersByUid && typeof quiz.answersByUid === 'object' ? quiz.answersByUid : {};
  const ownAnswer = answers[viewerUid] && Number(answers[viewerUid].questionIndex) === index ? answers[viewerUid] : null;
  const currentQuestion = quiz.status === 'active' ? quiz.questions?.[index] : null;
  const last = quiz.lastResult || null;
  const ownLastAnswer = last?.answersByUid?.[viewerUid] || null;
  const memberUids = new Set(members.map(member => member.uid));
  const scores = Object.entries(quiz.scoresByUid || {}).filter(([uid]) => memberUids.has(uid)).map(([uid, entry]) => ({
    alias: clean(entry.alias, 32) || 'English learner',
    score: Math.max(0, Number(entry.score || 0)),
    correctCount: Math.max(0, Number(entry.correctCount || 0)),
    isYou: uid === viewerUid
  })).sort((a, b) => b.score - a.score || b.correctCount - a.correctCount || a.alias.localeCompare(b.alias));
  return {
    status: quiz.status,
    type: quiz.type === 'custom' ? 'custom' : 'curated',
    questionIndex: index,
    questionCount: Array.isArray(quiz.questions) ? quiz.questions.length : QUIZ_QUESTION_COUNT,
    questionEndsAt: stampMs(quiz.questionEndsAt) ? new Date(stampMs(quiz.questionEndsAt)).toISOString() : null,
    participantCount: members.length,
    answeredCount: members.filter(member => Number(answers[member.uid]?.questionIndex) === index).length,
    hasAnswered: Boolean(ownAnswer),
    yourChoiceIndex: ownAnswer ? Number(ownAnswer.choiceIndex) : null,
    currentQuestion: currentQuestion ? { prompt: currentQuestion.prompt, options: currentQuestion.options } : null,
    lastResult: last ? {
      questionNumber: Number(last.questionIndex || 0) + 1,
      correctAnswer: clean(last.correctAnswer, 120),
      explanation: clean(last.explanation, 240),
      answeredCount: Number(last.answeredCount || 0),
      yourChoiceIndex: Number.isInteger(Number(ownLastAnswer?.choiceIndex)) ? Number(ownLastAnswer.choiceIndex) : null,
      youWereCorrect: ownLastAnswer ? ownLastAnswer.correct === true : null
    } : null,
    leaderboard: scores
  };
}
function customQuizQuestions(raw) {
  if (!Array.isArray(raw) || raw.length < MIN_CUSTOM_QUIZ_QUESTIONS || raw.length > QUIZ_QUESTION_COUNT) {
    throw httpError(400, 'Write between 3 and 10 multiple-choice questions for a custom room quiz.');
  }
  return raw.map((item, index) => {
    const prompt = clean(item?.prompt, 220);
    const options = Array.isArray(item?.options) && item.options.length === 4 ? item.options.map(option => clean(option, 100)) : [];
    const correctIndex = Number(item?.correctIndex);
    if (prompt.length < 5 || containsContactDetails(prompt) || options.length !== 4 || options.some(option => !option || containsContactDetails(option)) || new Set(options.map(option => option.toLowerCase())).size !== 4 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
      throw httpError(400, 'Question ' + (index + 1) + ' needs a clear prompt, four different options, and one correct answer. Do not include contact details.');
    }
    return { prompt, options, correctIndex, explanation: 'Review the correct option and practise using it in a sentence.' };
  });
}
function inputRoom(body) {
  const topic = clean(body.topic, 80);
  const title = clean(body.title, 80);
  const prompt = clean(body.prompt, 280);
  const level = clean(body.level, 40);
  const durationMinutes = Number(body.durationMinutes);
  const capacity = Number(body.capacity);
  if (!TOPICS.includes(topic)) throw httpError(400, 'Choose a listed conversation topic.');
  if (title.length < 3 || containsContactDetails(title)) throw httpError(400, 'Add a room title without phone numbers or email addresses.');
  if (prompt && containsContactDetails(prompt)) throw httpError(400, 'Keep contact details out of the room prompt.');
  if (!LEVELS.includes(level)) throw httpError(400, 'Choose a valid speaking level.');
  if (!DURATIONS.includes(durationMinutes)) throw httpError(400, 'Choose a 15, 30, or 45 minute room.');
  if (!CAPACITIES.includes(capacity)) throw httpError(400, 'Choose a room size between 3 and 8 people.');
  return { topic, title, prompt, level, durationMinutes, capacity };
}

async function finishRoom(db, roomRef, reason, actorUid, adminActor) {
  let ended = false;
  await db.runTransaction(async tx => {
    const snap = await tx.get(roomRef);
    if (!snap.exists || snap.data().status !== 'live') return;
    const room = snap.data();
    if (!adminActor && room.hostUid !== actorUid) throw httpError(403, 'Only the host can end this room.');
    const members = Array.isArray(room.members) ? room.members : [];
    const refs = members.map(member => db.collection(COLLECTIONS.profiles).doc(member.uid));
    const profiles = await Promise.all(refs.map(ref => tx.get(ref)));
    const endedAt = admin.firestore.Timestamp.now();
    tx.update(roomRef, { status: 'ended', endReason: reason, endedAt, endedBy: actorUid || null, members: [], memberCount: 0, quiz: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    members.forEach((member, index) => {
      if (profiles[index].exists && profiles[index].data().activeRoomId === roomRef.id) {
        const data = profiles[index].data();
        const restoreAvailable = data.availableForRequestsBeforeRoom === true;
        const restoreAvailability = data.availabilityBeforeRoom === 'available' ? 'available' : 'offline';
        tx.update(refs[index], {
          activeRoomId: admin.firestore.FieldValue.delete(),
          availableForRequests: restoreAvailable,
          availability: restoreAvailable ? restoreAvailability : 'offline',
          availableForRequestsBeforeRoom: admin.firestore.FieldValue.delete(),
          availabilityBeforeRoom: admin.firestore.FieldValue.delete(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      }
    });
    ended = true;
  });
  if (ended && adminActor) await audit(db, adminActor, 'topic_room_ended_by_admin', roomRef.id, { reason });
  return ended;
}

function needsCleanup(room) {
  if (!room || room.status !== 'live') return false;
  const current = now();
  const members = Array.isArray(room.members) ? room.members : [];
  const host = members.find(member => member.uid === room.hostUid);
  return stampMs(room.expiresAt) <= current
    || !host
    || current - stampMs(host.lastSeenAt) > STALE_HOST_MS
    || members.some(member => member.uid !== room.hostUid && current - stampMs(member.lastSeenAt) > STALE_MEMBER_MS);
}

async function cleanupRoom(db, roomRef) {
  await db.runTransaction(async tx => {
    const snap = await tx.get(roomRef);
    if (!snap.exists || snap.data().status !== 'live') return;
    const room = snap.data();
    const members = Array.isArray(room.members) ? room.members : [];
    const current = now();
    const hostIndex = members.findIndex(member => member.uid === room.hostUid);
    const hostStale = hostIndex < 0 || current - stampMs(members[hostIndex]?.lastSeenAt) > STALE_HOST_MS;
    const expired = stampMs(room.expiresAt) <= current;
    const ended = hostStale || expired;
    const removedIndexes = ended
      ? members.map((_, index) => index)
      : members.map((member, index) => member.uid !== room.hostUid && current - stampMs(member.lastSeenAt) > STALE_MEMBER_MS ? index : -1).filter(index => index >= 0);
    if (!ended && !removedIndexes.length) return;
    const refs = removedIndexes.map(index => db.collection(COLLECTIONS.profiles).doc(members[index].uid));
    const profiles = await Promise.all(refs.map(ref => tx.get(ref)));
    const keep = members.filter((_, index) => !removedIndexes.includes(index));
    if (ended) {
      tx.update(roomRef, { status: 'ended', endReason: expired ? 'time-limit' : 'host-unavailable', endedAt: admin.firestore.Timestamp.now(), endedBy: null, members: [], memberCount: 0, quiz: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    } else {
      tx.update(roomRef, { members: keep, memberCount: keep.length, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    }
    removedIndexes.forEach((memberIndex, index) => {
      const profileRef = refs[index];
      const profileSnap = profiles[index];
      if (profileSnap.exists && profileSnap.data().activeRoomId === roomRef.id) {
        const profile = profileSnap.data();
        const restoreAvailable = profile.availableForRequestsBeforeRoom === true;
        const restoreAvailability = profile.availabilityBeforeRoom === 'available' ? 'available' : 'offline';
        tx.update(profileRef, {
          activeRoomId: admin.firestore.FieldValue.delete(),
          availableForRequests: restoreAvailable,
          availability: restoreAvailable ? restoreAvailability : 'offline',
          availableForRequestsBeforeRoom: admin.firestore.FieldValue.delete(),
          availabilityBeforeRoom: admin.firestore.FieldValue.delete(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      }
    });
  });
}

async function roomForMember(db, user, own) {
  const roomId = clean(own.data.activeRoomId, 160);
  if (!roomId) return null;
  const ref = db.collection(COLLECTIONS.rooms).doc(roomId);
  await cleanupRoom(db, ref);
  const snap = await ref.get();
  if (!snap.exists || snap.data().status !== 'live' || !(snap.data().members || []).some(item => item.uid === user.uid)) return null;
  return { id: snap.id, data: snap.data() };
}

async function listRooms(db, viewerUid) {
  const snapshot = await db.collection(COLLECTIONS.rooms).where('status', '==', 'live').limit(25).get();
  const rooms = [];
  for (const item of snapshot.docs) {
    const ref = item.ref;
    if (needsCleanup(item.data())) await cleanupRoom(db, ref);
    const current = await ref.get();
    if (current.exists && current.data().status === 'live') rooms.push(publicRoom(current.id, current.data(), viewerUid));
  }
  return rooms.sort((a, b) => (a.isMember === b.isMember ? b.memberCount - a.memberCount : a.isMember ? -1 : 1));
}

async function adminRooms(db) {
  const snapshot = await db.collection(COLLECTIONS.rooms).where('status', '==', 'live').limit(50).get();
  const rooms = [];
  for (const item of snapshot.docs) {
    if (needsCleanup(item.data())) await cleanupRoom(db, item.ref);
    const current = await item.ref.get();
    if (current.exists && current.data().status === 'live') rooms.push(publicRoom(current.id, current.data(), null));
  }
  return rooms.sort((a, b) => (stampMs(b.expiresAt) - stampMs(a.expiresAt)));
}


exports.handler = async event => {
  try {
    const db = store();
    const user = await authenticatedUser(event);
    const adminView = event.queryStringParameters?.admin === '1';
    if (adminView) {
      requireAdmin(user);
      if (event.httpMethod === 'GET') return reply(200, { ok: true, rooms: await adminRooms(db) });
      if (event.httpMethod !== 'POST') return reply(405, { ok: false, error: 'Method not allowed.' });
      const body = JSON.parse(event.body || '{}');
      if (clean(body.action, 40) !== 'admin-end-room') throw httpError(400, 'Unknown administrator room action.');
      const roomId = clean(body.roomId, 160);
      if (!roomId) throw httpError(400, 'Choose a room to end.');
      const ref = db.collection(COLLECTIONS.rooms).doc(roomId);
      const ended = await finishRoom(db, ref, 'admin-ended', user.uid, user);
      if (!ended) throw httpError(409, 'This room has already ended.');
      return reply(200, { ok: true, message: 'Room ended and all participant sessions were released.' });
    }

    requireCommunityLearner(user);
    const own = await ownProfile(db, user);
    requireEligible(own.data);
    if (event.httpMethod === 'GET') {
      const quizRoomId = clean(event.queryStringParameters?.quizRoom, 160);
      if (quizRoomId) {
        if (quizRoomId.includes('/')) throw httpError(400, 'Choose a valid topic room.');
        const quizRoomRef = db.collection(COLLECTIONS.rooms).doc(quizRoomId);
        const quizRoomSnap = await quizRoomRef.get();
        if (!quizRoomSnap.exists || quizRoomSnap.data().status !== 'live' || stampMs(quizRoomSnap.data().expiresAt) <= now()) throw httpError(410, 'This topic room has ended.');
        if (!(quizRoomSnap.data().members || []).some(member => member.uid === user.uid)) throw httpError(403, 'Join this topic room to view its quiz.');
        return reply(200, { ok: true, myRoom: publicRoom(quizRoomSnap.id, quizRoomSnap.data(), user.uid) });
      }
      const rooms = await listRooms(db, user.uid);
      const current = await roomForMember(db, user, own);
      return reply(200, { ok: true, profileLevel: own.data.level || 'Beginner', rooms, myRoom: current ? await currentRoomView(db, current, user.uid) : null });
    }
    if (event.httpMethod !== 'POST') return reply(405, { ok: false, error: 'Method not allowed.' });
    const body = JSON.parse(event.body || '{}');
    const action = clean(body.action, 40);

    if (action === 'create-room') {
      const input = inputRoom(body);
      await consumeLimit(db, user.uid, 'topic_room_create', 4, 24 * 60 * 60 * 1000);
      const roomRef = db.collection(COLLECTIONS.rooms).doc();
      const roomId = roomRef.id;
      const profileRef = own.ref;
      const queueRef = db.collection(COLLECTIONS.queues).doc(user.uid);
      const courseBenefitRef = db.collection(COLLECTIONS.courseBenefits).doc(user.uid);
      await db.runTransaction(async tx => {
        const [profileSnap, queueSnap, courseBenefitSnap] = await Promise.all([tx.get(profileRef), tx.get(queueRef), tx.get(courseBenefitRef)]);
        if (!profileSnap.exists) throw httpError(404, 'Complete your speaking profile first.');
        const profile = profileSnap.data();
        const courseBenefit = courseBenefitSnap.data() || {};
        const benefitActive = stampMs(courseBenefit.cycleEndsAt) > now();
        const roomHostLimit = benefitActive ? Math.max(0, Number(courseBenefit.roomHostLimit || 0)) : 0;
        if (roomHostLimit && Number(courseBenefit.roomsHosted || 0) >= roomHostLimit) throw httpError(429, 'Your recorded-course topic-room host allowance for this 30-day period is used. You can still join public rooms.');
        requireEligible(profile);
        if (profile.activeRoomId) throw httpError(409, 'You are already in a topic room. Leave it before creating another.');
        if (profile.activeSessionId) throw httpError(409, 'Finish or decline your one-to-one call before creating a room.');
        if (queueSnap.exists && stampMs(queueSnap.data().expiresAt) > now()) throw httpError(409, 'Leave partner matching before opening a topic room.');
        const members = [memberFor(profile, user.uid, 'host', uidFor([]))];
        const start = admin.firestore.Timestamp.now();
        tx.create(roomRef, {
          title: input.title, topic: input.topic, prompt: input.prompt, level: input.level,
          durationMinutes: input.durationMinutes, capacity: input.capacity, status: 'live',
          hostUid: user.uid, hostAlias: members[0].alias, channelId: crypto.randomBytes(18).toString('hex'),
          members, memberCount: 1, createdAt: start, updatedAt: start,
          expiresAt: admin.firestore.Timestamp.fromMillis(now() + input.durationMinutes * 60 * 1000)
        });
        tx.update(profileRef, {
          activeRoomId: roomId, availableForRequestsBeforeRoom: profile.availableForRequests !== false,
          availabilityBeforeRoom: profile.availability === 'available' ? 'available' : 'offline',
          availableForRequests: false, availability: 'in_room', lastSeenAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        if (roomHostLimit) tx.update(courseBenefitRef, { roomsHosted: admin.firestore.FieldValue.increment(1), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        if (queueSnap.exists) tx.delete(queueRef);
      });
      await audit(db, user, 'topic_room_created', roomId, { topic: input.topic, durationMinutes: input.durationMinutes, capacity: input.capacity });
      return reply(201, { ok: true, roomId, message: 'Your room is open. Invite learners to join the topic.' });
    }

    const roomId = clean(body.roomId, 160);
    if (!roomId || roomId.includes('/')) throw httpError(400, 'Choose a valid topic room.');
    const roomRef = db.collection(COLLECTIONS.rooms).doc(roomId);

    if (action === 'start-room-quiz') {
      await cleanupRoom(db, roomRef);
      const quizRef = roomRef;
      let questionCount = QUIZ_QUESTION_COUNT;
      let isCustom = Array.isArray(body.customQuestions);
      let questions;
      if (isCustom) questions = customQuizQuestions(body.customQuestions);
      else {
        const pool = [...CURATED_QUIZ_BANK];
        for (let index = pool.length - 1; index > 0; index--) {
          const otherIndex = crypto.randomInt(index + 1);
          [pool[index], pool[otherIndex]] = [pool[otherIndex], pool[index]];
        }
        questions = pool.slice(0, QUIZ_QUESTION_COUNT);
      }
      questionCount = questions.length;
      await db.runTransaction(async tx => {
        const snap = await tx.get(quizRef);
        if (!snap.exists || snap.data().status !== 'live' || stampMs(snap.data().expiresAt) <= now()) throw httpError(410, 'This topic room has ended.');
        const room = snap.data();
        const members = Array.isArray(room.members) ? room.members : [];
        if (room.hostUid !== user.uid) throw httpError(403, 'Only the room host can start a quiz.');
        if (members.length < 2) throw httpError(409, 'Invite at least one learner before starting the room quiz.');
        if (room.quiz) throw httpError(409, 'This room has already used its quiz. Start a new room for another quiz.');
        const scoresByUid = Object.fromEntries(members.map(member => [member.uid, { alias: clean(member.alias, 32) || 'English learner', score: 0, correctCount: 0 }]));
        const startedAt = admin.firestore.Timestamp.now();
        tx.update(quizRef, {
          quiz: {
            status: 'active', type: isCustom ? 'custom' : 'curated', startedBy: user.uid, startedAt,
            currentQuestionIndex: 0,
            questionEndsAt: admin.firestore.Timestamp.fromMillis(now() + QUIZ_SECONDS_PER_QUESTION * 1000),
            questions, answersByUid: {}, scoresByUid, lastResult: null
          },
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      });
      await audit(db, user, 'topic_room_quiz_started', roomId, { questionCount, custom: isCustom });
      return reply(200, { ok: true, message: 'The room quiz has started. Answer each question before its 15-second timer ends.' });
    }

    if (action === 'submit-room-quiz-answer') {
      const questionIndex = Number(body.questionIndex);
      const choiceIndex = Number(body.choiceIndex);
      let isCorrect = false;
      await db.runTransaction(async tx => {
        const snap = await tx.get(roomRef);
        if (!snap.exists || snap.data().status !== 'live' || stampMs(snap.data().expiresAt) <= now()) throw httpError(410, 'This topic room has ended.');
        const room = snap.data();
        const members = Array.isArray(room.members) ? room.members : [];
        if (!members.some(member => member.uid === user.uid)) throw httpError(403, 'Join this room before answering its quiz.');
        const quiz = room.quiz;
        if (!quiz || quiz.status !== 'active') throw httpError(409, 'There is no active quiz question.');
        const currentIndex = Number(quiz.currentQuestionIndex || 0);
        if (!Number.isInteger(questionIndex) || questionIndex !== currentIndex) throw httpError(409, 'This question has changed. Refresh the room quiz.');
        if (now() >= stampMs(quiz.questionEndsAt)) throw httpError(409, 'Time is up for this question. Wait for the host to reveal the answer.');
        const question = quiz.questions?.[currentIndex];
        if (!question || !Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= question.options.length) throw httpError(400, 'Choose one of the available answers.');
        const answersByUid = { ...(quiz.answersByUid || {}) };
        if (Number(answersByUid[user.uid]?.questionIndex) === currentIndex) throw httpError(409, 'Your answer is already locked in for this question.');
        isCorrect = choiceIndex === question.correctIndex;
        answersByUid[user.uid] = { questionIndex: currentIndex, choiceIndex, correct: isCorrect };
        const scoresByUid = { ...(quiz.scoresByUid || {}) };
        const member = members.find(item => item.uid === user.uid);
        const priorScore = scoresByUid[user.uid] || { alias: clean(member?.alias, 32) || 'English learner', score: 0, correctCount: 0 };
        const timeBonus = isCorrect ? Math.max(0, Math.ceil((stampMs(quiz.questionEndsAt) - now()) / 1000)) * 5 : 0;
        scoresByUid[user.uid] = {
          alias: clean(member?.alias, 32) || clean(priorScore.alias, 32) || 'English learner',
          score: Math.max(0, Number(priorScore.score || 0)) + (isCorrect ? 100 + timeBonus : 0),
          correctCount: Math.max(0, Number(priorScore.correctCount || 0)) + (isCorrect ? 1 : 0)
        };
        tx.update(roomRef, { quiz: { ...quiz, answersByUid, scoresByUid }, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      });
      return reply(200, { ok: true, message: isCorrect ? 'Answer locked in. Nice work!' : 'Answer locked in. Watch the reveal to learn the correct choice.' });
    }

    if (action === 'advance-room-quiz') {
      await db.runTransaction(async tx => {
        const snap = await tx.get(roomRef);
        if (!snap.exists || snap.data().status !== 'live' || stampMs(snap.data().expiresAt) <= now()) throw httpError(410, 'This topic room has ended.');
        const room = snap.data();
        const members = Array.isArray(room.members) ? room.members : [];
        if (room.hostUid !== user.uid) throw httpError(403, 'Only the room host can reveal and advance the quiz.');
        const quiz = room.quiz;
        if (!quiz || quiz.status !== 'active') throw httpError(409, 'There is no active quiz question.');
        const questionIndex = Number(quiz.currentQuestionIndex || 0);
        const answersByUid = quiz.answersByUid || {};
        const answeredCount = members.filter(member => Number(answersByUid[member.uid]?.questionIndex) === questionIndex).length;
        const everyoneAnswered = members.length > 0 && answeredCount >= members.length;
        if (!everyoneAnswered && now() < stampMs(quiz.questionEndsAt)) throw httpError(409, 'Wait until everyone answers or the 15-second timer ends.');
        const question = quiz.questions?.[questionIndex];
        if (!question) throw httpError(409, 'Quiz question data is unavailable.');
        const lastResult = {
          questionIndex,
          correctAnswer: question.options[question.correctIndex],
          explanation: question.explanation || '',
          answeredCount,
          answersByUid
        };
        const nextIndex = questionIndex + 1;
        if (nextIndex >= quiz.questions.length) {
          tx.update(roomRef, { quiz: { ...quiz, status: 'completed', lastResult, answersByUid: {}, completedAt: admin.firestore.Timestamp.now() }, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        } else {
          tx.update(roomRef, {
            quiz: {
              ...quiz, currentQuestionIndex: nextIndex,
              questionEndsAt: admin.firestore.Timestamp.fromMillis(now() + QUIZ_SECONDS_PER_QUESTION * 1000),
              answersByUid: {}, lastResult
            },
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          });
        }
      });
      return reply(200, { ok: true, message: 'Answer revealed. The quiz has moved forward.' });
    }

    if (action === 'join-room') {
      await consumeLimit(db, user.uid, 'topic_room_join', 12, 60 * 60 * 1000);
      await cleanupRoom(db, roomRef);
      const profileRef = own.ref;
      const queueRef = db.collection(COLLECTIONS.queues).doc(user.uid);
      let joined = false;
      await db.runTransaction(async tx => {
        const [roomSnap, profileSnap, queueSnap] = await Promise.all([tx.get(roomRef), tx.get(profileRef), tx.get(queueRef)]);
        if (!roomSnap.exists || roomSnap.data().status !== 'live' || stampMs(roomSnap.data().expiresAt) <= now()) throw httpError(410, 'This topic room has ended.');
        if (!profileSnap.exists) throw httpError(404, 'Complete your speaking profile first.');
        const room = roomSnap.data();
        const profile = profileSnap.data();
        requireEligible(profile);
        if (profile.activeRoomId === roomId && (room.members || []).some(item => item.uid === user.uid)) { joined = true; return; }
        if (profile.activeRoomId) throw httpError(409, 'Leave your current topic room before joining another.');
        if (profile.activeSessionId) throw httpError(409, 'Finish or decline your one-to-one call before joining a room.');
        if (queueSnap.exists && stampMs(queueSnap.data().expiresAt) > now()) throw httpError(409, 'Leave partner matching before joining a topic room.');
        const members = Array.isArray(room.members) ? room.members : [];
        if (room.level !== 'All levels' && room.level !== profile.level) throw httpError(409, 'This room is for ' + room.level + ' speakers. Choose a room for your level.');
        if (members.length >= Number(room.capacity)) throw httpError(409, 'This room is full. Choose another open room.');
        const blockRefs = members.flatMap(member => [
          db.collection(COLLECTIONS.blocks).doc(blockId(user.uid, member.uid)),
          db.collection(COLLECTIONS.blocks).doc(blockId(member.uid, user.uid))
        ]);
        const blocked = await Promise.all(blockRefs.map(ref => tx.get(ref)));
        if (blocked.some(snap => snap.exists)) throw httpError(403, 'You cannot join a room with a learner you have blocked.');
        const next = [...members, memberFor(profile, user.uid, 'learner', uidFor(members))];
        tx.update(roomRef, { members: next, memberCount: next.length, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        tx.update(profileRef, {
          activeRoomId: roomId, availableForRequestsBeforeRoom: profile.availableForRequests !== false,
          availabilityBeforeRoom: profile.availability === 'available' ? 'available' : 'offline',
          availableForRequests: false, availability: 'in_room', lastSeenAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        if (queueSnap.exists) tx.delete(queueRef);
        joined = true;
      });
      if (joined) await audit(db, user, 'topic_room_joined', roomId);
      return reply(200, { ok: true, message: joined ? 'You joined the room. Connect your microphone when you are ready.' : 'You are already in this room.' });
    }

    if (action === 'heartbeat' || action === 'leave-room' || action === 'end-room' || action === 'remove-member' || action === 'report-room' || action === 'block-member') {
      await cleanupRoom(db, roomRef);
      const snap = await roomRef.get();
      if (!snap.exists || snap.data().status !== 'live') throw httpError(410, 'This topic room has ended.');
      const room = snap.data();
      const member = (room.members || []).find(item => item.uid === user.uid);
      if (!member) throw httpError(403, 'You are not a member of this room.');
      if (action === 'heartbeat') {
        await db.runTransaction(async tx => {
          const [roomSnap, profileSnap] = await Promise.all([tx.get(roomRef), tx.get(own.ref)]);
          if (!roomSnap.exists || roomSnap.data().status !== 'live') throw httpError(410, 'This topic room has ended.');
          const members = roomSnap.data().members || [];
          const index = members.findIndex(item => item.uid === user.uid);
          if (index < 0 || !profileSnap.exists || profileSnap.data().activeRoomId !== roomId) throw httpError(403, 'You are no longer in this room.');
          requireEligible(profileSnap.data());
          const next = [...members];
          next[index] = { ...next[index], lastSeenAt: admin.firestore.Timestamp.now() };
          tx.update(roomRef, { members: next, memberCount: next.length, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
          tx.update(own.ref, { lastSeenAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        });
        return reply(200, { ok: true, message: 'Room presence updated.' });
      }
      if (action === 'end-room') {
        if (room.hostUid !== user.uid) throw httpError(403, 'Only the host can end this room.');
        const ended = await finishRoom(db, roomRef, 'host-ended', user.uid, null);
        if (ended) await audit(db, user, 'topic_room_ended_by_host', roomId);
        return reply(200, { ok: true, message: 'Room ended for everyone.' });
      }
      if (action === 'leave-room') {
        if (room.hostUid === user.uid) {
          const ended = await finishRoom(db, roomRef, 'host-left', user.uid, null);
          if (ended) await audit(db, user, 'topic_room_ended_by_host', roomId);
          return reply(200, { ok: true, message: 'As host, leaving ends the room for everyone.' });
        }
        await db.runTransaction(async tx => {
          const [roomSnap, profileSnap] = await Promise.all([tx.get(roomRef), tx.get(own.ref)]);
          if (!roomSnap.exists || roomSnap.data().status !== 'live') return;
          const members = roomSnap.data().members || [];
          const next = members.filter(item => item.uid !== user.uid);
          if (next.length === members.length) return;
          tx.update(roomRef, { members: next, memberCount: next.length, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
          if (profileSnap.exists && profileSnap.data().activeRoomId === roomId) {
            const profile = profileSnap.data();
            const restoreAvailable = profile.availableForRequestsBeforeRoom === true;
            const restoreAvailability = profile.availabilityBeforeRoom === 'available' ? 'available' : 'offline';
            tx.update(own.ref, {
              activeRoomId: admin.firestore.FieldValue.delete(), availableForRequests: restoreAvailable,
              availability: restoreAvailable ? restoreAvailability : 'offline',
              availableForRequestsBeforeRoom: admin.firestore.FieldValue.delete(), availabilityBeforeRoom: admin.firestore.FieldValue.delete(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp()
            });
          }
        });
        await audit(db, user, 'topic_room_left', roomId);
        return reply(200, { ok: true, message: 'You left the room.' });
      }
      if (action === 'remove-member') {
        if (room.hostUid !== user.uid) throw httpError(403, 'Only the host can remove a learner.');
        const targetMemberId = clean(body.memberId, 40);
        const target = (room.members || []).find(item => item.memberId === targetMemberId);
        if (!target || target.uid === user.uid) throw httpError(404, 'Choose another learner who is in this room.');
        const targetUid = target.uid;
        const targetRef = db.collection(COLLECTIONS.profiles).doc(targetUid);
        await db.runTransaction(async tx => {
          const [roomSnap, profileSnap] = await Promise.all([tx.get(roomRef), tx.get(targetRef)]);
          if (!roomSnap.exists || roomSnap.data().status !== 'live') throw httpError(410, 'This topic room has ended.');
          const next = (roomSnap.data().members || []).filter(item => item.uid !== targetUid);
          tx.update(roomRef, { members: next, memberCount: next.length, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
          if (profileSnap.exists && profileSnap.data().activeRoomId === roomId) {
            const profile = profileSnap.data();
            const restoreAvailable = profile.availableForRequestsBeforeRoom === true;
            tx.update(targetRef, {
              activeRoomId: admin.firestore.FieldValue.delete(), availableForRequests: restoreAvailable,
              availability: restoreAvailable && profile.availabilityBeforeRoom === 'available' ? 'available' : 'offline',
              availableForRequestsBeforeRoom: admin.firestore.FieldValue.delete(), availabilityBeforeRoom: admin.firestore.FieldValue.delete(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp()
            });
          }
        });
        await audit(db, user, 'topic_room_member_removed', targetUid, { roomId });
        return reply(200, { ok: true, message: 'Learner removed from the room.' });
      }
      if (action === 'block-member') {
        const targetMemberId = clean(body.memberId, 40);
        const targetMember = (room.members || []).find(item => item.memberId === targetMemberId);
        if (!targetMember || targetMember.uid === user.uid) throw httpError(404, 'Choose a learner who is in this room.');
        const targetUid = targetMember.uid;
        await db.collection(COLLECTIONS.blocks).doc(blockId(user.uid, targetUid)).set({ blockerUid: user.uid, blockedUid: targetUid, createdAt: admin.firestore.FieldValue.serverTimestamp(), source: 'topic-room' });
        if (room.hostUid === user.uid) {
          const targetRef = db.collection(COLLECTIONS.profiles).doc(targetUid);
          await db.runTransaction(async tx => {
            const [freshRoom, targetProfile] = await Promise.all([tx.get(roomRef), tx.get(targetRef)]);
            if (!freshRoom.exists || freshRoom.data().status !== 'live') return;
            const next = (freshRoom.data().members || []).filter(item => item.uid !== targetUid);
            tx.update(roomRef, { members: next, memberCount: next.length, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
            if (targetProfile.exists && targetProfile.data().activeRoomId === roomId) {
              const profile = targetProfile.data(); const restore = profile.availableForRequestsBeforeRoom === true;
              tx.update(targetRef, { activeRoomId: admin.firestore.FieldValue.delete(), availableForRequests: restore, availability: restore && profile.availabilityBeforeRoom === 'available' ? 'available' : 'offline', availableForRequestsBeforeRoom: admin.firestore.FieldValue.delete(), availabilityBeforeRoom: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
            }
          });
        } else {
          const currentRoom = await roomRef.get();
          const targetRoomMember = (currentRoom.data()?.members || []).find(item => item.uid === targetUid);
          if (targetRoomMember) {
            await db.runTransaction(async tx => {
              const [freshRoom, ownProfileSnap] = await Promise.all([tx.get(roomRef), tx.get(own.ref)]);
              if (!freshRoom.exists || freshRoom.data().status !== 'live') return;
              const next = (freshRoom.data().members || []).filter(item => item.uid !== user.uid);
              tx.update(roomRef, { members: next, memberCount: next.length, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
              if (ownProfileSnap.exists && ownProfileSnap.data().activeRoomId === roomId) {
                const profile = ownProfileSnap.data(); const restore = profile.availableForRequestsBeforeRoom === true;
                tx.update(own.ref, { activeRoomId: admin.firestore.FieldValue.delete(), availableForRequests: restore, availability: restore && profile.availabilityBeforeRoom === 'available' ? 'available' : 'offline', availableForRequestsBeforeRoom: admin.firestore.FieldValue.delete(), availabilityBeforeRoom: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
              }
            });
          }
        }
        await audit(db, user, 'topic_room_member_blocked', targetUid, { roomId });
        return reply(200, { ok: true, message: room.hostUid === user.uid ? 'Learner blocked and removed from the room.' : 'Learner blocked; you left the shared room.' });
      }
      if (action === 'report-room') {
        const reason = clean(body.reason, 120);
        const details = clean(body.details, 1000);
        const reportedMemberId = clean(body.memberId, 40);
        const reportedMember = reportedMemberId ? (room.members || []).find(item => item.memberId === reportedMemberId) : null;
        if (reportedMemberId && !reportedMember) throw httpError(404, 'That learner is no longer in this room.');
        if (reason.length < 3) throw httpError(400, 'Choose or describe a report reason.');
        if (containsContactDetails(details)) throw httpError(400, 'Remove contact details from the report notes.');
        await consumeLimit(db, user.uid, 'topic_room_report', 5, 24 * 60 * 60 * 1000);
        await db.collection(COLLECTIONS.reports).add({
          reporterUid: user.uid, reportedUid: reportedMember?.uid || room.hostUid, roomId,
          reason, details, status: 'open', createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
        await audit(db, user, 'topic_room_reported', reportedMember?.uid || room.hostUid, { roomId });
        return reply(200, { ok: true, message: 'Room report sent to the community administrator.' });
      }
    }
    throw httpError(400, 'Unknown room action.');
  } catch (error) {
    console.error('Calling Rooms:', error.message);
    return reply(error.status || 500, { ok: false, error: error.message || 'Request failed.' });
  }
};

const handler = exports.handler;
exports.handler = async event => {
  if (event.httpMethod === 'OPTIONS') return cors.options(event);
  const response = await handler(event);
  return { ...response, headers: { ...(response.headers || {}), ...cors.headers(event) } };
};
