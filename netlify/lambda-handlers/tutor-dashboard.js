const admin = require('firebase-admin');
const crypto = require('crypto');
const cors = require('../lib/cors');

function db() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('Tutor services are not configured yet.');
    const projectId = process.env.FIREBASE_PROJECT_ID || 'englishmates-ratangarh-933f1';
    admin.initializeApp({
      credential: admin.credential.cert(JSON.parse(raw)),
      projectId,
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || projectId + '.firebasestorage.app'
    });
  }
  return admin.firestore();
}
const reply = (statusCode, payload) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  body: JSON.stringify(payload)
});
const clean = (v, max = 120) => String(v || '').trim().slice(0, max);
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'));
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const suffix = process.env.CONTEXT === 'production' ? '' : 'Preview';
const TUTORS = 'tutorApplications' + suffix;
const GOOGLE_CONNECTIONS = 'tutorGoogleConnections' + suffix;
const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/calendar.events';
const MAX_INTRO_VIDEO_SECONDS = 60;
async function tutorStoragePlaybackUrl(path){
  const expectedPrefix=suffix?'tutor-media-preview/':'tutor-media/';
  if(!/^(tutor-media|tutor-media-preview)\/[A-Za-z0-9_-]{8,128}\/intro-video\/[a-f0-9]{36}\.(mp4|webm|mov)$/i.test(String(path||''))||!String(path).startsWith(expectedPrefix))return '';
  const file=admin.storage().bucket().file(path),[metadata]=await file.getMetadata();
  const contentType=String(metadata.contentType||'').toLowerCase(),size=Number(metadata.size||0);
  if(size<1||size>60*1024*1024||!['video/mp4','video/webm','video/quicktime'].includes(contentType))return '';
  const [url]=await file.getSignedUrl({version:'v4',action:'read',expires:Date.now()+30*60*1000,responseDisposition:'inline; filename="Englishmates-introduction"'});
  return url;
}
function encryptionKey(){const k=process.env.GOOGLE_TOKEN_ENCRYPTION_KEY||'';if(!/^[a-f0-9]{64}$/i.test(k))throw new Error('Google Meet integration is not configured: token encryption key is missing.');return Buffer.from(k,'hex');}
function googleOAuthConfig(){const clientId=clean(process.env.GOOGLE_CLIENT_ID,300),clientSecret=clean(process.env.GOOGLE_CLIENT_SECRET,500),tokenKey=String(process.env.GOOGLE_TOKEN_ENCRYPTION_KEY||'').trim(),configuredRedirectUri=String(process.env.GOOGLE_REDIRECT_URI||'').trim(),netlifyOrigin=String(process.env.CONTEXT==='production'?process.env.URL:(process.env.DEPLOY_PRIME_URL||process.env.URL)||'').trim(),redirectSource=netlifyOrigin||configuredRedirectUri;const missing=[];if(!clientId)missing.push('GOOGLE_CLIENT_ID');if(!clientSecret)missing.push('GOOGLE_CLIENT_SECRET');if(!redirectSource)missing.push('GOOGLE_REDIRECT_URI (or Netlify URL)');if(!/^[a-f0-9]{64}$/i.test(tokenKey))missing.push('GOOGLE_TOKEN_ENCRYPTION_KEY (64 hexadecimal characters)');if(missing.length)throw new Error('Google OAuth configuration is incomplete for this deploy. Missing: '+missing.join(', ')+'.');let parsed;try{parsed=new URL(redirectSource);}catch{throw new Error('GOOGLE_REDIRECT_URI must be a valid HTTPS site URL.');}if(parsed.protocol!=='https:'||parsed.username||parsed.password)throw new Error('GOOGLE_REDIRECT_URI must use an HTTPS site URL without credentials.');const redirectUri=parsed.origin+'/.netlify/functions/google-oauth';return {clientId,clientSecret,redirectUri};}
function publicDashboardUrl(value){
 try{
  const url=new URL(String(value||'')),path=url.pathname.replace(/\/+$/,'');
  const githubPages=url.origin==='https://englishmates.github.io'&&path==='/englishmates_2_8_videos_unique_registration/teacher-dashboard.html';
  const netlifyDashboard=/^https:\/\/(?:englishmates-?ratangarh|deploy-preview-\d+--englishmates-?ratangarh)\.netlify\.app$/i.test(url.origin)&&path==='/teacher-dashboard.html';
  if(!githubPages&&!netlifyDashboard)return '';
  return url.origin+path;
 }catch{return '';}
}
function mediaUrlForTutor(value,uid,label){const url=clean(value,1600);if(!url)return '';try{const parsed=new URL(url),path=decodeURIComponent(parsed.pathname);if(parsed.protocol!=='https:'||parsed.hostname!=='firebasestorage.googleapis.com'||!path.includes('/o/tutor-media/'+uid+'/'))throw new Error();return url;}catch{throw new Error(label+' must be uploaded from your Englishmates profile media form.');}}
function streamConfig(){
 const accountId=process.env.CLOUDFLARE_STREAM_ACCOUNT_ID,apiToken=process.env.CLOUDFLARE_STREAM_API_TOKEN,customerHost=String(process.env.CLOUDFLARE_STREAM_CUSTOMER_HOST||'').trim().toLowerCase();
 if(!accountId||!apiToken||!/^([a-z0-9.-]+)\.cloudflarestream\.com$/.test(customerHost))throw Object.assign(new Error('Secure tutor video hosting is not configured. Add the Cloudflare Stream settings in Netlify.'),{status:503});
 return {accountId,apiToken,customerHost};
}
function streamAllowedOrigins(){
 const raw=process.env.CONTEXT==='production'?[process.env.URL]:[process.env.DEPLOY_PRIME_URL||process.env.URL];
 return Array.from(new Set(raw.map(value=>{try{return new URL(value).hostname.toLowerCase();}catch(_){return '';}}).filter(Boolean)));
}
async function streamApi(path,options={}){
 const config=streamConfig(),headers={Authorization:'Bearer '+config.apiToken};let body;
 if(options.body!==undefined){headers['Content-Type']='application/json';body=JSON.stringify(options.body);}
 const result=await fetch('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(config.accountId)+'/stream'+path,{method:options.method||'GET',headers,body});
 let payload={};try{payload=await result.json();}catch(_){}
 if(!result.ok||payload.success!==true){console.error('Tutor intro Stream API error:',result.status);throw Object.assign(new Error('Secure tutor video provider could not complete the request.'),{status:502});}
 return payload.result||{};
}
async function tutorStreamPlaybackUrl(uid,durationSeconds=MAX_INTRO_VIDEO_SECONDS){
 if(!/^[a-f0-9]{24,64}$/i.test(String(uid||'')))return '';
 const video=await streamApi('/'+encodeURIComponent(uid));
 if(video.requireSignedURLs!==true||video.readyToStream!==true)return '';
 const tokenResult=await streamApi('/'+encodeURIComponent(uid)+'/token',{method:'POST',body:{exp:Math.floor(Date.now()/1000)+Math.max(20*60,Math.min(60*60,Math.ceil(Number(durationSeconds)||MAX_INTRO_VIDEO_SECONDS)+15*60)),downloadable:false}});
 const token=clean(tokenResult.token,4096);if(!token)throw Object.assign(new Error('Secure tutor video provider returned an invalid playback token.'),{status:502});
 const {customerHost}=streamConfig();return 'https://'+customerHost+'/'+encodeURIComponent(token)+'/iframe';
}
function decryptToken(value){const [iv,tag,data]=String(value||'').split('.');const d=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(iv,'base64url'));d.setAuthTag(Buffer.from(tag,'base64url'));return Buffer.concat([d.update(Buffer.from(data,'base64url')),d.final()]).toString();}
async function createMeetEvent(store,tutor,booking,bookingRef,session=booking,sessionIndex=0,totalSessions=1){
 const conn=await store.collection(GOOGLE_CONNECTIONS).doc(tutor.id).get();if(!conn.exists||!conn.data().refreshToken)throw Object.assign(new Error('Connect your Google Calendar before confirming bookings.'),{status:409});
 const refreshToken=decryptToken(conn.data().refreshToken);
 const oauth=googleOAuthConfig();
 const tokenRes=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:oauth.clientId,client_secret:oauth.clientSecret,refresh_token:refreshToken,grant_type:'refresh_token'})});
 const tokenData=await tokenRes.json();if(!tokenRes.ok||!tokenData.access_token)throw new Error('Google authorization expired. Reconnect Google Calendar.');
  const eventId='em'+crypto.createHash('sha256').update(bookingRef.id+'|'+sessionIndex).digest('hex').slice(0,40);
  const start=new Date(session.date+'T'+session.startTime+':00+05:30'),end=new Date(session.date+'T'+session.endTime+':00+05:30');
  const seriesLabel=totalSessions>1?' (class '+(sessionIndex+1)+' of '+totalSessions+')':'';
  const payload={id:eventId,summary:'Englishmates 30-minute session with '+clean(booking.studentName,90)+seriesLabel,description:'Englishmates tutoring session. Booking ID: '+bookingRef.id+seriesLabel, start:{dateTime:start.toISOString(),timeZone:'Asia/Kolkata'},end:{dateTime:end.toISOString(),timeZone:'Asia/Kolkata'},attendees:[{email:booking.email}],conferenceData:{createRequest:{requestId:eventId,conferenceSolutionKey:{type:'hangoutsMeet'}}}};
 let eventRes=await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all',{method:'POST',headers:{Authorization:'Bearer '+tokenData.access_token,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 let eventData=await eventRes.json();if(eventRes.status===409){eventRes=await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events/'+eventId,{headers:{Authorization:'Bearer '+tokenData.access_token}});eventData=await eventRes.json();}
 if(!eventRes.ok)throw new Error('Google Calendar could not create the meeting. Reconnect your Google account and try again.');
 let meetLink=eventData.hangoutLink||eventData.conferenceData?.entryPoints?.find(x=>x.entryPointType==='video')?.uri;
 for(let attempt=0;!meetLink&&attempt<5;attempt++){
  await new Promise(resolve=>setTimeout(resolve,1000));
  const poll=await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events/'+eventId,{headers:{Authorization:'Bearer '+tokenData.access_token}});
  if(poll.ok){eventData=await poll.json();meetLink=eventData.hangoutLink||eventData.conferenceData?.entryPoints?.find(x=>x.entryPointType==='video')?.uri;}
 }
 if(!meetLink)throw new Error('Google Calendar has not finished generating the Meet link. Please retry in a moment.');
 return {meetLink,googleEventId:eventData.id};
}
async function refundTutorBooking(store,booking,bookingRef,reason){
 const paymentId=clean(booking.paymentId,100),amountPaise=Math.round(Number(booking.amountPaise)||0),orderId=clean(booking.paymentOrderId,100);
 const paymentRef=store.collection('tutorBookingPayments'+suffix).doc(orderId);
 if(!paymentId||amountPaise<=0){await bookingRef.update({refundStatus:'attention_required',refundMessage:'Paid booking is missing its verified payment reference.',updatedAt:admin.firestore.FieldValue.serverTimestamp()});return 'attention_required';}
 const claim=await store.runTransaction(async tx=>{const snap=await tx.get(bookingRef);if(!snap.exists)throw Object.assign(new Error('Paid class request not found.'),{status:404});const current=snap.data(),status=clean(current.refundStatus,30);if(['processed','pending','requested','attention_required'].includes(status))return {claimed:false,status};tx.update(bookingRef,{refundStatus:'requested',updatedAt:admin.firestore.FieldValue.serverTimestamp()});return {claimed:true,status:'requested'};});
 if(!claim.claimed)return claim.status;
 try{
  const key=process.env.RAZORPAY_KEY_ID,secret=process.env.RAZORPAY_KEY_SECRET;if(!key||!secret)throw new Error('Razorpay credentials are not available to this deploy.');
  const response=await fetch('https://api.razorpay.com/v1/payments/'+encodeURIComponent(paymentId)+'/refund',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},body:JSON.stringify({amount:amountPaise,notes:{bookingId:bookingRef.id,reason:clean(reason,100)}})});
  const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error?.description||'Razorpay refund failed.');
  const status=data.status==='processed'?'processed':'pending';
  await Promise.all([bookingRef.update({refundStatus:status,refundId:clean(data.id,100),refundRequestedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()}),paymentRef.set({refundStatus:status,refundId:clean(data.id,100),refundRequestedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true})]);
  return status;
 }catch(error){console.error('Tutor booking refund:',bookingRef.id,error.message);await Promise.all([bookingRef.update({refundStatus:'attention_required',refundMessage:'Refund needs admin follow-up in Razorpay.',updatedAt:admin.firestore.FieldValue.serverTimestamp()}),paymentRef.set({refundStatus:'attention_required',refundMessage:'Refund needs admin follow-up in Razorpay.'},{merge:true}).catch(()=>{})]);return 'attention_required';}
}
const SCHEDULES = 'tutorWeeklyAvailability' + suffix;
const BLOCKS = 'tutorAvailabilityBlocks' + suffix;
const BOOKINGS = 'tutorBookings' + suffix;
const DAY_KEYS = ['mon','tue','wed','thu','fri','sat','sun'];

async function approvedTutor(event) {
  const headers = event.headers || {};
  const token = String(headers.authorization || headers.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) throw Object.assign(new Error('Please sign in with your approved tutor account.'), { status: 401 });
  const decoded = await admin.auth().verifyIdToken(token);
  if (!decoded.email || !decoded.email_verified) throw Object.assign(new Error('Please verify your tutor email first.'), { status: 403 });
  const snapshot = await db().collection(TUTORS)
    .where('email', '==', decoded.email.toLowerCase())
    .where('status', '==', 'approved').limit(1).get();
  if (snapshot.empty) throw Object.assign(new Error('Your tutor profile is not approved yet. Please contact Englishmates.'), { status: 403 });
  return { id: snapshot.docs[0].id, ...snapshot.docs[0].data(), uid: decoded.uid, email: decoded.email.toLowerCase() };
}

function validateSchedule(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Please provide a valid weekly schedule.');
  const schedule = {};
  for (const key of Object.keys(input)) {
    if (!DAY_KEYS.includes(key)) throw new Error('Invalid weekday in your schedule.');
  }
  for (const day of DAY_KEYS) {
    const ranges = input[day] || [];
    if (!Array.isArray(ranges) || ranges.length > 4) throw new Error('Add up to four availability windows per weekday.');
    if (!ranges.length) continue;
    const normalized=ranges.map(range=>({start:clean(range.start,5),end:clean(range.end,5)})).sort((a,b)=>a.start.localeCompare(b.start));
    for(let index=0;index<normalized.length;index++){
      const {start,end}=normalized[index],startMinutes=Number(start.slice(0,2))*60+Number(start.slice(3)),endMinutes=Number(end.slice(0,2))*60+Number(end.slice(3));
      if(!timePattern.test(start)||!timePattern.test(end)||start>=end||endMinutes-startMinutes<30)throw new Error('Check the start and end times. Each availability window must be at least 30 minutes.');
      if(index&&normalized[index-1].end>start)throw new Error('Availability windows on the same day must not overlap.');
    }
    schedule[day] = normalized;
  }
  return schedule;
}

exports.handler = async event => {
  try {
    const store = db();
    const tutor = await approvedTutor(event);
    if (event.httpMethod === 'GET') {
      const [scheduleDoc, blockSnapshot, bookingSnapshot] = await Promise.all([
        store.collection(SCHEDULES).doc(tutor.id).get(),
        store.collection(BLOCKS).where('tutorId', '==', tutor.id).limit(120).get(),
        store.collection(BOOKINGS).where('tutorId', '==', tutor.id).limit(100).get()
      ]);
      const blocks = blockSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
        .sort((a,b) => String(a.date).localeCompare(String(b.date)));
      const bookings = bookingSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
        .filter(booking => booking.status !== 'payment_pending' && !(booking.status === 'pending' && booking.paymentStatus !== 'paid'))
        .sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')));
      let introVideoPlaybackUrl = '',introVideoPlaybackType='';
      if(clean(tutor.introVideoUid,80)){
        introVideoPlaybackUrl=await tutorStreamPlaybackUrl(clean(tutor.introVideoUid,80),Number(tutor.introVideoDurationSeconds)||MAX_INTRO_VIDEO_SECONDS).catch(()=>'');
        if(introVideoPlaybackUrl)introVideoPlaybackType='cloudflare';
      }else if(clean(tutor.introVideoStoragePath,500)){
        introVideoPlaybackUrl=await tutorStoragePlaybackUrl(clean(tutor.introVideoStoragePath,500)).catch(error=>{console.error('Tutor intro Storage playback unavailable:',error.message);return '';});
        if(introVideoPlaybackUrl)introVideoPlaybackType='storage';
      }
      return reply(200, {
        ok: true,
        tutorName: clean(tutor.name, 90),
        photoUrl: clean(tutor.photoUrl, 1600),
        introVideoUid: clean(tutor.introVideoUid, 80),
        introVideoPlaybackUrl,
        introVideoPlaybackType,
        hasLegacyIntroVideo: Boolean(tutor.introVideoUrl && !tutor.introVideoUid),
        introVideoDurationSeconds: Math.min(MAX_INTRO_VIDEO_SECONDS, Math.max(0, Number(tutor.introVideoDurationSeconds) || 0)),
        introVideoWidth: Math.max(0, Math.min(20000, Math.round(Number(tutor.introVideoWidth) || 0))),
        introVideoHeight: Math.max(0, Math.min(20000, Math.round(Number(tutor.introVideoHeight) || 0))),
        schedule: scheduleDoc.exists ? scheduleDoc.data().schedule || {} : {},
         classSeriesCounts: Array.isArray(tutor.classSeriesCounts)?tutor.classSeriesCounts.map(Number).filter(count=>[4,8,12].includes(count)):[],
        blocks,
        bookings,
        googleConnected: (await store.collection(GOOGLE_CONNECTIONS).doc(tutor.id).get()).exists
      });
    }
    if (event.httpMethod !== 'POST') return reply(405, { ok: false, error: 'Method not allowed.' });
    const body = JSON.parse(event.body || '{}');

    if (body.action === 'connect-google') {
      const oauth=googleOAuthConfig();
      const state=crypto.randomBytes(32).toString('hex');
      await store.collection('googleOAuthStates'+suffix).doc(state).set({tutorId:tutor.id,returnUrl:publicDashboardUrl(body.returnUrl),createdAt:admin.firestore.FieldValue.serverTimestamp(),expiresAt:Date.now()+10*60*1000});
      const params=new URLSearchParams({client_id:oauth.clientId,redirect_uri:oauth.redirectUri,response_type:'code',scope:GOOGLE_SCOPES,access_type:'offline',prompt:'consent',include_granted_scopes:'true',state});
      return reply(200,{ok:true,authUrl:'https://accounts.google.com/o/oauth2/v2/auth?'+params.toString()});
    }

    if (body.action === 'create-intro-video-upload') {
      const origins=streamAllowedOrigins();
      if(!origins.length)throw Object.assign(new Error('Netlify must provide the site URL before protected tutor videos can be uploaded.'),{status:503});
      const expiresAt=Date.now()+15*60*1000;
      const created=await streamApi('/direct_upload',{method:'POST',body:{maxDurationSeconds:MAX_INTRO_VIDEO_SECONDS+2,expiry:new Date(expiresAt).toISOString(),requireSignedURLs:true,allowedOrigins:origins}});
      const uid=clean(created.uid,80),uploadURL=clean(created.uploadURL,500);
      if(!/^[a-f0-9]{24,64}$/i.test(uid)||!uploadURL.startsWith('https://upload.videodelivery.net/'))throw Object.assign(new Error('Secure video provider returned an invalid upload session.'),{status:502});
      await store.collection('tutorVideoUploads'+suffix).doc(uid).set({uid,tutorId:tutor.id,tutorUid:tutor.uid,allowedOrigins:origins,createdAt:Date.now(),expiresAt});
      return reply(200,{ok:true,uid,uploadURL});
    }

    if (body.action === 'update-profile-media') {
      const hasPhoto=Object.prototype.hasOwnProperty.call(body,'photoUrl'),hasVideo=Object.prototype.hasOwnProperty.call(body,'introVideoUid');
      if(!hasPhoto&&!hasVideo)return reply(400,{ok:false,error:'Choose a profile photo or secure intro video first.'});
      const patch={updatedAt:admin.firestore.FieldValue.serverTimestamp(),updatedBy:tutor.uid};
      let pendingVideoRef=null;
      if(hasPhoto)patch.photoUrl=mediaUrlForTutor(body.photoUrl,tutor.uid,'Profile photo');
      if(hasVideo){
        const uid=clean(body.introVideoUid,80),seconds=Number(body.introVideoDurationSeconds),videoWidth=Math.round(Number(body.introVideoWidth)),videoHeight=Math.round(Number(body.introVideoHeight)),ratio=videoWidth/videoHeight;
        if(!/^[a-f0-9]{24,64}$/i.test(uid))throw Object.assign(new Error('Upload your introduction through this dashboard first.'),{status:400});
        if(!Number.isFinite(seconds)||seconds<=0||seconds>MAX_INTRO_VIDEO_SECONDS)throw Object.assign(new Error('Your intro video must be no longer than 60 seconds.'),{status:400});
        if(!Number.isSafeInteger(videoWidth)||!Number.isSafeInteger(videoHeight)||videoWidth<1||videoHeight<1||videoWidth>20000||videoHeight>20000||ratio<.2||ratio>5)throw Object.assign(new Error('Could not read the introduction video orientation. Please choose the video again.'),{status:400});
        const pendingRef=store.collection('tutorVideoUploads'+suffix).doc(uid),pendingSnap=await pendingRef.get(),pending=pendingSnap.exists?pendingSnap.data():null;
        if(!pending||pending.tutorId!==tutor.id||pending.tutorUid!==tutor.uid||Number(pending.expiresAt||0)<Date.now())throw Object.assign(new Error('This secure upload expired or does not belong to your tutor account. Please upload again.'),{status:403});
        const video=await streamApi('/'+encodeURIComponent(uid));
        if(video.requireSignedURLs!==true)throw Object.assign(new Error('This video is not protected by signed playback.'),{status:409});
        patch.introVideoUid=uid;patch.introVideoDurationSeconds=Math.round(seconds*10)/10;patch.introVideoWidth=videoWidth;patch.introVideoHeight=videoHeight;
        patch.introVideoUrl=admin.firestore.FieldValue.delete();
        pendingVideoRef=pendingRef;
      }
      await store.collection(TUTORS).doc(tutor.id).set(patch,{merge:true});
      if(pendingVideoRef)await pendingVideoRef.delete();
      return reply(200,{ok:true,message:'Tutor profile media saved.'});
    }

    if (body.action === 'save-weekly-schedule') {
      const schedule = validateSchedule(body.schedule);
      await store.collection(SCHEDULES).doc(tutor.id).set({
        tutorId: tutor.id,
        tutorEmail: tutor.email,
        timezone: 'Asia/Kolkata',
        schedule,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
      return reply(200, { ok: true, message: 'Weekly schedule saved.' });
    }

    if(body.action==='save-class-series'){
      if(!Array.isArray(body.classSeriesCounts))throw Object.assign(new Error('Choose the class package lengths you want to offer.'),{status:400});
      const counts=[...new Set(body.classSeriesCounts.map(Number))];
      if(counts.some(count=>![4,8,12].includes(count)))throw Object.assign(new Error('Choose only 4, 8 or 12 weekly classes.'),{status:400});
      await store.collection(TUTORS).doc(tutor.id).set({classSeriesCounts:counts.sort((a,b)=>a-b),classSeriesUpdatedAt:admin.firestore.FieldValue.serverTimestamp(),classSeriesUpdatedBy:tutor.uid},{merge:true});
      return reply(200,{ok:true,message:'Weekly class package options saved.'});
    }

    if (body.action === 'block-date') {
      const date = clean(body.date, 10);
      const reason = clean(body.reason, 100);
      if (!isDate(date)) return reply(400, { ok: false, error: 'Choose a valid date.' });
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      if (date < today) return reply(400, { ok: false, error: 'You cannot block a date in the past.' });
      const ref = store.collection(BLOCKS).doc(tutor.id + '_' + date);
      await ref.set({
        tutorId: tutor.id,
        date,
        reason,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
      return reply(200, { ok: true });
    }

    if (body.action === 'update-booking-status') {
      const bookingId = clean(body.bookingId, 180);
      const status = clean(body.status, 20).toLowerCase();
      if (!bookingId || !['confirmed','rejected','cancelled'].includes(status)) return reply(400, { ok: false, error: 'Invalid booking update.' });
      const ref = store.collection(BOOKINGS).doc(bookingId);
      const booking = await ref.get();
      if (!booking.exists || booking.data().tutorId !== tutor.id) return reply(404, { ok: false, error: 'Booking request not found.' });
      if(status==='confirmed'){
        const claim=await store.runTransaction(async tx=>{
          const snap=await tx.get(ref);if(!snap.exists||snap.data().tutorId!==tutor.id)throw Object.assign(new Error('Booking request not found.'),{status:404});
          const current=snap.data();if(current.status==='confirmed'&&current.meetLink)return {already:true,current};
          if(current.status!=='pending')throw Object.assign(new Error('Only a paid pending request can be confirmed.'),{status:409});
          if(current.paymentStatus!=='paid'||!current.paymentId||Number(current.amountPaise)<=0)throw Object.assign(new Error('This request has no verified session payment. Do not confirm it; ask the student to submit a new paid booking request.'),{status:409});
          tx.update(ref,{status:'confirming',confirmStartedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});return {already:false,current};
        });
        if(claim.already)return reply(200,{ok:true,message:'Booking is already confirmed.',meetLink:claim.current.meetLink});
        const current=claim.current;
         let meetings;
         const sessions=Array.isArray(current.sessions)&&current.sessions.length?current.sessions:[{date:current.date,startTime:current.startTime,endTime:current.endTime}];
         try{meetings=[];for(let index=0;index<sessions.length;index++)meetings.push(await createMeetEvent(store,tutor,current,ref,sessions[index],index,sessions.length));}
        catch(error){await ref.update({status:'pending',confirmStartedAt:admin.firestore.FieldValue.delete(),updatedAt:admin.firestore.FieldValue.serverTimestamp()}).catch(()=>{});throw error;}
         const confirmedSessions=sessions.map((session,index)=>({...session,meetLink:meetings[index].meetLink,googleEventId:meetings[index].googleEventId}));
         await ref.update({status:'confirmed',meetLink:meetings[0].meetLink,googleEventId:meetings[0].googleEventId,sessions:confirmedSessions,meetLinks:meetings.map(item=>item.meetLink),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
         return reply(200,{ok:true,message:'Booking confirmed and Google Meet created for every class.',meetLink:meetings[0].meetLink});
      }
      const current=await store.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().tutorId!==tutor.id)throw Object.assign(new Error('Booking request not found.'),{status:404});const data=snap.data();if(!['pending','payment_pending'].includes(data.status))throw Object.assign(new Error('Only an open request can be declined or cancelled.'),{status:409});tx.update(ref,{status,updatedAt:admin.firestore.FieldValue.serverTimestamp()});return data;});
       const lockIds=Array.isArray(current.slotLockIds)?current.slotLockIds:(current.slotLockId?[current.slotLockId]:[]);await Promise.all(lockIds.map(id=>store.collection('tutorBookingSlots'+suffix).doc(id).set({status:'released',releasedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true})));
      if(current.paymentStatus==='paid'){
        const refundStatus=await refundTutorBooking(store,current,ref,status==='rejected'?'tutor_declined':'tutor_cancelled');
        return reply(200,{ok:true,message:refundStatus==='attention_required'?'Request declined. The payment refund needs administrator follow-up.':refundStatus==='processed'?'Request declined and the student payment was refunded.':'Request declined. The student refund is being processed.'});
      }
      return reply(200, { ok: true, message: 'Unpaid request closed. No payment was collected.' });
    }

    if (body.action === 'unblock-date') {
      const dateId = clean(body.dateId, 180);
      if (!dateId || !dateId.startsWith(tutor.id + '_')) return reply(400, { ok: false, error: 'Invalid blocked date.' });
      const ref = store.collection(BLOCKS).doc(dateId);
      const existing = await ref.get();
      if (existing.exists && existing.data().tutorId === tutor.id) await ref.delete();
      return reply(200, { ok: true });
    }

    return reply(400, { ok: false, error: 'Unknown dashboard action.' });
  } catch (error) {
    console.error('Teacher dashboard function:', error.message);
    return reply(error.status || 500, { ok: false, error: error.message || 'Could not load the teacher dashboard.' });
  }
};

const handler = exports.handler;
exports.handler = async event => {
 if(event.httpMethod==='OPTIONS')return cors.options(event);
 const response=await handler(event);
 return {...response,headers:{...(response.headers||{}),...cors.headers(event)}};
};
