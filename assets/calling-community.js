(() => {
  'use strict';
  const config = { apiKey: 'AIzaSyCFuF2PBq09cKOHBuoLDoypEgrI1gSmm4c', authDomain: 'englishmates-ratangarh-933f1.firebaseapp.com', projectId: 'englishmates-ratangarh-933f1', storageBucket: 'englishmates-ratangarh-933f1.firebasestorage.app', messagingSenderId: '501474121790', appId: '1:501474121790:web:5097a43a6be4e7bc07996f6' };
  const ADMIN_EMAIL = 'bddayma12@gmail.com';
  const $ = id => document.getElementById(id);
  let auth, state = null, poll = null, agoraClient = null, microphone = null, remoteAudioTrack = null, muted = false, callPaused = false, joinedSessionId = null, lastChatKey = '', avatarPreviewUrl = null, callTopicTimer = null, callTopicSessionId = '', callTopicIndex = 0, battleTicker = null, battleRenderKey = '', battleHistoryKey = '', authModeRegister = true, communityTab = 'profile', communityProfileApproved = false, communityTabTouched = false, communityInitialTabSet = false, feedbackSessionId = '';
  const feedbackDismissedIds = new Set();

  function message(id, text, error = false) { const node = $(id); node.textContent = text || ''; node.className = `text-sm mt-3 ${error ? 'text-rose-300' : 'text-emerald-300'}`; if (text && window.EMUI && ['matchingMessage', 'profileMessage'].includes(id)) window.EMUI.toast(text, error ? 'error' : 'ok'); }
  function friendly(error) { const code = error?.code || ''; const map = { 'auth/email-already-in-use': 'This email already has an account. Please sign in.', 'auth/invalid-email': 'Enter a valid email address.', 'auth/weak-password': 'Choose a password with at least 6 characters.', 'auth/invalid-credential': 'The email or password is incorrect.', 'auth/unauthorized-domain': 'This website domain is not authorized in Firebase Authentication.', 'auth/popup-closed-by-user': 'Google sign-in was cancelled.' }; return map[code] || error?.message || 'Something went wrong. Please try again.'; }
  function show(id, visible) { $(id).classList.toggle('hidden', !visible); }
  function feedbackWasDismissed(id) {
    if (!id || feedbackDismissedIds.has(id)) return true;
    try { if (localStorage.getItem(`englishmates:feedback-dismissed:${id}`) === '1') { feedbackDismissedIds.add(id); return true; } } catch (_) {}
    return false;
  }
  function rememberFeedbackDismissal(id) {
    if (!id) return;
    feedbackDismissedIds.add(id);
    try { localStorage.setItem(`englishmates:feedback-dismissed:${id}`, '1'); } catch (_) {}
  }
  function maybeShowFeedback(data) {
    const recent = data?.recentSession;
    if (data?.session || !recent?.id || recent.status !== 'ended' || recent.hadStarted !== true || recent.activityType === 'quiz-battle' || feedbackWasDismissed(recent.id)) return;
    const dialog = $('feedbackDialog');
    if (dialog.open) return;
    feedbackSessionId = recent.id;
    $('feedbackRating').value = '';
    $('feedbackNote').value = '';
    $('feedbackDialogMessage').textContent = '';
    dialog.showModal();
  }
  function dismissFeedback() {
    rememberFeedbackDismissal(feedbackSessionId);
    if ($('feedbackDialog').open) $('feedbackDialog').close();
  }
  function selectCommunityTab(name, focus = false) {
    const tabs = [...document.querySelectorAll('[data-community-tab]')];
    const panels = [...document.querySelectorAll('[data-community-panel]')];
    const target = tabs.find(tab => tab.dataset.communityTab === name);
    if (!target) return;
    if (!communityProfileApproved && name !== 'profile') {
      $('communityTabMessage').textContent = 'Complete your speaking profile to open the community tabs.';
      $('communityTabMessage').classList.remove('hidden');
      return;
    }
    const callActive = !$('activeCallActions').classList.contains('hidden');
    const roomActive = !$('activeRoomCard').classList.contains('hidden');
    if (callActive && name !== 'practice') {
      $('communityTabMessage').textContent = 'Your call is active. End the call before changing sections.';
      $('communityTabMessage').classList.remove('hidden');
      return;
    }
    if (roomActive && name !== 'rooms') {
      $('communityTabMessage').textContent = 'Your room is active. Leave or end the room before changing sections.';
      $('communityTabMessage').classList.remove('hidden');
      return;
    }
    communityTab = name;
    $('communityTabMessage').textContent = '';
    $('communityTabMessage').classList.add('hidden');
    tabs.forEach(tab => { const active = tab === target; tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1; });
    panels.forEach(panel => panel.classList.toggle('hidden', panel.dataset.communityPanel !== name));
    if (focus) target.focus();
  }
  function refreshCommunityTabs(status) {
    communityProfileApproved = status === 'approved';
    document.querySelectorAll('[data-community-tab]').forEach(tab => { tab.disabled = !communityProfileApproved && tab.dataset.communityTab !== 'profile'; });
    if (!communityProfileApproved) { communityTab = 'profile'; selectCommunityTab('profile'); return; }
    if (!communityInitialTabSet) {
      communityInitialTabSet = true;
      if (!communityTabTouched) communityTab = 'practice';
      const activity = new URLSearchParams(window.location.search).get('activity');
      if (activity === 'room' && !communityTabTouched && $('activeCallActions').classList.contains('hidden')) {
        communityTab = 'rooms';
        requestAnimationFrame(() => {
          if (communityTab === 'rooms') $('topicRooms').scrollIntoView({ block: 'start', behavior: 'auto' });
        });
      }
      if (activity === 'quiz' && !communityTabTouched) {
        requestAnimationFrame(() => {
          if (communityTab === 'practice' && !$('matchingPanel').classList.contains('hidden')) {
            $('joinBattleQueue').scrollIntoView({ block: 'center', behavior: 'auto' });
            $('joinBattleQueue').focus({ preventScroll: true });
          }
        });
      }
    }
    if (!$('activeCallActions').classList.contains('hidden')) communityTab = 'practice';
    else if (!$('activeRoomCard').classList.contains('hidden')) communityTab = 'rooms';
    selectCommunityTab(communityTab);
  }
  function bindCommunityTabs() {
    const tabs = [...document.querySelectorAll('[data-community-tab]')];
    tabs.forEach(tab => {
      tab.addEventListener('click', () => { communityTabTouched = true; selectCommunityTab(tab.dataset.communityTab); });
      tab.addEventListener('keydown', event => {
        const enabled = tabs.filter(item => !item.disabled);
        const current = enabled.indexOf(tab);
        const next = event.key === 'ArrowRight' ? (current + 1) % enabled.length : event.key === 'ArrowLeft' ? (current + enabled.length - 1) % enabled.length : event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault(); communityTabTouched = true; selectCommunityTab(enabled[next].dataset.communityTab, true);
      });
    });
    refreshCommunityTabs('new');
    const menuButton = $('communityMenuButton'), menu = $('communityMenu');
    menuButton.addEventListener('click', () => { const open = menu.classList.contains('hidden'); show('communityMenu', open); menuButton.setAttribute('aria-expanded', String(open)); });
    document.querySelectorAll('[data-community-menu-tab]').forEach(item => item.addEventListener('click', () => {
      const tab = document.querySelector('[data-community-tab="' + item.dataset.communityMenuTab + '"]');
      if (tab && !tab.disabled) tab.click();
      else { $('communityTabMessage').textContent = 'Complete your speaking profile to open the community tabs.'; $('communityTabMessage').classList.remove('hidden'); }
      show('communityMenu', false); menuButton.setAttribute('aria-expanded', 'false');
    }));
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.classList.contains('hidden')) { show('communityMenu', false); menuButton.setAttribute('aria-expanded', 'false'); menuButton.focus(); } });
  }
  function setAuthMode(register) { authModeRegister = register; show('registerForm', register); show('loginForm', !register); show('speechConsentGoogleWrap', true); $('registerTab').className = register ? 'btn primary flex-1' : 'btn flex-1 text-slate-300'; $('loginTab').className = register ? 'btn flex-1 text-slate-300' : 'btn primary flex-1'; message('authMessage', ''); }
  async function token() { return auth.currentUser.getIdToken(); }
  async function api(method, body) { const response = await fetch(Englishmates.api('calling-community'), { method, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }); let data = {}; try { data = await response.json(); } catch (_) {} if (!response.ok || !data.ok) { const error = new Error(data.error || 'Request failed.'); error.status = response.status; throw error; } return data; }
  function isCommunityUser(user) { return !!(user && Array.isArray(user.providerData) && user.providerData.some(provider => ['google.com', 'password'].includes(provider.providerId))); }
  function setViews(user) { const supported = isCommunityUser(user); show('signedOut', !supported); show('verifyEmail', supported && !user.emailVerified); show('communityApp', supported && !!user.emailVerified); show('communityMenuButton', supported && !!user.emailVerified); if (!supported || !user?.emailVerified) { show('communityMenu', false); $('communityMenuButton').setAttribute('aria-expanded', 'false'); } if (user && !supported) message('authMessage', 'Use Google or email and password to sign in.', true); }
  function checkedInterests() { return [...document.querySelectorAll('#interests input:checked')].map(input => input.value); }
  async function compressAvatar() {
    const file = $('avatarInput').files[0];
    if (!file) return null;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Choose a PNG, JPEG, or WebP image under 5 MB.');
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    let edge = 128;
    const draw = () => { const scale = Math.min(edge / bitmap.width, edge / bitmap.height, 1); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale)); canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); };
    const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));
    draw();
    let blob = await encode('image/webp', 0.72);
    if (!blob) blob = await encode('image/jpeg', 0.72);
    if (blob.size > 20000) { edge = 96; draw(); blob = await encode('image/webp', 0.62) || await encode('image/jpeg', 0.62); }
    bitmap.close?.();
    if (!blob || blob.size > 20000) throw new Error('That picture is too detailed. Choose a smaller or simpler image.');
    return await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('The picture could not be prepared.')); reader.readAsDataURL(blob); });
  }
  function statusCopy(status) { return { pending: 'Your profile is activating automatically. Refresh in a moment.', approved: 'Your profile is active. You can safely enter the partner-matching queue.', rejected: 'Community access is blocked. Contact Englishmates if you need help.', suspended: 'Community access is suspended. Please contact Englishmates if you need help.' }[status] || 'Complete your profile to start matching.'; }
  let profileDirty = false, wasQueued = false, wasQueuedMode = 'talk', queueExpiresAt = 0, queueTicker = null;
  let profileWizardStep = 0, profileWizardTouched = false;
  const profileWizardSteps = [
    ['First, what should we call you?', 'Your email and phone stay private. Learners see the speaking name you choose.'],
    ['A quick age check', 'Calling Community is a safe practice space for adults in India.'],
    ['Choose your comfort level', 'There is no test. Pick the level that feels right today; you can update it later.'],
    ['Choose your interests', 'Pick the conversation topics you would enjoy practising with another learner.'],
    ['Set a small speaking goal', 'A sentence is enough. This helps suggest more useful practice.'],
    ['Where do you practise from?', 'Your city and state help match preferences and are not shown on your learner card.'],
    ['Add a little personality', 'A photo and introduction are optional. You can finish without them.']
  ];
  function setProfileWizardStep(index, markTouched = true) {
    const steps = [...document.querySelectorAll('#profileForm [data-profile-step]')];
    profileWizardStep = Math.max(0, Math.min(steps.length - 1, index));
    if (markTouched) profileWizardTouched = true;
    steps.forEach((step, stepIndex) => step.classList.toggle('hidden', stepIndex !== profileWizardStep));
    $('profileStepHeading').textContent = profileWizardSteps[profileWizardStep][0];
    $('profileStepHelp').textContent = profileWizardSteps[profileWizardStep][1];
    $('profileStepCount').textContent = 'Step ' + (profileWizardStep + 1) + ' of ' + steps.length;
    const progress = Math.round(((profileWizardStep + 1) / steps.length) * 100);
    $('profileStepProgress').style.width = progress + '%';
    $('profileStepProgress').parentElement.setAttribute('aria-valuenow', String(profileWizardStep + 1));
    $('profileBack').disabled = profileWizardStep === 0;
    $('profileBack').classList.toggle('opacity-40', profileWizardStep === 0);
    $('profileNext').classList.toggle('hidden', profileWizardStep === steps.length - 1);
    $('saveProfile').classList.toggle('hidden', profileWizardStep !== steps.length - 1);
    $('saveProfile').textContent = state?.profile ? 'Save profile changes' : 'Finish profile';
    if (markTouched) $('profileStepHeading').focus();
  }
  function validateProfileStep(index, report = true) {
    const steps = [...document.querySelectorAll('#profileForm [data-profile-step]')];
    const panel = steps[index];
    if (!panel) return false;
    const controls = [...panel.querySelectorAll('input, select, textarea')].filter(control => !(control.type === 'checkbox' && control.id !== 'adultConfirm'));
    const invalid = controls.find(control => !control.checkValidity());
    if (invalid) {
      if (report) { invalid.reportValidity(); invalid.focus(); }
      return false;
    }
    if (index === 3 && checkedInterests().length === 0) {
      if (report) {
        message('profileMessage', 'Choose at least one topic you would like to practise.', true);
        panel.querySelector('input[type="checkbox"]')?.focus();
      }
      return false;
    }
    if (report) message('profileMessage', '');
    return true;
  }
  function renderProfile(profile) {
    const status = profile?.status || 'new'; show('statusBox', true); $('statusBox').textContent = statusCopy(status); $('statusBox').className = `rounded-2xl p-4 mt-6 text-sm ${status === 'approved' ? 'bg-emerald-500/10 text-emerald-100' : status === 'suspended' || status === 'rejected' ? 'bg-rose-500/10 text-rose-100' : 'bg-amber-500/10 text-amber-100'}`;
    show('matchingPanel', status === 'approved'); refreshCommunityTabs(status); if (!profile) { renderBattleHistory([]); return; }
    renderBattleHistory(profile.recentQuizBattles || []);
    if (profileDirty) return; // the learner is editing: a background refresh must not reset their choices
    const fields = { fullName: 'fullName', alias: 'alias', age: 'age', city: 'city', state: 'state', level: 'level', preferredLanguage: 'language', locationPreference: 'locationPreference', goals: 'goals', intro: 'intro' };
    Object.entries(fields).forEach(([key, id]) => { if (profile[key] !== undefined) $(id).value = profile[key] || ''; });
    document.querySelectorAll('#interests input').forEach(input => { input.checked = (profile.interests || []).includes(input.value); }); $('adultConfirm').checked = true; $('saveProfile').textContent = status === 'approved' ? 'Update profile' : 'Save profile'; if (profile.avatarURL) { $('avatarPreview').src = profile.avatarURL; show('avatarPreviewWrap', true); } $('speechConsentProfile').checked = profile.speechConsent === true; if (profile.speechConsent !== true) { setProfileWizardStep(6, false); $('statusBox').textContent += ' Please review and accept the live speech moderation consent to continue audio calls.'; }
  }
  function avatarInitial(name) { return Array.from(String(name || 'P').trim())[0]?.toUpperCase() || 'P'; }
  function setAvatar(id, name, url) { const node = $(id); node.replaceChildren(); const safe = /^data:image\/(?:webp|png|jpeg);base64,/i.test(url || '') || /^https:\/\/(?:[^/]+\.)?googleusercontent\.com\//i.test(url || '') || /^https:\/\/firebasestorage\.googleapis\.com\//i.test(url || ''); if (safe) { const image = document.createElement('img'); image.src = url; image.alt = ''; image.className = 'h-full w-full rounded-full object-cover'; node.append(image); } else node.textContent = avatarInitial(name); }
  function renderMessages(session) {
    const target = $('chatMessages');
    const items = Array.isArray(session?.messages) ? session.messages : [];
    const key = `${session?.id || ''}:${items.map(item => item.id).join(',')}`;
    if (key === lastChatKey) return;
    lastChatKey = key;
    target.replaceChildren();
    if (!items.length) { target.textContent = 'No messages yet.'; return; }
    for (const item of items) {
      const bubble = document.createElement('article');
      bubble.className = `rounded-xl px-3 py-2 max-w-[90%] ${item.fromMe ? 'ml-auto bg-violet-500/20' : 'mr-auto bg-white/10'}`;
      const sender = document.createElement('p');
      sender.className = 'text-[11px] font-bold text-violet-200';
      sender.textContent = item.fromMe ? 'You' : (session.partner?.alias || 'Partner');
      const body = document.createElement('p');
      body.className = 'text-sm text-slate-100 whitespace-pre-wrap break-words';
      body.textContent = item.text || '';
      bubble.append(sender, body);
      target.append(bubble);
    }
    target.scrollTop = target.scrollHeight;
  }
  function renderBattleHistory(items) {
    const target = $('quizBattleHistory');
    if (!target) return;
    const battles = Array.isArray(items) ? items.slice(0, 20) : [];
    const key = JSON.stringify(battles);
    if (key === battleHistoryKey) return;
    battleHistoryKey = key;
    target.replaceChildren();
    if (!battles.length) { const empty = document.createElement('p'); empty.className = 'muted text-sm'; empty.textContent = 'Completed quiz battles will appear here.'; target.append(empty); return; }
    for (const battle of battles) {
      const card = document.createElement('article');
      const outcome = ['win', 'loss', 'draw'].includes(battle.outcome) ? battle.outcome : 'draw';
      card.className = `rounded-xl border p-4 ${outcome === 'win' ? 'border-emerald-300/25 bg-emerald-400/[.06]' : outcome === 'loss' ? 'border-rose-300/20 bg-rose-400/[.05]' : 'border-amber-300/20 bg-amber-400/[.05]'}`;
      const heading = document.createElement('div'); heading.className = 'flex flex-wrap items-center justify-between gap-2';
      const title = document.createElement('h4'); title.className = 'font-black text-white'; title.textContent = outcome === 'win' ? '🏆 Victory' : outcome === 'loss' ? 'Quiz complete' : '🤝 Draw';
      const score = document.createElement('p'); score.className = 'text-lg font-black tabular-nums text-cyan-100'; score.textContent = `${Number(battle.score || 0)} – ${Number(battle.opponentScore || 0)}`;
      heading.append(title, score);
      const opponent = document.createElement('p'); opponent.className = 'text-sm text-slate-200 mt-2'; opponent.textContent = `Opponent: ${battle.partnerAlias || 'Learner'}`;
      const date = document.createElement('p'); date.className = 'text-xs text-slate-400 mt-1';
      const parsed = Date.parse(battle.completedAt || ''); date.textContent = Number.isNaN(parsed) ? '10-question English Battle' : new Date(parsed).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      card.append(heading, opponent, date); target.append(card);
    }
  }
  async function submitBattleAnswer(battle, choiceIndex) {
    if (!state?.session || !battle || battle.status !== 'active' || battle.hasAnswered) return;
    try {
      $('quizBattleFeedback').textContent = 'Locking your answer…';
      [...$('quizBattleOptions').querySelectorAll('button')].forEach(button => { button.disabled = true; });
      await api('POST', { action: 'submit-battle-answer', questionIndex: battle.questionIndex, choiceIndex });
      $('quizBattleFeedback').textContent = 'Answer locked in. Wait for your opponent or the 15-second timer.';
      await refreshDashboard();
    } catch (error) {
      $('quizBattleFeedback').textContent = error.message;
      await refreshDashboard();
    }
  }
  function renderQuizSummary(summary) {
    const target = $('quizBattleSkillSummary');
    if (!target) return;
    target.replaceChildren();
    if (!summary?.total) return;
    const title = document.createElement('h5');
    title.textContent = 'Your practice snapshot';
    const total = document.createElement('p');
    total.textContent = summary.correct + ' of ' + summary.total + ' correct in this round. Difficulty groups give a practice signal, not a formal level assessment.';
    target.append(title, total);
    const levels = document.createElement('div');
    levels.className = 'quiz-skill-levels';
    (summary.levels || []).forEach(group => {
      const row = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = group.name + ' · ' + group.correct + '/' + group.total;
      const track = document.createElement('span');
      track.className = 'quiz-skill-track';
      const fill = document.createElement('span');
      fill.style.width = Math.round(100 * group.correct / group.total) + '%';
      track.append(fill); row.append(label, track); levels.append(row);
    });
    target.append(levels);
    const details = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = 'See results by topic';
    const list = document.createElement('ul');
    (summary.topics || []).forEach(group => {
      const item = document.createElement('li');
      item.textContent = group.name + ' · ' + group.correct + '/' + group.total;
      list.append(item);
    });
    details.append(heading, list); target.append(details);
  }
  function renderQuizBattle(battle) {
    const card = $('quizBattleCard');
    show('quizBattleCard', !!battle);
    if (!battle) { clearInterval(battleTicker); battleTicker = null; battleRenderKey = ''; return; }
    const question = battle.currentQuestion;
    const category = $('quizBattleCategory');
    if (category) category.textContent = [question?.category || 'English practice', question?.level].filter(Boolean).join(' · ');
    const reveal = ['revealing', 'completed'].includes(battle.status);
    $('quizBattleQuestionNumber').textContent = battle.status === 'completed' ? 'Final score · 10 questions' : `Question ${Math.min(10, Number(battle.questionNumber || 1))} of ${Number(battle.questionCount || 10)}`;
    const progress = card.querySelector('[role="progressbar"]');
    if (progress) progress.setAttribute('aria-valuenow', String(battle.status === 'completed' ? 10 : Math.min(10, Number(battle.questionNumber || 1) - (reveal ? 0 : 1))));
    $('quizBattleProgress').style.width = `${(battle.status === 'completed' ? 100 : Math.min(10, Number(battle.questionNumber || 1) - (reveal ? 0 : 1)) * 10)}%`;
    $('quizBattleQuestion').textContent = question?.prompt || (battle.status === 'completed' ? 'The English Battle is complete.' : 'Loading the next question…');
    const statusKey = JSON.stringify([state?.session?.id, battle.status, battle.questionIndex, battle.hasAnswered, battle.currentQuestion, battle.scores, battle.myChoiceIndex, battle.myPoints, battle.winnerIsMe, battle.isDraw]);
    if (statusKey !== battleRenderKey) {
      battleRenderKey = statusKey;
      const scores = $('quizBattleScores'); scores.replaceChildren();
      (battle.scores || []).forEach((entry, index) => {
        const scoreCard = document.createElement('div');
        scoreCard.className = `flex items-center justify-between gap-3 rounded-xl border p-3 ${entry.isMe ? 'border-cyan-300/30 bg-cyan-400/[.08]' : 'border-violet-300/25 bg-violet-400/[.08]'}`;
        const name = document.createElement('span'); name.className = 'min-w-0 truncate text-sm font-bold text-white'; name.textContent = `${entry.isMe ? 'You' : (entry.alias || 'Opponent')}${entry.isMe ? '' : ' · opponent'}`;
        const value = document.createElement('span'); value.className = 'text-xl font-black tabular-nums text-cyan-100'; value.textContent = String(Number(entry.score || 0));
        scoreCard.append(name, value); scores.append(scoreCard);
      });
      const options = $('quizBattleOptions'); options.replaceChildren();
      const tones = ['border-cyan-300/25 bg-cyan-400/[.08] hover:bg-cyan-400/20', 'border-violet-300/25 bg-violet-400/[.08] hover:bg-violet-400/20', 'border-amber-300/25 bg-amber-400/[.08] hover:bg-amber-400/20', 'border-fuchsia-300/25 bg-fuchsia-400/[.08] hover:bg-fuchsia-400/20'];
      (question?.options || []).forEach((choice, index) => {
        const answer = document.createElement('button');
        answer.type = 'button';
        answer.className = `quiz-choice min-h-14 rounded-xl border px-3 py-3 text-left text-sm font-bold text-white transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 ${tones[index]}`;
        const letter = document.createElement('span'); letter.className = 'quiz-choice-letter'; letter.textContent = String.fromCharCode(65 + index);
        const label = document.createElement('span'); label.textContent = choice;
        answer.append(letter, label);
        answer.disabled = battle.status !== 'active' || battle.hasAnswered;
        if (reveal) {
          if (index === question?.correctIndex) answer.className += ' !border-emerald-300/60 !bg-emerald-400/20';
          else if (index === battle.myChoiceIndex) answer.className += ' !border-rose-300/50 !bg-rose-400/15';
          else answer.className += ' opacity-60';
        } else if (battle.hasAnswered) answer.classList.add('opacity-60', 'cursor-not-allowed');
        answer.setAttribute('aria-pressed', String(reveal && index === battle.myChoiceIndex));
        answer.addEventListener('click', () => submitBattleAnswer(battle, index));
        options.append(answer);
      });
      show('quizBattleResult', battle.status === 'completed');
      if (battle.status === 'completed') {
        $('quizBattleResultTitle').textContent = battle.isDraw ? '🤝 It’s a draw!' : battle.winnerIsMe ? '🏆 You won the English Battle!' : 'Quiz complete — your opponent won this round.';
        const scoreText = (battle.scores || []).map(entry => `${entry.isMe ? 'You' : (entry.alias || 'Opponent')}: ${Number(entry.score || 0)} points`).join(' · ');
        $('quizBattleResultText').textContent = `${scoreText}. Your result is saved in History.`;
        renderQuizSummary(battle.skillSummary);
        show('quizBattleRematch', true);
      } else show('quizBattleResult', false);
      if (battle.status === 'revealing') {
        const correct = question?.options?.[question?.correctIndex] || 'the correct option';
        const answered = Number.isInteger(battle.myChoiceIndex);
        const correctForMe = answered && battle.myChoiceIndex === question?.correctIndex;
        const resultText = !answered ? 'Time expired — no answer was submitted.' : correctForMe ? `Correct! +${battle.myPoints || 0} points.` : 'Not quite — 0 points this round.';
        $('quizBattleFeedback').textContent = `${resultText} Correct answer: ${correct}. ${question?.explanation || ''}`;
      } else if (battle.status === 'active' && battle.hasAnswered) {
        $('quizBattleFeedback').textContent = 'Your answer is locked in. Waiting for your opponent or the timer.';
      } else if (battle.status === 'active') {
        $('quizBattleFeedback').textContent = 'Choose one answer before the 15-second timer ends.';
      } else if (battle.status === 'completed') $('quizBattleFeedback').textContent = '';
    }
    const paintTimer = () => {
      if (battle.status === 'active') {
        const remaining = Math.max(0, Math.ceil((Date.parse(battle.questionEndsAt || '') - Date.now()) / 1000));
        $('quizBattleTimer').textContent = `${remaining}s`;
        $('quizBattleTimer').classList.toggle('text-rose-200', remaining <= 5);
      } else if (battle.status === 'revealing') $('quizBattleTimer').textContent = 'REVEAL';
      else $('quizBattleTimer').textContent = battle.status === 'completed' ? 'DONE' : 'READY';
    };
    clearInterval(battleTicker);
    paintTimer();
    if (battle.status === 'active') battleTicker = setInterval(paintTimer, 250);
  }
  const CALL_TOPIC_QUESTIONS = [
    "What small habit makes your day better?",
    "If you could visit any place in India, where would you go and why?",
    "What skill would you like to learn this year?",
    "Which book, film, or song has stayed with you, and why?",
    "What does a perfect weekend look like for you?",
    "What is one thing you are proud of learning?",
    "Would you rather live near the mountains or the sea? Why?",
    "What makes someone a good friend?",
    "What is one change that could make your neighbourhood better?",
    "Which job or career would you like to understand better?",
    "What is the kindest thing someone has done for you?",
    "If you could have dinner with any person from history, whom would you choose?",
    "Which technology has made your everyday life easier?",
    "What celebration or tradition do you enjoy most, and why?",
    "Do you prefer planning ahead or being spontaneous?",
    "What advice would you give someone who is learning English?",
    "What is one goal you hope to reach in the next year?",
    "What new experience would you like to try?"
  ];
  function questionSeed(value, length) {
    let hash = 0;
    for (const character of String(value || '')) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    return hash % length;
  }
  function paintCallTopic() {
    $('callTopicQuestion').textContent = CALL_TOPIC_QUESTIONS[callTopicIndex];
    $('callTopicCounter').textContent = 'Question ' + (callTopicIndex + 1) + ' of ' + CALL_TOPIC_QUESTIONS.length + ' · New question about every 2 minutes';
  }
  function nextCallTopic() {
    if (!callTopicSessionId) return;
    callTopicIndex = (callTopicIndex + 1) % CALL_TOPIC_QUESTIONS.length;
    paintCallTopic();
  }
  function stopCallTopicRotation() {
    clearInterval(callTopicTimer);
    callTopicTimer = null;
    callTopicSessionId = '';
    show('callTopicCard', false);
  }
  function startCallTopicRotation(session) {
    const connected = !!session && session.activityType !== 'quiz-battle' && session.status === 'active' && joinedSessionId === session.id && !!agoraClient;
    if (!connected) { show('callTopicCard', false); return; }
    if (callTopicSessionId !== session.id) {
      clearInterval(callTopicTimer);
      callTopicSessionId = session.id;
      callTopicIndex = questionSeed(session.id, CALL_TOPIC_QUESTIONS.length);
      paintCallTopic();
      callTopicTimer = setInterval(() => {
        if (joinedSessionId === session.id && agoraClient && !callPaused && !document.hidden) nextCallTopic();
      }, 120000);
    }
    show('callTopicCard', true);
  }
  function renderCallStage(session) {
    if (!session || session.status !== 'active' || !window.LiveParticipants) return;
    const me = state?.profile || {}, partner = session.partner || {};
    const quiz = session.activityType === 'quiz-battle';
    window.LiveParticipants.render($('callLiveStage'), [
      { key:'call:self', name:me.alias || 'You', avatar:me.avatarURL, role:'You · ' + (me.level || 'Learner'), status:quiz ? 'Playing quiz' : 'In session', muted:!!microphone && (muted || callPaused) },
      { key:'call:partner', name:partner.alias || 'Practice partner', avatar:partner.avatarURL, role:'Partner · ' + (partner.level || 'Learner'), status:quiz ? 'Playing quiz' : 'In session', muted:!!session.pausedByPartner }
    ]);
  }
  function syncCallControls(session) {
    const joined = joinedSessionId === session.id && !!agoraClient;
    const ownPaused = !!session.pausedByMe, partnerPaused = !!session.pausedByPartner;
    callPaused = ownPaused || partnerPaused;
    if (microphone) microphone.setEnabled(!muted && !callPaused).catch(() => {});
    if (remoteAudioTrack) remoteAudioTrack.setVolume(callPaused ? 0 : 100);
    show('startAudio', !joined);
    show('muteCall', joined);
    show('pauseCall', joined);
    $('muteCall').textContent = muted ? 'Unmute microphone' : 'Mute microphone';
    $('muteCall').setAttribute('aria-pressed', String(muted));
    $('pauseCall').textContent = ownPaused ? 'Resume call' : partnerPaused ? 'Partner paused' : 'Pause call';
    $('pauseCall').disabled = partnerPaused && !ownPaused;
    $('callAudioStatus').textContent = ownPaused ? 'Call paused by you' : partnerPaused ? 'Your partner paused the call' : joined ? 'Connected · audio only' : session.activityType === 'quiz-battle' ? 'Quiz matched · audio is optional' : 'Both accepted · join audio when ready';
    renderCallStage(session);
    startCallTopicRotation(session);
  }
  function renderMatching(data) {
    $('onlineCount').textContent = `${data.onlineLearners || 0} learner${data.onlineLearners === 1 ? '' : 's'} currently waiting to match. Conversation and Quiz Battle matching stay separate.`;
    const queue = data.queue, session = data.session;
    show('leaveQueue', !!queue);
    $('joinQueue').disabled = !!queue || !!session;
    $('joinQueue').classList.toggle('opacity-60', !!queue || !!session);
    $('joinBattleQueue').disabled = !!queue || !!session;
    $('joinBattleQueue').classList.toggle('opacity-60', !!queue || !!session);
    $('joinQueue').querySelector('span').textContent = queue?.mode === 'talk' ? 'Searching for a talk partner…' : '📞 Talk with a stranger';
    $('joinBattleQueue').querySelector('span').textContent = queue?.mode === 'quiz-battle' ? 'Searching for an opponent…' : 'English Battle';
    show('queueStatus', !!queue);
    clearInterval(queueTicker);
    if (queue) {
      wasQueued = true; wasQueuedMode = queue.mode || 'talk'; queueExpiresAt = Date.parse(queue.expiresAt) || (Date.now() + 300000);
      const tick = () => {
        const left = Math.min(300, Math.max(0, Math.round((queueExpiresAt - Date.now()) / 1000)));
        const activity = queue.mode === 'quiz-battle' ? 'Looking for another learner who chose English Battle…' : 'Looking for a partner who is online right now…';
        $('queueStatus').innerHTML = '<span class="em-spinner"></span> ' + activity + ' <b>' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + '</b> left. Keep this page open — your match will appear here.';
      };
      tick(); queueTicker = setInterval(tick, 1000);
    } else if (wasQueued) {
      wasQueued = false;
      if (!session) message('matchingMessage', wasQueuedMode === 'quiz-battle' ? 'No quiz opponent was available this time. Try again in a minute.' : 'No compatible learner was online this time. Try again in a minute, or invite one of your connections.', true);
    }
    show('callCard', !!session);
    maybeShowFeedback(data);
    if (!session) {
      lastChatKey = '';
      $('chatMessages').replaceChildren();
      renderQuizBattle(null);
      if (joinedSessionId) leaveAudio();
      return;
    }
    const partner = session.partner || {};
    const alias = partner.alias || 'Practice partner';
    const details = $('partnerDetails'); details.replaceChildren();
    const nameLine = document.createElement('span'); nameLine.textContent = alias + (partner.level ? ' · ' + partner.level : ''); details.appendChild(nameLine);
    const extra = [partner.introduction, (partner.interests || []).join(', ')].filter(Boolean).join(' — ');
    if (extra) { const line = document.createElement('span'); line.className = 'block text-xs font-normal text-slate-300 mt-1'; line.textContent = extra; details.appendChild(line); }
    setAvatar('partnerAvatar', alias, partner.avatarURL);

    const accepted = !!session.acceptedByMe, active = session.status === 'active';
    const isBattle = session.activityType === 'quiz-battle';
    $('callTitle').textContent = active ? (isBattle ? 'Your English Battle is live' : 'Your audio call is ready') : accepted ? (isBattle ? 'Waiting for your opponent to accept' : 'Waiting for your partner to accept') : (isBattle ? 'You have an English Battle invitation' : 'You have a practice invitation');
    $('callTiming').textContent = active ? (isBattle ? '10 questions · 15 seconds each · correct quick answers earn bonus points. Optional audio is available.' : 'You can pause or end the call at any time.') : (isBattle ? 'Accept within 90 seconds. The battle starts once both learners accept.' : 'Both learners must accept within 90 seconds.');
    $('acceptCall').textContent = isBattle ? 'Accept English Battle' : 'Accept call';
    $('startAudio').textContent = isBattle ? 'Join optional audio' : 'Join audio call';
    show('partnerIdentity', !active);
    show('inviteActions', !active && ['invited', 'accepted'].includes(session.status) && !accepted);
    show('activeCallActions', active);
    if (active) { syncCallControls(session); renderMessages(session); renderQuizBattle(isBattle ? session.quizBattle : null); }
    else renderQuizBattle(null);
  }
  let dashboardRequest = null, quizRequest = null, lastDashboardAt = 0, pollRunning = false;
  async function refreshDashboard() {
    if (!auth?.currentUser?.emailVerified) return;
    if (quizRequest) await quizRequest;
    if (dashboardRequest) return dashboardRequest;
    dashboardRequest = (async () => {
      try { state = await api('GET'); lastDashboardAt = Date.now(); renderProfile(state.profile); if (state.profile?.status === 'approved') renderMatching(state); }
      catch (error) { if (error.status === 404) { state = { profile: null }; renderProfile(null); return; } message('profileMessage', error.message, true); }
    })();
    try { await dashboardRequest; } finally { dashboardRequest = null; }
  }
  async function refreshQuizBattle() {
    if (dashboardRequest) return dashboardRequest;
    if (quizRequest) return quizRequest;
    const sessionId = state?.session?.id;
    if (!sessionId || !auth?.currentUser?.emailVerified) return;
    quizRequest = (async () => {
      try {
        const url = new URL(Englishmates.api('calling-community'), location.href);
        url.searchParams.set('quiz', '1');
        const response = await fetch(url, { headers: { Authorization: 'Bearer ' + await token() }, cache: 'no-store' });
        const result = await response.json();
        if (!response.ok || !result.ok) return;
        if (state?.session?.id !== sessionId || result.sessionId !== sessionId || !result.quizBattle) return;
        state.session.quizBattle = result.quizBattle;
        renderQuizBattle(result.quizBattle);
      } catch (_) { /* The next poll can recover from a temporary connection failure. */ }
    })();
    try { await quizRequest; } finally { quizRequest = null; }
  }
  async function pollDashboard() {
    if (pollRunning) return;
    pollRunning = true;
    try {
      if (!document.hidden) {
        const activeQuiz = state?.session?.activityType === 'quiz-battle' && ['active', 'revealing'].includes(state.session.quizBattle?.status);
        if (activeQuiz && Date.now() - lastDashboardAt < 12000) await refreshQuizBattle();
        else await refreshDashboard();
      }
    } finally {
      pollRunning = false;
      const activeQuiz = state?.session?.activityType === 'quiz-battle' && ['active', 'revealing'].includes(state.session.quizBattle?.status);
      clearTimeout(poll);
      poll = setTimeout(pollDashboard, activeQuiz ? 1500 : state?.session || state?.queue ? 4000 : 15000);
    }
  }
  window.addEventListener('calling-speech-blocked', async event => { if (event.detail?.contextType !== 'session' || event.detail?.contextId !== joinedSessionId) return; await leaveAudio(); message('matchingMessage', event.detail?.message || 'Audio access blocked after repeated Hindi speech detection.', true); });
  window.addEventListener('calling-quota-exhausted', async event => { if (event.detail?.contextType !== 'session' || event.detail?.contextId !== joinedSessionId) return; await leaveAudio(); message('matchingMessage', event.detail?.message || 'Today’s 10 free minutes are used. Choose a Calling Community pass to continue.', true); });
  window.addEventListener('calling-speech-error', async event => { if (event.detail?.contextType !== 'session' || event.detail?.contextId !== joinedSessionId) return; await leaveAudio(); message('matchingMessage', event.detail?.message || 'Live language moderation is unavailable, so audio was stopped.', true); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && auth?.currentUser?.emailVerified) { clearTimeout(poll); pollDashboard(); } });
  function startPolling() { clearTimeout(poll); pollDashboard(); }
  async function sendVerification(user) { await user.sendEmailVerification({ url: `${location.origin}/community-profile.html`, handleCodeInApp: false }); }
  async function signOut() { try { if (state?.session) await api('POST', { action: 'end-call' }); else if (state?.queue) await api('POST', { action: 'leave-queue' }); } catch (_) {} await leaveAudio(); clearTimeout(poll); await auth.signOut(); }
  async function action(actionName, extra = {}) { const result = await api('POST', { action: actionName, ...extra }); if (actionName !== 'pause-call') message('matchingMessage', result.message); await refreshDashboard(); return result; }
  async function rematchQuizBattle() {
    const button = $('quizBattleRematch');
    button.disabled = true; button.textContent = 'Finding an opponent…';
    try {
      await leaveAudio();
      if (state?.session) await api('POST', { action: 'end-call' });
      const result = await api('POST', { action: 'join-queue', mode: 'quiz-battle' });
      message('matchingMessage', result.message || 'Searching for another English Battle opponent.');
      await refreshDashboard();
    } catch (error) { message('matchingMessage', error.message, true); }
    finally { button.disabled = false; button.textContent = 'Find another opponent'; }
  }
  async function loadAgora() { if (window.AgoraRTC) return window.AgoraRTC; await new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = 'https://download.agora.io/sdk/release/AgoraRTC_N-4.23.2.js'; script.onload = resolve; script.onerror = () => reject(new Error('The audio service could not load.')); document.head.appendChild(script); }); return window.AgoraRTC; }
  async function leaveAudio() { window.LiveParticipants?.clear('call:'); if (window.CallingSpeech) window.CallingSpeech.stop('session'); stopCallTopicRotation(); if (microphone) { microphone.stop(); microphone.close(); microphone = null; } if (agoraClient) { await agoraClient.leave().catch(() => {}); agoraClient = null; } remoteAudioTrack = null; joinedSessionId = null; muted = false; callPaused = false; show('startAudio', true); show('muteCall', false); show('pauseCall', false); $('startAudio').disabled = false; $('startAudio').textContent = 'Join audio call'; $('muteCall').textContent = 'Mute microphone'; $('pauseCall').textContent = 'Pause call'; }
  async function audioCredentials(sessionId) { const response = await fetch(Englishmates.api('calling-token'), { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) }); const data = await response.json(); if (!response.ok || !data.ok) throw new Error(data.error || 'Audio could not start.'); return data; }
  async function joinAudio() {
    try {
      const session = state?.session;
      if (!session || session.status !== 'active') throw new Error('The call is not ready yet.');
      if (joinedSessionId === session.id) return;
      $('startAudio').disabled = true;
      $('startAudio').textContent = 'Connecting…';
      const AgoraRTC = await loadAgora();
      const data = await audioCredentials(session.id);
      agoraClient = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
      agoraClient.on('user-published', async (remoteUser, mediaType) => {
        await agoraClient.subscribe(remoteUser, mediaType);
        if (mediaType === 'audio') {
          remoteAudioTrack = remoteUser.audioTrack;
          window.LiveParticipants?.setTrack('call:partner', remoteAudioTrack);
          remoteAudioTrack.play();
          remoteAudioTrack.setVolume(callPaused ? 0 : 100);
        }
      });
      agoraClient.on('user-unpublished', (remoteUser, mediaType) => {
        if (mediaType === 'audio' && remoteAudioTrack === remoteUser.audioTrack) { remoteAudioTrack = null; window.LiveParticipants?.setTrack('call:partner', null); }
      });
      agoraClient.on('user-left', () => { remoteAudioTrack = null; window.LiveParticipants?.setTrack('call:partner', null); message('matchingMessage', 'Your partner disconnected. You can wait or end the call.'); });
      agoraClient.on('token-privilege-will-expire', async () => {
        try { const renewed = await audioCredentials(session.id); await agoraClient.renewToken(renewed.token); }
        catch (_) { message('matchingMessage', 'Audio token renewal failed. Please end the call and try again.', true); }
      });
      await agoraClient.join(data.appId, data.channel, data.token, null);
      microphone = await AgoraRTC.createMicrophoneAudioTrack();
      await agoraClient.publish([microphone]);
      joinedSessionId = session.id;
      window.LiveParticipants?.setTrack('call:self', microphone);
      if (window.CallingSpeech) window.CallingSpeech.start(microphone.getMediaStreamTrack(), { sessionId: session.id }, text => message('matchingMessage', text, /blocked|unavailable|limit/i.test(text)));
      $('startAudio').disabled = false;
      $('startAudio').textContent = 'Audio connected';
      syncCallControls(state?.session || session);
      message('matchingMessage', 'Audio call connected. Your microphone and speaker controls are ready.');
    } catch (error) {
      const failedSessionId = state?.session?.id;
      if (failedSessionId) {
        const category = error?.name === 'NotAllowedError' || /microphone|permission/i.test(error.message) ? 'microphone-permission' : /token/i.test(error.message) ? 'token' : /service|load/i.test(error.message) ? 'audio-service' : 'audio-network';
        fetch(Englishmates.api('calling-partners'), { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'record-call-failure', sessionId: failedSessionId, category }), keepalive: true }).catch(() => {});
      }
      await leaveAudio();
      $('startAudio').disabled = false;
      $('startAudio').textContent = 'Join audio call';
      message('matchingMessage', error.message, true);
    }
  }

  async function initialise() {
    bindCommunityTabs();
    try { if (!firebase.apps.length) firebase.initializeApp(config); auth = firebase.auth(); } catch (error) { message('authMessage', 'Firebase could not start. Please check the site configuration.', true); return; }
    if (new URLSearchParams(window.location.search).get('account') === 'login') setAuthMode(false);
    $('registerTab').addEventListener('click', () => setAuthMode(true)); $('loginTab').addEventListener('click', () => setAuthMode(false));
    $('registerForm').addEventListener('submit', async event => { event.preventDefault(); if (!$('speechConsentSignup').checked) { message('authMessage', 'Accept the speech moderation consent before creating an account.', true); return; } $('speechConsentProfile').checked = true; try { const result = await auth.createUserWithEmailAndPassword($('registerEmail').value.trim(), $('registerPassword').value); await result.user.updateProfile({ displayName: $('registerName').value.trim() }); await sendVerification(result.user); message('authMessage', 'Account created. Check your inbox for the verification link.'); } catch (error) { message('authMessage', friendly(error), true); } });
    $('loginForm').addEventListener('submit', async event => { event.preventDefault(); try { await auth.signInWithEmailAndPassword($('loginEmail').value.trim(), $('loginPassword').value); } catch (error) { message('authMessage', friendly(error), true); } });
    $('googleSignIn').addEventListener('click', async () => { if (!$('speechConsentSignup').checked) { message('authMessage', 'Accept the live speech moderation consent before continuing with Google.', true); return; } $('speechConsentProfile').checked = true; try { const provider = new firebase.auth.GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' }); await auth.signInWithPopup(provider); } catch (error) { message('authMessage', friendly(error), true); } });
    $('resetPassword').addEventListener('click', async () => { try { const email = $('loginEmail').value.trim(); if (!email) throw new Error('Enter your email address first.'); await auth.sendPasswordResetEmail(email); message('authMessage', 'Password reset email sent.'); } catch (error) { message('authMessage', friendly(error), true); } });
    $('resendVerification').addEventListener('click', async () => { try { await sendVerification(auth.currentUser); message('verifyMessage', 'A new verification email was sent.'); } catch (error) { message('verifyMessage', friendly(error), true); } });
    $('refreshVerification').addEventListener('click', async () => { try { await auth.currentUser.reload(); if (auth.currentUser.emailVerified) { setViews(auth.currentUser); await refreshDashboard(); } else message('verifyMessage', 'We cannot see verification yet. Open the link in your email, then try again.', true); } catch (error) { message('verifyMessage', friendly(error), true); } });
    document.querySelectorAll('.signOut').forEach(button => button.addEventListener('click', signOut));
    $('avatarInput').addEventListener('change', () => { const file = $('avatarInput').files[0]; if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl); if (!file) return; avatarPreviewUrl = URL.createObjectURL(file); $('avatarPreview').src = avatarPreviewUrl; show('avatarPreviewWrap', true); });
    ['input', 'change'].forEach(type => $('profileForm').addEventListener(type, () => { profileDirty = true; }));
    $('profileNext').addEventListener('click', () => {
      if (validateProfileStep(profileWizardStep)) setProfileWizardStep(profileWizardStep + 1);
    });
    $('profileBack').addEventListener('click', () => {
      message('profileMessage', '');
      setProfileWizardStep(profileWizardStep - 1);
    });
    $('profileForm').addEventListener('submit', async event => {
      event.preventDefault();
      if (profileWizardStep < profileWizardSteps.length - 1) {
        if (validateProfileStep(profileWizardStep)) setProfileWizardStep(profileWizardStep + 1);
        return;
      }
      for (let index = 0; index < profileWizardSteps.length; index++) {
        if (!validateProfileStep(index, false)) {
          setProfileWizardStep(index);
          validateProfileStep(index, true);
          return;
        }
      }
      if (!$('adultConfirm').checked) { setProfileWizardStep(1); return message('profileMessage', 'Confirm that you are 18 or older and in India.', true); }
      if (!$('speechConsentProfile').checked) { setProfileWizardStep(6); return message('profileMessage', 'Accept the live speech transcription consent to save your profile and use community audio.', true); }
      const saveButton = $('saveProfile');
      saveButton.disabled = true;
      saveButton.textContent = 'Saving…';
      try {
        const profile = {
          fullName: $('fullName').value, alias: $('alias').value, age: $('age').value,
          city: $('city').value, state: $('state').value, level: $('level').value,
          preferredLanguage: $('language').value, locationPreference: $('locationPreference').value,
          interests: checkedInterests(), goals: $('goals').value, intro: $('intro').value, speechConsent: $('speechConsentProfile').checked === true
        };
        const avatarDataUrl = await compressAvatar();
        if (avatarDataUrl) profile.avatarDataUrl = avatarDataUrl;
        const result = await api('POST', { action: state?.profile ? 'update-profile' : 'register-profile', profile });
        message('profileMessage', result.message);
        profileDirty = false;
        profileWizardTouched = false;
        setProfileWizardStep(0, false);
        if (window.EMUI) window.EMUI.toast('Profile saved ✓');
        await refreshDashboard();
      } catch (error) { message('profileMessage', error.message, true); }
      finally {
        saveButton.disabled = false;
        saveButton.textContent = state?.profile ? 'Save profile changes' : 'Finish profile';
      }
    });
    $('joinQueue').addEventListener('click', () => action('join-queue', { mode: 'talk' }).catch(error => message('matchingMessage', error.message, true)));
    $('joinBattleQueue').addEventListener('click', () => action('join-queue', { mode: 'quiz-battle' }).catch(error => message('matchingMessage', error.message, true)));
    $('quizBattleRematch').addEventListener('click', rematchQuizBattle);
    $('leaveQueue').addEventListener('click', () => action('leave-queue').catch(error => message('matchingMessage', error.message, true)));
    $('acceptCall').addEventListener('click', () => action('accept-call').catch(error => message('matchingMessage', error.message, true)));
    $('declineCall').addEventListener('click', () => action('decline-call').catch(error => message('matchingMessage', error.message, true)));
    $('endCall').addEventListener('click', async () => { $('endCall').disabled = true; await leaveAudio(); try { await action('end-call'); } catch (error) { message('matchingMessage', error.message, true); } finally { $('endCall').disabled = false; } });
    $('startAudio').addEventListener('click', joinAudio);
    $('nextCallTopic').addEventListener('click', nextCallTopic);
    $('muteCall').addEventListener('click', async () => { muted = !muted; try { if (microphone) await microphone.setEnabled(!muted && !callPaused); $('muteCall').textContent = muted ? 'Unmute microphone' : 'Mute microphone'; $('muteCall').setAttribute('aria-pressed', String(muted)); renderCallStage(state?.session); message('matchingMessage', muted ? 'Microphone muted.' : 'Microphone on.'); } catch (error) { message('matchingMessage', error.message, true); } });
    $('pauseCall').addEventListener('click', () => { const session = state?.session; if (!session) return; action('pause-call', { paused: !session.pausedByMe }).catch(error => message('matchingMessage', error.message, true)); });
    $('chatForm').addEventListener('submit', async event => { event.preventDefault(); const input = $('chatInput'), text = input.value.trim(), button = $('sendChat'); if (!text) return; button.disabled = true; try { await api('POST', { action: 'send-message', message: text }); input.value = ''; message('chatStatus', 'Message sent.'); await refreshDashboard(); } catch (error) { message('chatStatus', error.message, true); } finally { button.disabled = false; input.focus(); } });
    $('blockPartner').addEventListener('click', async () => { if (confirm('Block this learner and end the call?')) { await leaveAudio(); action('block-current-partner').catch(error => message('matchingMessage', error.message, true)); } });
    $('reportPartner').addEventListener('click', () => action('report-current-partner', { reason: $('reportReason').value, details: $('reportDetails').value }).catch(error => message('matchingMessage', error.message, true)));
    $('dismissFeedback').addEventListener('click', dismissFeedback);
    $('closeFeedback').addEventListener('click', dismissFeedback);
    $('feedbackDialog').addEventListener('cancel', () => rememberFeedbackDismissal(feedbackSessionId));
    $('feedbackDialog').addEventListener('close', () => { rememberFeedbackDismissal(feedbackSessionId); feedbackSessionId = ''; });
    $('feedbackDialog').addEventListener('click', event => { if (event.target === $('feedbackDialog')) dismissFeedback(); });
    $('sendFeedback').addEventListener('click', async () => {
      const sessionId = feedbackSessionId, rating = $('feedbackRating').value, button = $('sendFeedback');
      if (!sessionId) { $('feedbackDialogMessage').textContent = 'This conversation is no longer available for feedback.'; return; }
      if (!rating) { $('feedbackDialogMessage').textContent = 'Choose a rating, or select Not now.'; return; }
      button.disabled = true; button.textContent = 'Sending…';
      try {
        const result = await api('POST', { action: 'submit-feedback', sessionId, rating, note: $('feedbackNote').value });
        rememberFeedbackDismissal(sessionId);
        $('feedbackDialog').close();
        message('matchingMessage', result.message);
        await refreshDashboard();
      } catch (error) { $('feedbackDialogMessage').textContent = error.message; }
      finally { button.disabled = false; button.textContent = 'Send feedback'; }
    });
    auth.onAuthStateChanged(async user => { if (!user) { profileDirty = false; profileWizardTouched = false; setProfileWizardStep(0, false); } if (user) await user.reload(); if (user && !isCommunityUser(user)) { await auth.signOut(); setViews(null); message('authMessage', 'Use Google or email and password to sign in.', true); return; } setViews(user); if (!user) return; $('identity').textContent = user.emailVerified ? 'Verified Englishmates learner' : 'Email verification required'; if ((user.email || '').toLowerCase() === ADMIN_EMAIL) show('adminLink', true); if (user.emailVerified) { await refreshDashboard(); startPolling(); } });
  }
  initialise();
})();
