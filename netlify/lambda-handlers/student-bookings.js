const admin = require('firebase-admin');
const crypto = require('crypto');
const cors = require('../lib/cors');

function store() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('Booking service is not configured.');
    const projectId = process.env.FIREBASE_PROJECT_ID || 'englishmates-ratangarh-933f1';
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)), projectId, storageBucket: process.env.FIREBASE_STORAGE_BUCKET || projectId + '.firebasestorage.app' });
  }
  return admin.firestore();
}
const suffix = process.env.CONTEXT === 'production' ? '' : 'Preview';
const reply=(statusCode,payload)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(payload)});
const clean=(v,n=120)=>String(v||'').trim().slice(0,n);
const httpError=(status,message)=>Object.assign(new Error(message),{status});
const MAX_TUTOR_INTRO_SECONDS=60;
const BOOKING_PAYMENT_TTL_MS=15*60*1000;
const MAX_BOOKING_FEE_PAISE=10000000;
const AVAILABLE_SERIES_COUNTS=[1,4,8,12];
const safeEqualHex=(actual,expected)=>{if(!/^[a-f0-9]{64}$/i.test(actual||'')||!/^[a-f0-9]{64}$/i.test(expected||''))return false;return crypto.timingSafeEqual(Buffer.from(actual,'hex'),Buffer.from(expected,'hex'));};
async function razorpayRequest(path,method,body){
 const key=process.env.RAZORPAY_KEY_ID,secret=process.env.RAZORPAY_KEY_SECRET;
 const missing=[!key&&'RAZORPAY_KEY_ID',!secret&&'RAZORPAY_KEY_SECRET'].filter(Boolean);
 if(missing.length)throw httpError(503,'Secure tutor payments are not configured for this deploy. Netlify Functions need '+missing.join(' and ')+'. No class request was sent.');
 const response=await fetch('https://api.razorpay.com/v1'+path,{method:method||'GET',headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json().catch(()=>({}));if(!response.ok)throw httpError(502,data.error?.description||'Razorpay could not complete the tutor payment. No class request was sent.');return data;
}
function bookingOpenForSlot(booking){const status=String(booking.status||'').toLowerCase();if(['pending','confirmed','confirming'].includes(status))return true;return status==='payment_pending'&&Number(booking.paymentExpiresAtMs||0)>Date.now();}
function sessionsForBooking(booking){return Array.isArray(booking.sessions)&&booking.sessions.length?booking.sessions:[{date:booking.date,startTime:booking.startTime,endTime:booking.endTime,meetLink:booking.meetLink||''}];}
function lockIdsForBooking(booking){const ids=Array.isArray(booking.slotLockIds)?booking.slotLockIds.filter(x=>/^[a-f0-9]{64}$/.test(String(x))):[];if(!ids.length&&/^[a-f0-9]{64}$/.test(String(booking.slotLockId||'')))ids.push(booking.slotLockId);return [...new Set(ids)];}
async function releaseBookingSlots(db,booking){await Promise.all(lockIdsForBooking(booking).map(id=>db.collection('tutorBookingSlots'+suffix).doc(id).set({status:'released',releasedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true})));}
function slotHash(tutorId,date,startTime){return crypto.createHash('sha256').update(tutorId+'|'+date+'|'+startTime).digest('hex');}
async function refundBookingPayment(db,suffix,bookingRef,booking,reason){
 const paymentId=clean(booking.paymentId,100),amountPaise=Math.round(Number(booking.amountPaise)||0);
 if(!paymentId||amountPaise<=0){await bookingRef.update({refundStatus:'attention_required',refundMessage:'Paid booking is missing its verified payment reference.',updatedAt:admin.firestore.FieldValue.serverTimestamp()});return 'attention_required';}
 const claim=await db.runTransaction(async tx=>{const snap=await tx.get(bookingRef);if(!snap.exists)throw httpError(404,'Paid class request not found.');const current=snap.data(),status=clean(current.refundStatus,30);if(['processed','pending','requested','attention_required'].includes(status))return {claimed:false,status};tx.update(bookingRef,{refundStatus:'requested',updatedAt:admin.firestore.FieldValue.serverTimestamp()});return {claimed:true,status:'requested'};});
 if(!claim.claimed)return claim.status;
 try{
  const refund=await razorpayRequest('/payments/'+encodeURIComponent(paymentId)+'/refund','POST',{amount:amountPaise,notes:{bookingId:bookingRef.id,reason:clean(reason,120)}});
  const status=refund.status==='processed'?'processed':'pending';
  await Promise.all([bookingRef.update({refundStatus:status,refundId:clean(refund.id,100),refundRequestedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()}),db.collection('tutorBookingPayments'+suffix).doc(clean(booking.paymentOrderId,100)).set({refundStatus:status,refundId:clean(refund.id,100),refundRequestedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true})]);
  return status;
 }catch(error){console.error('Tutor booking refund:',bookingRef.id,error.message);await Promise.all([bookingRef.update({refundStatus:'attention_required',refundMessage:'Refund needs admin follow-up in Razorpay.',updatedAt:admin.firestore.FieldValue.serverTimestamp()}),db.collection('tutorBookingPayments'+suffix).doc(clean(booking.paymentOrderId,100)).set({refundStatus:'attention_required',refundMessage:'Refund needs admin follow-up in Razorpay.'},{merge:true}).catch(()=>{})]);return 'attention_required';}
}
function streamConfig(){
 const accountId=process.env.CLOUDFLARE_STREAM_ACCOUNT_ID,apiToken=process.env.CLOUDFLARE_STREAM_API_TOKEN,customerHost=String(process.env.CLOUDFLARE_STREAM_CUSTOMER_HOST||'').trim().toLowerCase();
 if(!accountId||!apiToken||!/^([a-z0-9.-]+)\.cloudflarestream\.com$/.test(customerHost))throw httpError(503,'Secure tutor video hosting is not configured.');
 return {accountId,apiToken,customerHost};
}
async function streamApi(path,options={}){
 const config=streamConfig(),headers={Authorization:'Bearer '+config.apiToken};let body;
 if(options.body!==undefined){headers['Content-Type']='application/json';body=JSON.stringify(options.body);}
 const result=await fetch('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(config.accountId)+'/stream'+path,{method:options.method||'GET',headers,body});
 let payload={};try{payload=await result.json();}catch(_){}
 if(!result.ok||payload.success!==true){console.error('Tutor intro Stream API error:',result.status);throw httpError(502,'Secure tutor video service is unavailable.');}
 return payload.result||{};
}
async function tutorStreamPlaybackUrl(uid,durationSeconds=MAX_TUTOR_INTRO_SECONDS){
 if(!/^[a-f0-9]{24,64}$/i.test(String(uid||'')))return '';
 const video=await streamApi('/'+encodeURIComponent(uid));
 if(video.requireSignedURLs!==true||video.readyToStream!==true)return '';
 const tokenResult=await streamApi('/'+encodeURIComponent(uid)+'/token',{method:'POST',body:{exp:Math.floor(Date.now()/1000)+Math.max(20*60,Math.min(60*60,Math.ceil(Number(durationSeconds)||MAX_TUTOR_INTRO_SECONDS)+15*60)),downloadable:false}});
 const token=clean(tokenResult.token,4096);if(!token)throw httpError(502,'Secure tutor video provider returned an invalid playback token.');
 const {customerHost}=streamConfig(),width=Math.max(0,Math.min(20000,Math.round(Number(video.input?.width)||0))),height=Math.max(0,Math.min(20000,Math.round(Number(video.input?.height)||0))),duration=Math.max(0,Number(video.duration)||Number(durationSeconds)||0),startAt=duration>=1?1:0,signedBase='https://'+customerHost+'/'+encodeURIComponent(token),thumbnail=new URL(signedBase+'/thumbnails/thumbnail.jpg');
 thumbnail.searchParams.set('time',startAt+'s');thumbnail.searchParams.set('fit','clip');
 if(width&&height){const scale=Math.min(1,1280/Math.max(width,height));thumbnail.searchParams.set('width',String(Math.max(1,Math.round(width*scale))));thumbnail.searchParams.set('height',String(Math.max(1,Math.round(height*scale))));}
 const playback=new URL(signedBase+'/iframe');playback.searchParams.set('startTime',String(startAt));playback.searchParams.set('poster',thumbnail.href);
 return {url:playback.href,posterUrl:thumbnail.href,width,height};
}
async function tutorStoragePlaybackUrl(path){
 const expectedPrefix=(suffix?'tutor-media-preview/':'tutor-media/');
 if(!/^(tutor-media|tutor-media-preview)\/[A-Za-z0-9_-]{8,128}\/intro-video\/[a-f0-9]{36}\.(mp4|webm|mov)$/i.test(String(path||''))||!String(path).startsWith(expectedPrefix))return '';
 const file=admin.storage().bucket().file(path),[metadata]=await file.getMetadata();
 const contentType=String(metadata.contentType||'').toLowerCase(),size=Number(metadata.size||0);
 if(size<1||size>60*1024*1024||!['video/mp4','video/webm','video/quicktime'].includes(contentType))return '';
 const [url]=await file.getSignedUrl({version:'v4',action:'read',expires:Date.now()+30*60*1000,responseDisposition:'inline; filename="Englishmates-introduction"'});
 return url;
}
async function requireStudent(event,{verified=true}={}){
 const h=event.headers||{},token=String(h.authorization||h.Authorization||'').replace(/^Bearer\s+/i,'');
 if(!token)throw httpError(401,'Please sign in to request or view classes.');
 let decoded;try{decoded=await admin.auth().verifyIdToken(token);}catch(_){throw httpError(401,'Your sign-in has expired. Please sign in again.');}
 if(verified&&(!decoded.email||!decoded.email_verified))throw httpError(403,'Please verify your email address first. Check your inbox for the verification link.');
 return {uid:decoded.uid,email:String(decoded.email||'').toLowerCase()};
}
async function consumeLimit(db,suffix,uid,action,maximum,intervalMs){
 const bucket=Math.floor(Date.now()/intervalMs),ref=db.collection('bookingRateLimits'+suffix).doc(uid+'_'+action+'_'+bucket);
 await db.runTransaction(async tx=>{
  const snap=await tx.get(ref),count=Number(snap.exists?snap.data().count:0)||0;
  if(count>=maximum)throw httpError(429,'Too many requests. Please wait a while before trying again.');
  tx.set(ref,{uid,action,count:count+1,expiresAt:Date.now()+intervalMs,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
 });
}
const days=['sun','mon','tue','wed','thu','fri','sat'];
const timeRe=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function indiaNowParts(){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const o={};parts.forEach(p=>o[p.type]=p.value);return {date:o.year+'-'+o.month+'-'+o.day,time:o.hour+':'+o.minute};
}
function addDays(date,n){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function validDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;}
function makeSlots(schedule,blocks,bookings){
 const now=indiaNowParts(),blocked=new Set(blocks.map(x=>x.date));
 const taken=new Set(bookings.filter(bookingOpenForSlot).flatMap(x=>sessionsForBooking(x).map(session=>session.date+'_'+session.startTime)));
 const out=[];
 for(let offset=0;offset<14;offset++){
  const date=addDays(now.date,offset),day=days[new Date(date+'T00:00:00Z').getUTCDay()];
  if(blocked.has(date))continue;
  const ranges=schedule[day]||[];
  for(const range of ranges){
   if(!timeRe.test(range.start||'')||!timeRe.test(range.end||''))continue;
   let [h,m]=range.start.split(':').map(Number),[eh,em]=range.end.split(':').map(Number);
   let cur=h*60+m,end=eh*60+em;
   while(cur+30<=end){
    const start=String(Math.floor(cur/60)).padStart(2,'0')+':'+String(cur%60).padStart(2,'0');
    const finish=String(Math.floor((cur+30)/60)).padStart(2,'0')+':'+String((cur+30)%60).padStart(2,'0');
    if((date>now.date||(date===now.date&&start>now.time))&&!taken.has(date+'_'+start))out.push({date,startTime:start,endTime:finish,durationMinutes:30});
    cur+=30;
   }
  }
 }
 return out;
}
function offeredSeriesCounts(tutor){
 const configured=Array.isArray(tutor.classSeriesCounts)?tutor.classSeriesCounts.map(Number):[];
 return [1,...AVAILABLE_SERIES_COUNTS.slice(1).filter(count=>configured.includes(count))];
}
function seriesSessionsIfOpen(slot,count,schedule,blocked,taken,now){
 const sessions=[];
 for(let index=0;index<count;index++){
  const date=addDays(slot.date,index*7),day=days[new Date(date+'T00:00:00Z').getUTCDay()],start=slot.startTime;
  if(blocked.has(date)||taken.has(date+'_'+start)||(date<now.date)||(date===now.date&&start<=now.time))return null;
  const startM=Number(start.slice(0,2))*60+Number(start.slice(3));
  const fits=(schedule[day]||[]).some(range=>timeRe.test(range.start||'')&&timeRe.test(range.end||'')&&startM>=Number(range.start.slice(0,2))*60+Number(range.start.slice(3))&&startM+30<=Number(range.end.slice(0,2))*60+Number(range.end.slice(3)));
  if(!fits)return null;
  sessions.push({date,startTime:start,endTime:String(Math.floor((startM+30)/60)).padStart(2,'0')+':'+String((startM+30)%60).padStart(2,'0')});
 }
 return sessions;
}
exports.handler=async event=>{
 try{
  const db=store();
  const tutorsCol='tutorApplications'+suffix,weeklyCol='tutorWeeklyAvailability'+suffix,blocksCol='tutorAvailabilityBlocks'+suffix,bookingsCol='tutorBookings'+suffix;
  if(event.httpMethod==='GET'&&(event.queryStringParameters||{}).mine==='1'){
   const student=await requireStudent(event,{verified:false});
   const mine=await db.collection(bookingsCol).where('studentUid','==',student.uid).limit(60).get();
   const bookings=mine.docs.map(d=>{const b=d.data();return {id:d.id,tutorName:clean(b.tutorName,90),date:b.date,startTime:b.startTime,endTime:b.endTime,status:b.status,amountPaise:Number(b.amountPaise||0),paymentStatus:clean(b.paymentStatus,30),refundStatus:clean(b.refundStatus,30),sessionCount:Math.max(1,Number(b.sessionCount)||1),sessions:b.status==='confirmed'?sessionsForBooking(b).map(x=>({date:x.date,startTime:x.startTime,endTime:x.endTime,meetLink:clean(x.meetLink||b.meetLink,600)})):sessionsForBooking(b).map(x=>({date:x.date,startTime:x.startTime,endTime:x.endTime})),meetLink:b.status==='confirmed'?clean(b.meetLink,600):''};})
    .sort((a,b)=>(b.date+b.startTime).localeCompare(a.date+a.startTime));
   return reply(200,{ok:true,bookings});
  }
  if(event.httpMethod==='GET'){
   const tutorsSnap=await db.collection(tutorsCol).where('status','==','approved').limit(50).get();
   const tutors=[];
   for(const doc of tutorsSnap.docs){
    const t=doc.data(),id=doc.id;
    const [s,b,k]=await Promise.all([
     db.collection(weeklyCol).doc(id).get(),
     db.collection(blocksCol).where('tutorId','==',id).limit(120).get(),
     db.collection(bookingsCol).where('tutorId','==',id).limit(300).get()
    ]);
    const schedule=s.exists?(s.data().schedule||{}):{};
    const sessionFeePaise=Math.max(0,Math.round(Number(t.sessionFeePaise)||0));
    const blockRows=b.docs.map(x=>x.data()),bookingRows=k.docs.map(x=>x.data()),blockedDates=new Set(blockRows.map(x=>x.date)),taken=new Set(bookingRows.filter(bookingOpenForSlot).flatMap(x=>sessionsForBooking(x).map(session=>session.date+'_'+session.startTime))),seriesCounts=offeredSeriesCounts(t);
    const now=indiaNowParts(),slots=sessionFeePaise>0?makeSlots(schedule,blockRows,bookingRows).map(slot=>({...slot,availableSeriesCounts:seriesCounts.filter(count=>seriesSessionsIfOpen(slot,count,schedule,blockedDates,taken,now))})).filter(slot=>slot.availableSeriesCounts.length):[];
    const introVideoDurationSeconds=Math.min(MAX_TUTOR_INTRO_SECONDS,Math.max(0,Number(t.introVideoDurationSeconds)||0));
    let introVideoPlaybackUrl='',introVideoPosterUrl='',introVideoPlaybackType='',introVideoWidth=Math.max(0,Math.min(20000,Math.round(Number(t.introVideoWidth)||0))),introVideoHeight=Math.max(0,Math.min(20000,Math.round(Number(t.introVideoHeight)||0)));
    if(clean(t.introVideoUid,80)){
     const streamVideo=await tutorStreamPlaybackUrl(clean(t.introVideoUid,80),introVideoDurationSeconds||MAX_TUTOR_INTRO_SECONDS).catch(error=>{console.error('Tutor intro Stream playback unavailable:',error.message);return null;});
     if(streamVideo){introVideoPlaybackUrl=streamVideo.url;introVideoPosterUrl=streamVideo.posterUrl;introVideoWidth=introVideoWidth||streamVideo.width;introVideoHeight=introVideoHeight||streamVideo.height;}
     if(introVideoPlaybackUrl)introVideoPlaybackType='cloudflare';
    }else if(clean(t.introVideoStoragePath,500)){
     introVideoPlaybackUrl=await tutorStoragePlaybackUrl(clean(t.introVideoStoragePath,500)).catch(error=>{console.error('Tutor intro Storage playback unavailable:',error.message);return '';});
     if(introVideoPlaybackUrl)introVideoPlaybackType='storage';
    }
    tutors.push({
     id,
     name:clean(t.name||t.fullName||t.displayName,90)||'Englishmates Tutor',
     photoUrl:clean(t.photoUrl,1600),
     sessionFeePaise,
     classSeriesCounts:seriesCounts,
     subjects:clean(t.subjects||t.expertise||t.specialization,180),
     experience:clean(t.experience,80),
     bio:clean(t.bio||t.about,600),
     introVideoPlaybackUrl,
     introVideoPosterUrl,
     introVideoPlaybackType,
     introVideoDurationSeconds,
     introVideoWidth,
     introVideoHeight,
     slots
    });
   }
   return reply(200,{ok:true,durationMinutes:30,tutors});
  }
  if(event.httpMethod!=='POST')return reply(405,{ok:false,error:'Method not allowed.'});
  const student=await requireStudent(event);
  const body=JSON.parse(event.body||'{}');
  if(body.action==='cancel'){
   const bookingId=clean(body.bookingId,180);
   if(!bookingId)return reply(400,{ok:false,error:'Choose a request to cancel.'});
   const bRef=db.collection(bookingsCol).doc(bookingId);
   let current;
   try{current=await db.runTransaction(async tx=>{const snap=await tx.get(bRef);if(!snap.exists||snap.data().studentUid!==student.uid)throw httpError(404,'Class request not found.');const data=snap.data();if(data.status==='confirmed'||data.status==='confirming')throw httpError(409,'This class is already confirmed or being confirmed. Please contact your tutor to change it.');if(!['pending','payment_pending'].includes(data.status))throw httpError(409,'This request can no longer be cancelled.');tx.update(bRef,{status:'cancelled',cancelledBy:'student',updatedAt:admin.firestore.FieldValue.serverTimestamp()});return data;});}
   catch(error){return reply(error.status||409,{ok:false,error:error.message||'This request can no longer be cancelled.'});}
   if(current.status==='payment_pending'){
    await bRef.update({paymentStatus:'cancelled',updatedAt:admin.firestore.FieldValue.serverTimestamp()});
    await releaseBookingSlots(db,current);
    return reply(200,{ok:true,message:'Unpaid request cancelled. No tutor request was sent and no payment was taken.'});
   }
   await releaseBookingSlots(db,current);
   if(current.paymentStatus==='paid'){
    const refundStatus=await refundBookingPayment(db,suffix,bRef,current,'student_cancelled');
    return reply(200,{ok:true,message:refundStatus==='attention_required'?'Request cancelled. Your payment refund needs administrator follow-up.':refundStatus==='processed'?'Request cancelled and your payment was refunded.':'Request cancelled. Your refund is being processed.'});
   }
   return reply(200,{ok:true,message:'Your class request was cancelled.'});
  }
  if(body.action==='abandon-payment'){
   const orderId=clean(body.orderId,100);if(!orderId)return reply(400,{ok:false,error:'Payment order not found.'});
   const paymentRef=db.collection('tutorBookingPayments'+suffix).doc(orderId),paymentSnap=await paymentRef.get();
   if(!paymentSnap.exists||paymentSnap.data().studentUid!==student.uid)return reply(404,{ok:false,error:'Payment order not found.'});
   const payment=paymentSnap.data();
   if(payment.status==='created'){
    const bookingRef=db.collection(bookingsCol).doc(payment.bookingId),bookingSnap=await bookingRef.get();
    if(!bookingSnap.exists||bookingSnap.data().studentUid!==student.uid)return reply(404,{ok:false,error:'Payment booking not found.'});
    const gateway=await razorpayRequest('/orders/'+encodeURIComponent(orderId)+'/payments','GET');
    const captured=(gateway.items||[]).find(item=>item.order_id===orderId&&Number(item.amount)===Number(payment.amountPaise)&&item.currency==='INR'&&item.status==='captured');
    if(captured&&Number(payment.expiresAtMs||0)>Date.now()&&bookingSnap.data().status==='payment_pending'){
     await db.runTransaction(async tx=>{const [paySnap,bookSnap]=await Promise.all([tx.get(paymentRef),tx.get(bookingRef)]);if(!paySnap.exists||!bookSnap.exists||paySnap.data().studentUid!==student.uid)throw httpError(404,'Payment booking not found.');if(paySnap.data().status==='paid'&&bookSnap.data().paymentStatus==='paid')return;if(paySnap.data().status!=='created'||bookSnap.data().status!=='payment_pending')throw httpError(409,'This payment is already being processed. Refresh your class requests.');tx.update(paymentRef,{status:'paid',paymentId:captured.id,verifiedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});tx.update(bookingRef,{status:'pending',paymentStatus:'paid',paymentId:captured.id,paidAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});});
     return reply(200,{ok:true,message:'Payment was received and verified. Your class request is with the tutor for approval.'});
    }
    if(captured){
     const current=bookingSnap.data(),paidBooking={...current,paymentId:captured.id,paymentOrderId:orderId};
     await paymentRef.set({status:'refund_required',paymentId:captured.id,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
     await bookingRef.set({status:'cancelled',paymentStatus:'paid',paymentId:captured.id,paymentOrderId:orderId,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
     const refundStatus=await refundBookingPayment(db,suffix,bookingRef,paidBooking,'checkout_closed_after_slot_expired');
     await releaseBookingSlots(db,current);
     return reply(200,{ok:true,message:refundStatus==='attention_required'?'Checkout closed. The late payment needs administrator refund follow-up.':'Checkout closed after the slot expired. A refund has been initiated; no tutor request was sent.'});
    }
    const expiredBooking=bookingSnap.data();
    await db.runTransaction(async tx=>{const [paySnap,bookSnap]=await Promise.all([tx.get(paymentRef),tx.get(bookingRef)]);if(paySnap.exists&&paySnap.data().status==='created'){tx.update(paymentRef,{status:'abandoned',updatedAt:admin.firestore.FieldValue.serverTimestamp()});if(bookSnap.exists&&bookSnap.data().status==='payment_pending')tx.update(bookingRef,{status:'payment_failed',paymentStatus:'not_paid',updatedAt:admin.firestore.FieldValue.serverTimestamp()});}});
    await releaseBookingSlots(db,expiredBooking);
   }
   return reply(200,{ok:true,message:'Checkout closed. No tutor request was sent.'});
  }
  if(body.action==='verify-payment'){
   const orderId=clean(body.razorpay_order_id,100),paymentId=clean(body.razorpay_payment_id,100),signature=clean(body.razorpay_signature,100);
   if(!orderId||!paymentId||!signature)throw httpError(400,'Payment verification details are incomplete.');
   const paymentRef=db.collection('tutorBookingPayments'+suffix).doc(orderId),saved=await paymentRef.get();
   if(!saved.exists||saved.data().studentUid!==student.uid||saved.data().provider!=='razorpay')throw httpError(403,'This tutor payment does not belong to your account.');
   const pay=saved.data(),expected=crypto.createHmac('sha256',process.env.RAZORPAY_KEY_SECRET||'').update(orderId+'|'+paymentId).digest('hex');
   if(!safeEqualHex(signature,expected))throw httpError(400,'Razorpay signature verification failed. Your request has not been sent to the tutor.');
   const remote=await razorpayRequest('/payments/'+encodeURIComponent(paymentId),'GET');
   if(remote.order_id!==orderId||Number(remote.amount)!==Number(pay.amountPaise)||remote.currency!=='INR'||remote.status!=='captured')throw httpError(409,'Razorpay has not confirmed this payment yet. Your tutor request has not been sent.');
   const bookingRef=db.collection(bookingsCol).doc(pay.bookingId),bookingSnap=await bookingRef.get();
   if(!bookingSnap.exists||bookingSnap.data().studentUid!==student.uid)throw httpError(404,'The class request could not be found. Contact Englishmates before paying again.');
   const booking=bookingSnap.data();
   if(pay.status==='paid'&&booking.paymentStatus==='paid'&&['pending','confirmed'].includes(booking.status))return reply(200,{ok:true,message:'Payment was already verified. Your class request is with the tutor for approval.'});
   if(Number(booking.paymentExpiresAtMs||0)<=Date.now()||booking.status!=='payment_pending'){
    await paymentRef.set({status:'refund_required',paymentId,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    const paidBooking={...booking,paymentId,paymentOrderId:orderId};
    await bookingRef.set({status:'cancelled',paymentId,paymentOrderId:orderId,amountPaise:pay.amountPaise,paymentStatus:'paid',updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    const refundStatus=await refundBookingPayment(db,suffix,bookingRef,paidBooking,'slot_expired_before_verification');
     await releaseBookingSlots(db,booking);
    throw httpError(409,refundStatus==='attention_required'?'The slot expired before payment verification. The payment needs administrator refund follow-up.':'The slot expired before payment verification. A refund has been initiated; no class request was sent.');
   }
   await db.runTransaction(async tx=>{
    const [freshPayment,freshBooking]=await Promise.all([tx.get(paymentRef),tx.get(bookingRef)]);
    if(!freshPayment.exists||freshPayment.data().studentUid!==student.uid||!freshBooking.exists)throw httpError(404,'Payment request not found.');
    if(freshPayment.data().status==='paid'&&freshBooking.data().paymentStatus==='paid')return;
    if(freshPayment.data().status!=='created'||freshBooking.data().status!=='payment_pending'||Number(freshBooking.data().paymentExpiresAtMs||0)<=Date.now())throw httpError(409,'The payment window or class slot expired. No tutor request was sent.');
    tx.update(paymentRef,{status:'paid',paymentId,verifiedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.update(bookingRef,{status:'pending',paymentStatus:'paid',paymentId,paidAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
   });
   return reply(200,{ok:true,message:'Payment verified. Your paid class request is now with the tutor for approval.'});
  }
   if(body.action==='create-payment-order'){
   await consumeLimit(db,suffix,student.uid,'booking-payment',6,60*60*1000);
   const mine=await db.collection(bookingsCol).where('studentUid','==',student.uid).limit(60).get(),today=indiaNowParts().date;
   if(mine.docs.filter(d=>bookingOpenForSlot(d.data())&&String(d.data().date||'')>=today).length>=5)throw httpError(409,'You already have 5 open class requests. Please wait for tutor decisions or cancel one first.');
    const tutorId=clean(body.tutorId,180),date=clean(body.date,10),startTime=clean(body.startTime,5),sessionCount=Number(body.sessionCount||1);
   const studentName=clean(body.studentName,90),phone=clean(body.phone,20).replace(/\D/g,'').slice(-10),email=student.email;
   if(!tutorId||!validDate(date)||!timeRe.test(startTime)||!studentName||!/^[0-9]{10}$/.test(phone))return reply(400,{ok:false,error:'Enter your name, a valid 10-digit phone number and choose a valid slot.'});
    const [tutorSnap,scheduleSnap,bookingSnap]=await Promise.all([db.collection(tutorsCol).doc(tutorId).get(),db.collection(weeklyCol).doc(tutorId).get(),db.collection(bookingsCol).where('tutorId','==',tutorId).limit(300).get()]);
   if(!tutorSnap.exists||tutorSnap.data().status!=='approved')throw httpError(404,'This tutor is not available.');
    const tutor=tutorSnap.data(),feePerSessionPaise=Math.round(Number(tutor.sessionFeePaise)||0),allowedCounts=offeredSeriesCounts(tutor);
    if(!AVAILABLE_SERIES_COUNTS.includes(sessionCount)||!allowedCounts.includes(sessionCount))throw httpError(400,'Choose a class package offered by this tutor.');
    const amountPaise=feePerSessionPaise*sessionCount;
    if(feePerSessionPaise<=0||amountPaise>MAX_BOOKING_FEE_PAISE)throw httpError(409,'This tutor’s class price is not configured for that package. Choose another option or contact Englishmates.');
    if(!scheduleSnap.exists)throw httpError(409,'This tutor has not saved weekly availability yet.');
    const schedule=scheduleSnap.data().schedule||{},now=indiaNowParts(),startM=Number(startTime.slice(0,2))*60+Number(startTime.slice(3));
    const sessions=Array.from({length:sessionCount},(_,index)=>{const sessionDate=addDays(date,index*7),endM=startM+30;return {date:sessionDate,startTime,endTime:String(Math.floor(endM/60)).padStart(2,'0')+':'+String(endM%60).padStart(2,'0')};});
    const blockRefs=sessions.map(session=>db.collection(blocksCol).doc(tutorId+'_'+session.date)),blockSnaps=await Promise.all(blockRefs.map(ref=>ref.get()));
    if(blockSnaps.some(snap=>snap.exists))throw httpError(409,'A date in this weekly class series is blocked. Please choose another start slot.');
    const fitsAll=sessions.every(session=>{const day=days[new Date(session.date+'T00:00:00Z').getUTCDay()],ranges=schedule[day]||[],minutes=Number(session.startTime.slice(0,2))*60+Number(session.startTime.slice(3));return (session.date>now.date||(session.date===now.date&&session.startTime>now.time))&&ranges.some(r=>timeRe.test(r.start||'')&&timeRe.test(r.end||'')&&minutes>=Number(r.start.slice(0,2))*60+Number(r.start.slice(3))&&minutes+30<=Number(r.end.slice(0,2))*60+Number(r.end.slice(3)));});
    if(!fitsAll)throw httpError(409,'That weekly time is not available for every class in this package. Choose a different start slot or smaller package.');
    const existingBookings=bookingSnap.docs.map(d=>d.data());
    if(existingBookings.filter(bookingOpenForSlot).some(booking=>sessionsForBooking(booking).some(existing=>sessions.some(session=>existing.date===session.date&&existing.startTime===session.startTime))))throw httpError(409,'A class in this weekly series has already been requested. Please choose another slot.');
    const slotLockIds=sessions.map(session=>slotHash(tutorId,session.date,session.startTime)),slotRefs=slotLockIds.map(id=>db.collection('tutorBookingSlots'+suffix).doc(id)),bookingId=crypto.randomBytes(18).toString('hex'),expiresAtMs=Date.now()+BOOKING_PAYMENT_TTL_MS;
    const order=await razorpayRequest('/orders','POST',{amount:amountPaise,currency:'INR',receipt:'tb-'+bookingId.slice(0,16),expire_by:Math.floor(expiresAtMs/1000),notes:{studentUid:student.uid,tutorId,bookingId,date,startTime,sessionCount:String(sessionCount),product:'englishmates-tutor-class-series'}});
   const paymentRef=db.collection('tutorBookingPayments'+suffix).doc(order.id),bookingRef=db.collection(bookingsCol).doc(bookingId);
   try{
    await db.runTransaction(async tx=>{
      const [locks,freshBlocks,freshBookings]=await Promise.all([Promise.all(slotRefs.map(ref=>tx.get(ref))),Promise.all(blockRefs.map(ref=>tx.get(ref))),tx.get(db.collection(bookingsCol).where('tutorId','==',tutorId).limit(300))]);
      if(freshBlocks.some(snap=>snap.exists))throw httpError(409,'A date in this weekly class series was just blocked. Choose another slot.');
      if(locks.some(snap=>snap.exists&&snap.data().status!=='released'&&Number(snap.data().expiresAtMs||0)>Date.now()))throw httpError(409,'Someone has just reserved a class in this series. Please choose another.');
      if(freshBookings.docs.some(doc=>bookingOpenForSlot(doc.data())&&sessionsForBooking(doc.data()).some(existing=>sessions.some(session=>existing.date===session.date&&existing.startTime===session.startTime))))throw httpError(409,'Someone has just requested a class in this weekly series. Please choose another slot.');
      slotRefs.forEach((ref,index)=>tx.set(ref,{tutorId,date:sessions[index].date,startTime,bookingId,status:'payment_pending',expiresAtMs,updatedAt:admin.firestore.FieldValue.serverTimestamp()}));
      tx.create(bookingRef,{tutorId,tutorName:clean(tutor.name||tutor.fullName||tutor.displayName,90)||'Englishmates Tutor',studentUid:student.uid,studentName,phone,email,date,startTime,endTime:sessions[0].endTime,durationMinutes:30,sessionCount,sessions,timezone:'Asia/Kolkata',status:'payment_pending',paymentStatus:'created',amountPaise,sessionFeeSnapshotPaise:feePerSessionPaise,priceSnapshotPaise:amountPaise,paymentOrderId:order.id,paymentExpiresAtMs:expiresAtMs,slotLockId:slotLockIds[0],slotLockIds,createdAt:admin.firestore.FieldValue.serverTimestamp()});
     tx.create(paymentRef,{studentUid:student.uid,tutorId,tutorName:clean(tutor.name||tutor.fullName||tutor.displayName,90)||'Englishmates Tutor',bookingId,provider:'razorpay',orderId:order.id,amountPaise,currency:'INR',status:'created',createdAt:admin.firestore.FieldValue.serverTimestamp(),expiresAtMs});
    });
   }catch(error){throw error.status?error:httpError(409,'This class slot was just taken. Please choose another.');}
    return reply(201,{ok:true,keyId:process.env.RAZORPAY_KEY_ID,orderId:order.id,amount:order.amount,currency:order.currency,amountPaise,sessionCount,feePerSessionPaise,tutorName:clean(tutor.name||tutor.fullName||tutor.displayName,90),email,bookingId,expiresAtMs});
  }
  return reply(400,{ok:false,error:'A tutor request can only be sent through verified payment. Please restart booking from the tutor’s profile.'});
 }catch(e){console.error('Student booking:',e.message);return e.status?reply(e.status,{ok:false,error:e.message}):reply(500,{ok:false,error:'We could not process your request. Please try again.'});}
};

const handler = exports.handler;
exports.handler = async event => {
 if(event.httpMethod==='OPTIONS')return cors.options(event);
 const response=await handler(event);
 return {...response,headers:{...(response.headers||{}),...cors.headers(event)}};
};
