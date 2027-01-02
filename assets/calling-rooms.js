(() => {
  'use strict';
  const cfg = { apiKey: 'AIzaSyCFuF2PBq09cKOHBuoLDoypEgrI1gSmm4c', authDomain: 'englishmates-ratangarh-933f1.firebaseapp.com', projectId: 'englishmates-ratangarh-933f1', storageBucket: 'englishmates-ratangarh-933f1.firebasestorage.app', messagingSenderId: '501474121790', appId: '1:501474121790:web:5097a43a6be4e7bc07996f6' };
  const $ = id => document.getElementById(id);
  let auth, data = null, timer = null, countdownTimer = null, quizPollTimer = null, quizPollRoomId = '', quizPollWorking = false, working = false;
  let rtcClient = null, microphone = null, remoteTracks = new Map(), muted = false, joinedRoomId = null, roomQuestionTimer = null, promptRoomId = '', promptIndex = 0;
  const apiUrl = Englishmates.api('calling-rooms');
  const inviteRoomId = new URLSearchParams(window.location.search).get('room') || '';
  const MIN_CUSTOM_QUIZ_QUESTIONS = 3;

  const ROOM_TOPIC_QUESTIONS = {
    "Daily conversation": ["What is one thing that made you smile this week?", "How do you usually spend a relaxing evening?", "What is a food you enjoy sharing with others?", "What small daily habit would you like to improve?"],
    "Travel stories": ["Which place would you love to visit next, and why?", "What is the most memorable journey you have taken?", "Would you rather explore a busy city or a quiet village?", "What three things would you pack for a weekend trip?"],
    "Job interviews": ["What strength would you bring to a new team?", "How would you describe a challenge you solved?", "What kind of work helps you do your best?", "What is a skill you would like to develop for your career?"],
    "Public speaking": ["What helps you feel confident when speaking to a group?", "Which speaker do you admire, and what do you learn from them?", "What topic could you speak about for five minutes?", "How can a speaker keep an audience interested?"],
    "Debate club": ["Is it better to specialise early or explore many subjects first?", "Should cities prioritise public transport over private cars?", "Can technology make people feel more connected? Why?", "Is teamwork more important than individual talent?"],
    "Everyday English": ["What phrase do you use often in daily life?", "How would you politely ask for help in a new place?", "What is a useful way to start a friendly conversation?", "How would you explain your favourite hobby to a new friend?"],
    "Study and careers": ["What subject or skill are you curious about right now?", "What makes a teacher or mentor helpful?", "Would you rather study alone or with a group? Why?", "What career would you like to learn more about?"]
  };
  const GENERAL_ROOM_QUESTIONS = ["What is one thing you are proud of learning?", "What makes someone a good friend?", "What change could make your neighbourhood better?", "If you could visit any place in India, where would you go and why?", "What new experience would you like to try?", "What advice would you give someone learning English?"];
  function roomQuestionSeed(value, length) {
    let hash = 0;
    for (const character of String(value || '')) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    return hash % length;
  }
  function currentRoomQuestions(room) { return ROOM_TOPIC_QUESTIONS[room?.topic] || GENERAL_ROOM_QUESTIONS; }
  function paintRoomQuestion(room) { $('roomQuestion').textContent = currentRoomQuestions(room)[promptIndex]; }
  function nextRoomQuestion() {
    const room = data?.myRoom;
    if (!room || promptRoomId !== room.id) return;
    const questions = currentRoomQuestions(room);
    promptIndex = (promptIndex + 1) % questions.length;
    paintRoomQuestion(room);
  }
  function stopRoomQuestionRotation() {
    clearInterval(roomQuestionTimer);
    roomQuestionTimer = null;
    promptRoomId = '';
    $('roomQuestionCard').classList.add('hidden');
  }
  function startRoomQuestionRotation(room) {
    const connected = !!room && joinedRoomId === room.id && !!rtcClient;
    if (!connected) { $('roomQuestionCard').classList.add('hidden'); return; }
    if (promptRoomId !== room.id) {
      clearInterval(roomQuestionTimer);
      promptRoomId = room.id;
      const questions = currentRoomQuestions(room);
      promptIndex = roomQuestionSeed(room.id, questions.length);
      paintRoomQuestion(room);
      roomQuestionTimer = setInterval(() => {
        if (joinedRoomId === room.id && rtcClient && !document.hidden) nextRoomQuestion();
      }, 120000);
    }
    $('roomQuestionCard').classList.remove('hidden');
  }

  function note(text, error) {
    const node = $('roomMessage');
    node.textContent = text || '';
    node.className = 'text-sm mt-4 ' + (error ? 'text-rose-300' : 'text-emerald-300');
  }
  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function setText(id, value) {
    const node = $(id);
    const text = String(value ?? '');
    if (node && node.textContent !== text) node.textContent = text;
  }
  function button(label, className, handler, disabled) {
    const node = make('button', 'btn ' + className, label);
    node.type = 'button';
    node.disabled = !!disabled;
    node.addEventListener('click', handler);
    return node;
  }
  function renderQuizLeaderboard(quiz) {
    const target = $('roomQuizLeaderboard');
    const key = JSON.stringify(quiz.leaderboard || []);
    if (target.dataset.renderKey === key) return;
    target.dataset.renderKey = key;
    target.replaceChildren();
    (quiz.leaderboard || []).forEach((entry, index) => {
      const item = make('li', 'flex items-center justify-between gap-3 rounded-xl border ' + (index === 0 ? 'border-amber-300/25 bg-amber-300/[.07]' : 'border-white/10 bg-slate-900/60') + ' px-3 py-2');
      const identity = make('div', 'min-w-0 flex items-center gap-2');
      identity.append(make('span', 'w-6 shrink-0 text-center text-xs font-black ' + (index === 0 ? 'text-amber-200' : 'text-slate-400'), String(index + 1)));
      identity.append(make('span', 'truncate text-sm font-bold text-white', entry.alias + (entry.isYou ? ' (you)' : '')));
      item.append(identity, make('span', 'shrink-0 text-right text-xs font-black text-cyan-100', String(entry.score) + ' pts · ' + String(entry.correctCount) + ' correct'));
      target.append(item);
    });
    if (!(quiz.leaderboard || []).length) target.append(make('li', 'muted text-sm', 'Scores appear when the quiz starts.'));
  }
  function updateQuizClock() {
    const quiz = data?.myRoom?.quiz;
    if (!quiz || quiz.status !== 'active') return;
    const seconds = Math.max(0, Math.ceil((Date.parse(quiz.questionEndsAt || '') - Date.now()) / 1000));
    setText('roomQuizTimer', seconds + 's');
    $('roomQuizTimer').classList.toggle('text-rose-100', seconds <= 5);
    $('roomQuizTimer').classList.toggle('text-amber-100', seconds > 5);
    const progress = $('roomQuizProgressFill');
    if (progress) progress.style.width = (Math.min(10, Number(quiz.questionIndex || 0) + 1) / Math.max(1, Number(quiz.questionCount || 10)) * 100) + '%';
    const bar = progress?.parentElement;
    if (bar) {
      bar.setAttribute('aria-valuemax', String(Math.max(1, Number(quiz.questionCount || 10))));
      bar.setAttribute('aria-valuenow', String(Math.min(Number(quiz.questionCount || 10), Number(quiz.questionIndex || 0) + 1)));
    }
  }
  async function submitRoomQuizAnswer(quiz, choiceIndex) {
    const room = data?.myRoom;
    if (!room || !quiz || quiz.status !== 'active' || quiz.hasAnswered) return;
    $('roomQuizOptions').querySelectorAll('button').forEach(option => { option.disabled = true; });
    $('roomQuizFeedback').textContent = 'Locking in your answer…';
    try {
      const result = await call('POST', { action: 'submit-room-quiz-answer', roomId: room.id, questionIndex: quiz.questionIndex, choiceIndex });
      note(result.message || 'Your answer is locked in.');
      await refreshAfterAction();
    } catch (error) {
      $('roomQuizFeedback').textContent = error.message;
      await refreshAfterAction();
    }
  }
  function renderRoomQuiz(room) {
    const setup = $('roomQuizSetup'), play = $('roomQuizPlay');
    if (!setup || !play || !room) return;
    const quiz = room.quiz || null;
    const me = (room.members || []).find(member => member.isYou);
    const isHost = me?.role === 'Host';
    setup.classList.toggle('hidden', Boolean(quiz));
    play.classList.toggle('hidden', !quiz);
    $('roomQuizCustomDetails').classList.toggle('hidden', !isHost || Boolean(quiz));
    $('startRoomQuiz').classList.toggle('hidden', !isHost || Boolean(quiz));
    $('startRoomQuiz').disabled = !isHost || room.memberCount < 2;
    $('startCustomRoomQuiz').disabled = !isHost || room.memberCount < 2;
    $('roomQuizSetupNote').textContent = isHost
      ? room.memberCount < 2 ? 'Invite at least one learner to the room before starting a quiz.' : 'Start a curated English quiz, or write your own questions below.'
      : 'The host can start a quick English quiz once another learner joins.';
    if (!quiz) return;
    setText('roomQuizBadge', quiz.status === 'active' ? 'LIVE · ' + quiz.questionCount + ' questions' : 'QUIZ COMPLETE');
    renderQuizLeaderboard(quiz);
    const reveal = $('roomQuizReveal');
    if (quiz.lastResult) {
      reveal.classList.remove('hidden');
      setText('roomQuizRevealTitle', 'Question ' + quiz.lastResult.questionNumber + ' · Correct answer: ' + quiz.lastResult.correctAnswer);
      const learnerResult = quiz.lastResult.youWereCorrect === true ? 'Your answer was correct.' : quiz.lastResult.youWereCorrect === false ? 'Your answer was not correct.' : quiz.lastResult.yourChoiceIndex === null ? 'You did not submit an answer.' : '';
      setText('roomQuizRevealText', [learnerResult, quiz.lastResult.explanation, quiz.lastResult.answeredCount + ' learner' + (quiz.lastResult.answeredCount === 1 ? '' : 's') + ' answered.'].filter(Boolean).join(' '));
    } else reveal.classList.add('hidden');
    if (quiz.status !== 'active' || !quiz.currentQuestion) {
      setText('roomQuizQuestionNumber', 'Final results · ' + quiz.questionCount + ' questions');
      setText('roomQuizQuestion', 'Quiz complete — great practice, everyone!');
      setText('roomQuizTimer', 'DONE');
      if ($('roomQuizOptions').dataset.renderKey !== 'complete') { $('roomQuizOptions').dataset.renderKey = 'complete'; $('roomQuizOptions').replaceChildren(); }
      setText('roomQuizFeedback', 'The room leaderboard shows the final scores for this session.');
      setText('roomQuizAnswerCount', '');
      $('advanceRoomQuiz').classList.add('hidden');
      const bar = $('roomQuizProgressFill')?.parentElement;
      if (bar) bar.setAttribute('aria-valuenow', String(quiz.questionCount));
      if (bar) bar.setAttribute('aria-valuemax', String(quiz.questionCount));
      if ($('roomQuizProgressFill')) $('roomQuizProgressFill').style.width = '100%';
      return;
    }
    const question = quiz.currentQuestion;
    setText('roomQuizCategory', [question.category || 'English practice', question.level].filter(Boolean).join(' · '));
    const index = Number(quiz.questionIndex || 0);
    setText('roomQuizQuestionNumber', 'Question ' + (index + 1) + ' of ' + quiz.questionCount + (quiz.type === 'custom' ? ' · Host-created' : ' · English quick quiz'));
    setText('roomQuizQuestion', question.prompt);
    const options = $('roomQuizOptions');
    const optionRenderKey = JSON.stringify([quiz.status, index, question.prompt, question.options, quiz.hasAnswered, quiz.yourChoiceIndex]);
    if (options.dataset.renderKey !== optionRenderKey) {
      options.dataset.renderKey = optionRenderKey;
      options.replaceChildren();
      const tones = ['border-sky-300/25 bg-sky-400/[.06] hover:bg-sky-400/[.14]', 'border-violet-300/25 bg-violet-400/[.06] hover:bg-violet-400/[.14]', 'border-fuchsia-300/25 bg-fuchsia-400/[.06] hover:bg-fuchsia-400/[.14]', 'border-cyan-300/25 bg-cyan-400/[.06] hover:bg-cyan-400/[.14]'];
      question.options.forEach((option, choiceIndex) => {
        const answerButton = button('', 'quiz-choice min-h-12 rounded-xl border px-3 py-3 text-left text-sm font-semibold text-white transition ' + tones[choiceIndex], () => submitRoomQuizAnswer(quiz, choiceIndex), quiz.hasAnswered);
        const label = make('span', 'quiz-choice-letter', String.fromCharCode(65 + choiceIndex));
        const text = make('span', '', option);
        answerButton.append(label, text);
        answerButton.setAttribute('aria-pressed', String(quiz.hasAnswered && quiz.yourChoiceIndex === choiceIndex));
        if (quiz.hasAnswered && quiz.yourChoiceIndex === choiceIndex) answerButton.classList.add('ring-2', 'ring-cyan-300/70');
        options.append(answerButton);
      });
    }
    const allAnswered = Number(quiz.answeredCount || 0) >= Number(quiz.participantCount || 0);
    const seconds = Math.max(0, Math.ceil((Date.parse(quiz.questionEndsAt || '') - Date.now()) / 1000));
    const expired = seconds <= 0;
    setText('roomQuizFeedback', quiz.hasAnswered ? 'Your answer is locked in. Wait for the host to reveal the answer.' : expired ? 'Time is up. Wait for the host to reveal the answer.' : 'Choose one answer before the timer ends. The correct choice is revealed after the round.');
    setText('roomQuizAnswerCount', String(quiz.answeredCount || 0) + '/' + String(quiz.participantCount || 0) + ' answered' + (allAnswered ? ' · ready to reveal' : expired ? ' · timer ended' : ''));
    const advance = $('advanceRoomQuiz');
    advance.classList.toggle('hidden', !isHost);
    advance.disabled = !isHost || (!allAnswered && !expired);
    advance.textContent = index + 1 >= quiz.questionCount ? 'Reveal answer & show results' : 'Reveal answer & next';
    updateQuizClock();
  }
  function syncQuizPolling(room) {
    const quiz = room?.quiz;
    if (!room || quiz?.status !== 'active') {
      clearInterval(quizPollTimer); quizPollTimer = null; quizPollRoomId = ''; quizPollWorking = false;
      return;
    }
    if (quizPollTimer && quizPollRoomId === room.id) return;
    clearInterval(quizPollTimer);
    quizPollRoomId = room.id;
    quizPollTimer = setInterval(async () => {
      if (document.hidden || quizPollWorking || data?.myRoom?.id !== quizPollRoomId) return;
      quizPollWorking = true;
      try {
        const response = await fetch(apiUrl + '?quizRoom=' + encodeURIComponent(quizPollRoomId), { headers: { Authorization: 'Bearer ' + await auth.currentUser.getIdToken() }, cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) { if (response.status === 403 || response.status === 410) { clearInterval(quizPollTimer); quizPollTimer = null; } return; }
        if (result.myRoom?.id === quizPollRoomId && data?.myRoom?.id === quizPollRoomId) {
          const previousMembers = data.myRoom.members || [];
          data.myRoom = { ...result.myRoom, members:(result.myRoom.members || []).map(member => ({
            ...member, avatarURL:member.avatarURL || previousMembers.find(item => item.memberId === member.memberId)?.avatarURL
          })) };
          renderRoomQuiz(result.myRoom);
          syncQuizPolling(result.myRoom);
        }
      } catch (_) {}
      finally { quizPollWorking = false; }
    }, 3000);
  }
  async function call(method, payload) {
    const response = await fetch(apiUrl, {
      method,
      headers: { Authorization: 'Bearer ' + await auth.currentUser.getIdToken(), 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(payload || {}),
      cache: 'no-store'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) { const error = new Error(result.error || 'The room request could not be completed.'); error.status = response.status; throw error; }
    return result;
  }
  function renderRooms(rooms) {
    const target = $('roomList');
    target.replaceChildren();
    const items = (rooms || []).filter(room => !data?.myRoom || room.id !== data.myRoom.id).sort((a, b) => a.id === inviteRoomId ? -1 : b.id === inviteRoomId ? 1 : 0);
    if (!items.length) {
      target.append(make('p', 'muted text-sm', 'No open rooms right now. Start a room above, or check back in a moment.'));
      return;
    }
    items.forEach(room => {
      const card = make('article', 'rounded-xl border ' + (room.id === inviteRoomId ? 'border-cyan-300/60 ring-1 ring-cyan-300/30 ' : 'border-slate-700 ') + 'bg-slate-900/50 p-4');
      const top = make('div', 'flex flex-wrap justify-between gap-2 items-start');
      const titleWrap = make('div', 'min-w-0');
      titleWrap.append(make('p', 'text-[11px] uppercase tracking-wider text-cyan-200 font-black', room.topic || 'Speaking room'));
      titleWrap.append(make('h4', 'font-bold mt-1 break-words', room.title || room.topic || 'Speaking room'));
      top.append(titleWrap, make('span', 'tag text-xs', String(room.seatsLeft) + ' seat' + (room.seatsLeft === 1 ? '' : 's') + ' left'));
      card.append(top);
      if (room.quizActive) card.append(make('span', 'inline-flex rounded-full border border-fuchsia-300/25 bg-fuchsia-400/[.08] px-2.5 py-1 text-[11px] font-bold text-fuchsia-100 mt-2', '⚡ Live quiz in progress'));
      card.append(make('p', 'muted text-xs mt-2', 'Hosted by ' + (room.hostAlias || 'English learner') + ' · ' + (room.level || 'All levels') + ' · ' + room.durationMinutes + ' min'));
      if (room.prompt) card.append(make('p', 'text-sm text-slate-200 mt-3', room.prompt));
      card.append(make('p', 'muted text-xs mt-2', String(room.memberCount) + '/' + String(room.capacity) + ' people · audio only'));
      const levelMismatch = room.level !== 'All levels' && data?.profileLevel && room.level !== data.profileLevel;
      card.append(button(levelMismatch ? 'For ' + room.level + ' learners' : room.seatsLeft ? (room.id === inviteRoomId ? 'Join invited room' : 'Join room') : 'Room full', room.seatsLeft && !levelMismatch && !data?.myRoom ? 'green w-full mt-3' : 'border border-slate-600 w-full mt-3', () => joinRoom(room.id), !room.seatsLeft || !!levelMismatch || !!data?.myRoom));
      target.append(card);
    });
  }
  function renderRoomStage(room) {
    if (!window.LiveParticipants || !room) return;
    window.LiveParticipants.render($('roomLiveStage'), (room.members || []).map(member => ({
      key:'room:' + member.rtcUid, name:member.alias, avatar:member.avatarURL,
      role:(member.isYou ? 'You · ' : '') + member.role + ' · ' + member.level,
      status:member.isYou && joinedRoomId !== room.id ? 'Join audio to connect' : 'In room',
      muted:member.isYou && joinedRoomId === room.id && muted
    })));
  }
  function renderMembers(room) {
    renderRoomStage(room);
    const target = $('roomMembers');
    target.replaceChildren();
    const me = (room.members || []).find(member => member.isYou);
    const isHost = me?.role === 'Host';
    (room.members || []).forEach(member => {
      const item = make('div', 'flex flex-wrap items-center gap-2 rounded-xl border border-slate-600 bg-slate-950/50 px-3 py-2');
      item.append(make('span', 'font-bold text-sm', member.alias + (member.isYou ? ' (you)' : '')));
      item.append(make('span', 'muted text-xs', member.role + ' · ' + member.level));
      if (!member.isYou) {
        if (isHost) item.append(button('Remove', 'border border-rose-400/40 text-rose-200 text-xs px-2 py-1', async () => {
          if (!confirm('Remove this learner from the room?')) return;
          await runAction({ action: 'remove-member', roomId: room.id, memberId: member.memberId });
        }));
        item.append(button(isHost ? 'Block' : 'Block + leave', 'border border-amber-400/30 text-amber-100 text-xs px-2 py-1', async () => {
          if (!confirm(isHost ? 'Block and remove this learner from the room?' : 'Block this learner and leave the shared room?')) return;
          await runAction({ action: 'block-member', roomId: room.id, memberId: member.memberId });
        }));
        item.append(button('Report', 'border border-slate-600 text-xs px-2 py-1', () => reportRoom(member.memberId)));
      }
      target.append(item);
    });
  }
  function setRoomControls(room) {
    const host = (room.members || []).some(member => member.isYou && member.role === 'Host');
    $('endRoomButton').classList.toggle('hidden', !host);
    $('endRoomButton').textContent = 'End room for everyone';
    $('connectRoomAudio').classList.toggle('hidden', joinedRoomId === room.id && !!rtcClient);
    $('muteRoomAudio').classList.toggle('hidden', !(joinedRoomId === room.id && !!rtcClient));
    $('leaveRoomButton').textContent = host ? 'Leave and end room' : 'Leave room';
    $('muteRoomAudio').textContent = muted ? 'Unmute microphone' : 'Mute microphone';
    $('muteRoomAudio').setAttribute('aria-pressed', String(muted));
  }
  function render(dataFromServer) {
    data = dataFromServer;
    $('roomCreateForm').classList.toggle('opacity-50', !!data.myRoom);
    $('createRoomButton').disabled = !!data.myRoom;
    $('activeRoomCard').classList.toggle('hidden', !data.myRoom);
    if (data.myRoom) {
      const room = data.myRoom;
      $('activeRoomTitle').textContent = room.title || room.topic;
      $('activeRoomMeta').textContent = room.topic + ' · Hosted by ' + room.hostAlias + ' · ' + room.memberCount + '/' + room.capacity + ' people · ' + room.level + ' · ' + room.durationMinutes + ' minutes';
      $('activeRoomPrompt').textContent = room.prompt ? 'Opening prompt: ' + room.prompt : 'Choose a simple question and give everyone a chance to speak.';
      renderMembers(room);
      setRoomControls(room);
      startRoomQuestionRotation(room);
      renderRoomQuiz(room);
      syncQuizPolling(room);
      updateCountdown(room);
    } else {
      $('activeRoomPrompt').textContent = '';
      if (joinedRoomId) disconnectAudio();
      $('roomCountdown').textContent = '';
      renderRoomQuiz(null);
      syncQuizPolling(null);
    }
    renderRooms(data.rooms || []);
  }
  function updateCountdown(room) {
    const left = Math.max(0, Math.ceil((Date.parse(room.expiresAt || '') - Date.now()) / 1000));
    $('roomCountdown').textContent = left ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' left' : 'Ending…';
  }
  async function refresh() {
    if (!auth?.currentUser || !auth.currentUser.emailVerified || working || document.hidden) return;
    working = true;
    try {
      const previousId = data?.myRoom?.id || null;
      const result = await call('GET');
      render(result);
      if (previousId && !result.myRoom && joinedRoomId) await disconnectAudio();
    } catch (error) {
      if (error.message !== 'Complete your speaking profile first.') note(error.message, true);
      else note('Complete your speaking profile to create or join rooms.', false);
    } finally { working = false; }
  }
  async function runAction(payload) {
    if (!auth?.currentUser || working) return;
    working = true;
    try {
      const result = await call('POST', payload);
      note(result.message || 'Done.');
      await refreshAfterAction();
    } catch (error) {
      note(error.message, true);
      await refreshAfterAction();
    } finally { working = false; }
  }
  async function refreshAfterAction() {
    try {
      const result = await call('GET');
      render(result);
    } catch (_) {}
  }
  async function loadAgora() {
    if (window.AgoraRTC) return window.AgoraRTC;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://download.agora.io/sdk/release/AgoraRTC_N-4.23.2.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('The audio service could not load.'));
      document.head.appendChild(script);
    });
    return window.AgoraRTC;
  }
  async function audioToken(roomId) {
    const response = await fetch(Englishmates.api('calling-token'), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + await auth.currentUser.getIdToken(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId }),
      cache: 'no-store'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || 'Room audio could not start.');
    return result;
  }
  async function disconnectAudio() {
    window.LiveParticipants?.clear('room:');
    if (window.CallingSpeech) window.CallingSpeech.stop('room');
    stopRoomQuestionRotation();
    if (microphone) { microphone.stop(); microphone.close(); microphone = null; }
    if (rtcClient) { await rtcClient.leave().catch(() => {}); rtcClient = null; }
    remoteTracks.clear();
    joinedRoomId = null;
    muted = false;
    $('connectRoomAudio').textContent = 'Join room audio';
    $('roomAudioStatus').textContent = 'Your microphone stays off until you choose “Join room audio”.';
    if (data?.myRoom) { setRoomControls(data.myRoom); renderRoomStage(data.myRoom); }
  }
  async function connectAudio() {
    const room = data?.myRoom;
    if (!room || joinedRoomId === room.id) return;
    const buttonNode = $('connectRoomAudio');
    buttonNode.disabled = true;
    buttonNode.textContent = 'Connecting…';
    try {
      const AgoraRTC = await loadAgora();
      const credentials = await audioToken(room.id);
      const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
      rtcClient = client;
      client.on('user-published', async (remoteUser, mediaType) => {
        if (client !== rtcClient) return;
        await client.subscribe(remoteUser, mediaType);
        if (mediaType === 'audio' && remoteUser.audioTrack) {
          remoteTracks.set(remoteUser.uid, remoteUser.audioTrack);
          window.LiveParticipants?.setTrack('room:' + remoteUser.uid, remoteUser.audioTrack);
          remoteUser.audioTrack.play();
          remoteUser.audioTrack.setVolume(100);
        }
      });
      client.on('user-unpublished', (remoteUser, mediaType) => {
        if (mediaType === 'audio') { remoteTracks.delete(remoteUser.uid); window.LiveParticipants?.setTrack('room:' + remoteUser.uid, null); }
      });
      client.on('user-left', remoteUser => {
        remoteTracks.delete(remoteUser.uid);
        window.LiveParticipants?.setTrack('room:' + remoteUser.uid, null);
        $('roomAudioStatus').textContent = 'A learner left the audio room.';
      });
      client.on('token-privilege-will-expire', async () => {
        try {
          const fresh = await audioToken(room.id);
          if (client === rtcClient) await client.renewToken(fresh.token);
        } catch (error) { $('roomAudioStatus').textContent = error.message + ' Leave and rejoin the room audio.'; }
      });
      await client.join(credentials.appId, credentials.channel, credentials.token, credentials.uid);
      microphone = await AgoraRTC.createMicrophoneAudioTrack();
      await client.publish([microphone]);
      joinedRoomId = room.id;
      window.LiveParticipants?.setTrack('room:' + credentials.uid, microphone);
      renderRoomStage(room);
      if (window.CallingSpeech) window.CallingSpeech.start(microphone.getMediaStreamTrack(), { roomId: room.id }, text => note(text, /blocked|unavailable|limit/i.test(text)));
      startRoomQuestionRotation(room);
      $('roomAudioStatus').textContent = 'Connected to the topic room · audio only.';
      buttonNode.textContent = 'Audio connected';
      buttonNode.disabled = false;
      setRoomControls(room);
    } catch (error) {
      await disconnectAudio();
      buttonNode.disabled = false;
      buttonNode.textContent = 'Join room audio';
      $('roomAudioStatus').textContent = error.message;
      note(error.message, true);
    }
  }
  async function joinRoom(roomId) {
    if (working) return;
    working = true;
    try {
      const result = await call('POST', { action: 'join-room', roomId });
      note(result.message);
      await refreshAfterAction();
      if (data?.myRoom?.id === roomId) await connectAudio();
    } catch (error) { note(error.message, true); }
    finally { working = false; }
  }
  async function createRoom(event) {
    event.preventDefault();
    const buttonNode = $('createRoomButton');
    if (buttonNode.disabled) return;
    buttonNode.disabled = true;
    try {
      const result = await call('POST', {
        action: 'create-room',
        topic: $('roomTopic').value,
        title: $('roomTitle').value.trim(),
        prompt: $('roomPrompt').value.trim(),
        level: $('roomLevel').value,
        durationMinutes: Number($('roomDuration').value),
        capacity: Number($('roomCapacity').value)
      });
      $('roomCreateForm').reset();
      $('roomLevel').value = 'All levels';
      $('roomDuration').value = '15';
      $('roomCapacity').value = '3';
      note(result.message);
      await refreshAfterAction();
      if (data?.myRoom?.id === result.roomId) await connectAudio();
    } catch (error) { note(error.message, true); }
    finally { buttonNode.disabled = !!data?.myRoom; }
  }
  async function reportRoom(memberId) {
    const reason = prompt('What happened in this room? Choose or describe a reason.');
    if (!reason) return;
    const details = prompt('Optional details. Do not include contact information.') || '';
    await runAction({ action: 'report-room', roomId: data?.myRoom?.id, memberId: memberId || '', reason, details });
  }
  function renumberCustomQuizQuestions() {
    const rows = Array.from($('roomQuizQuestionList').querySelectorAll('[data-custom-quiz-question]'));
    rows.forEach((row, index) => {
      row.querySelector('[data-custom-quiz-title]').textContent = 'Question ' + (index + 1);
      const remove = row.querySelector('[data-remove-custom-question]');
      remove.classList.toggle('hidden', rows.length <= MIN_CUSTOM_QUIZ_QUESTIONS);
      remove.setAttribute('aria-label', 'Remove question ' + (index + 1));
    });
  }
  function addCustomQuizQuestion() {
    const target = $('roomQuizQuestionList');
    if (target.children.length >= 10) { $('roomQuizBuildMessage').textContent = 'A custom quiz can have up to 10 questions.'; return; }
    const row = make('article', 'rounded-xl border border-slate-700 bg-slate-950/50 p-3');
    row.dataset.customQuizQuestion = 'true';
    const top = make('div', 'flex items-center justify-between gap-2');
    top.append(make('h6', 'text-sm font-black text-cyan-100', 'Question ' + (target.children.length + 1)));
    const remove = button('Remove', 'rounded-lg border border-rose-300/25 px-2 py-1 text-xs text-rose-100', () => { row.remove(); renumberCustomQuizQuestions(); });
    remove.dataset.removeCustomQuestion = 'true';
    remove.setAttribute('aria-label', 'Remove question ' + (target.children.length + 1));
    top.append(remove);
    const promptLabel = make('label', 'block text-xs font-bold text-slate-300 mt-3', 'Question text');
    const prompt = document.createElement('textarea');
    prompt.className = 'field w-full rounded-lg px-3 py-2 mt-1'; prompt.rows = 2; prompt.maxLength = 220; prompt.required = true; prompt.placeholder = 'Example: Choose the correct sentence.'; prompt.dataset.quizPrompt = 'true';
    promptLabel.append(prompt);
    const options = make('div', 'grid sm:grid-cols-2 gap-2 mt-2');
    ['A', 'B', 'C', 'D'].forEach((letter, index) => {
      const label = make('label', 'block text-xs font-bold text-slate-400', 'Option ' + letter);
      const input = document.createElement('input');
      input.className = 'field w-full rounded-lg px-3 py-2 mt-1'; input.type = 'text'; input.maxLength = 100; input.required = true; input.placeholder = 'Answer choice ' + letter; input.dataset.quizOption = String(index);
      label.append(input); options.append(label);
    });
    const correctLabel = make('label', 'block text-xs font-bold text-slate-300 mt-3', 'Correct answer');
    const correct = document.createElement('select');
    correct.className = 'field rounded-lg px-3 py-2 mt-1'; correct.dataset.quizCorrect = 'true';
    ['A', 'B', 'C', 'D'].forEach((letter, index) => { const option = document.createElement('option'); option.value = String(index); option.textContent = 'Option ' + letter; correct.append(option); });
    correctLabel.append(correct);
    row.append(top, promptLabel, options, correctLabel);
    target.append(row);
    renumberCustomQuizQuestions();
    $('roomQuizBuildMessage').textContent = '';
    $('roomQuizBuildMessage').className = 'text-sm mt-3';
  }
  function readCustomQuizQuestions() {
    const rows = Array.from($('roomQuizQuestionList').querySelectorAll('[data-custom-quiz-question]'));
    if (rows.length < MIN_CUSTOM_QUIZ_QUESTIONS || rows.length > 10) throw new Error('Add between 3 and 10 questions to your custom quiz.');
    return rows.map((row, index) => {
      const prompt = row.querySelector('[data-quiz-prompt]').value.trim();
      const options = Array.from(row.querySelectorAll('[data-quiz-option]')).sort((a, b) => Number(a.dataset.quizOption) - Number(b.dataset.quizOption)).map(input => input.value.trim());
      const correctIndex = Number(row.querySelector('[data-quiz-correct]').value);
      if (prompt.length < 5 || options.some(option => !option) || new Set(options.map(option => option.toLowerCase())).size !== 4) throw new Error('Question ' + (index + 1) + ' needs a prompt and four different, non-empty choices.');
      return { prompt, options, correctIndex };
    });
  }
  async function startRoomQuiz(custom) {
    const room = data?.myRoom;
    if (!room) return;
    const payload = { action: 'start-room-quiz', roomId: room.id };
    try {
      if (custom) payload.customQuestions = readCustomQuizQuestions();
      $('startRoomQuiz').disabled = true;
      $('startCustomRoomQuiz').disabled = true;
      $('roomQuizBuildMessage').textContent = custom ? 'Starting your custom quiz…' : '';
      const result = await call('POST', payload);
      note(result.message || 'The room quiz has started.');
      $('roomQuizBuildMessage').textContent = '';
      $('roomQuizBuildMessage').className = 'text-sm mt-3';
      await refreshAfterAction();
    } catch (error) {
      note(error.message, true);
      $('roomQuizBuildMessage').textContent = error.message;
      $('roomQuizBuildMessage').className = 'text-sm mt-3 text-rose-300';
      $('startRoomQuiz').disabled = false;
      $('startCustomRoomQuiz').disabled = false;
    }
  }
  async function advanceRoomQuiz() {
    const room = data?.myRoom;
    const quiz = room?.quiz;
    if (!room || !quiz || quiz.status !== 'active' || working) return;
    $('advanceRoomQuiz').disabled = true;
    await runAction({ action: 'advance-room-quiz', roomId: room.id });
  }
  function bind() {
    $('roomCreateForm').addEventListener('submit', createRoom);
    $('refreshRooms').addEventListener('click', refresh);
    $('connectRoomAudio').addEventListener('click', connectAudio);
    $('nextRoomQuestion').addEventListener('click', nextRoomQuestion);
    for (let index = 0; index < MIN_CUSTOM_QUIZ_QUESTIONS; index++) addCustomQuizQuestion();
    $('addRoomQuizQuestion').addEventListener('click', addCustomQuizQuestion);
    $('startRoomQuiz').addEventListener('click', () => startRoomQuiz(false));
    $('startCustomRoomQuiz').addEventListener('click', () => startRoomQuiz(true));
    $('advanceRoomQuiz').addEventListener('click', advanceRoomQuiz);
    $('copyRoomInvite').addEventListener('click', async () => {
      if (!data?.myRoom) return;
      const link = new URL('./community-profile.html', location.href);
      link.searchParams.set('room', data.myRoom.id);
      try { await navigator.clipboard.writeText(link.href); note('Room invite link copied. Learners still need to sign in and join the open room.'); }
      catch (_) { window.prompt('Copy this room invite link:', link.href); }
    });
    $('muteRoomAudio').addEventListener('click', async () => {
      if (!microphone) return;
      muted = !muted;
      try {
        await microphone.setEnabled(!muted);
        $('muteRoomAudio').textContent = muted ? 'Unmute microphone' : 'Mute microphone';
        $('muteRoomAudio').setAttribute('aria-pressed', String(muted));
        $('roomAudioStatus').textContent = muted ? 'Your microphone is muted.' : 'Your microphone is on.';
        renderRoomStage(data?.myRoom);
      } catch (error) { note(error.message, true); }
    });
    $('leaveRoomButton').addEventListener('click', async () => {
      if (!data?.myRoom) return;
      await disconnectAudio();
      await runAction({ action: 'leave-room', roomId: data.myRoom.id });
    });
    $('endRoomButton').addEventListener('click', async () => {
      if (!data?.myRoom || !confirm('End this room for everyone?')) return;
      await disconnectAudio();
      await runAction({ action: 'end-room', roomId: data.myRoom.id });
    });
    $('reportRoomButton').addEventListener('click', () => reportRoom(''));
    auth.onAuthStateChanged(async user => {
      clearInterval(timer); clearInterval(countdownTimer); clearInterval(quizPollTimer); timer = null; countdownTimer = null; quizPollTimer = null; quizPollRoomId = ''; quizPollWorking = false;
      if (!user || !user.emailVerified) { data = null; render({ rooms: [], myRoom: null }); return; }
      await refresh();
      timer = setInterval(async () => {
        if (data?.myRoom) {
          try { await call('POST', { action: 'heartbeat', roomId: data.myRoom.id }); } catch (error) { if ([403, 410].includes(error.status)) { await disconnectAudio(); note(error.message, true); } }
        }
        await refresh();
      }, 12000);
      countdownTimer = setInterval(() => { if (data?.myRoom) updateCountdown(data.myRoom); updateQuizClock(); }, 1000);
    });
  }
  window.addEventListener('calling-speech-blocked', async event => { if (event.detail?.contextType !== 'room' || event.detail?.contextId !== joinedRoomId) return; await disconnectAudio(); note(event.detail?.message || 'Audio access was suspended after repeated Hindi speech detection.', true); });
  window.addEventListener('calling-quota-exhausted', async event => { if (event.detail?.contextType !== 'room' || event.detail?.contextId !== joinedRoomId) return; await disconnectAudio(); note(event.detail?.message || 'Today’s 10 free audio minutes are used. Activate a pass to continue.', true); });
  window.addEventListener('calling-speech-error', async event => { if (event.detail?.contextType !== 'room' || event.detail?.contextId !== joinedRoomId) return; await disconnectAudio(); note(event.detail?.message || 'Live language moderation is unavailable, so audio was stopped.', true); });
  try {
    if (!firebase.apps.length) firebase.initializeApp(cfg);
    auth = firebase.auth();
    bind();
  } catch (_) {
    if ($('roomMessage')) note('The room service could not start. Refresh this page and try again.', true);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
