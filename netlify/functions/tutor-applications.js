const admin = require('firebase-admin');
const crypto = require('crypto');
const cors = require('../lib/cors');
const ADMIN_EMAIL = 'bddayma12@gmail.com';
function db() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('Tutor applications are not configured yet.');
    const projectId = process.env.FIREBASE_PROJECT_ID || 'englishmates-ratangarh-933f1';
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)), projectId, storageBucket: process.env.FIREBASE_STORAGE_BUCKET || projectId + '.firebasestorage.app' });
  }
  return admin.firestore();
}
function bucket() { if (!admin.apps.length) db(); return admin.storage().bucket(); }
const reply=(statusCode,payload)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(payload)});
const clean=(v,n=160)=>String(v??'').trim().slice(0,n);
const DEFAULT_SCOPE=process.env.CONTEXT==='production'?'production':'preview';
const VALID_SCOPES=['production','preview'];
function normalizeScope(value=DEFAULT_SCOPE){
 const scope=clean(value||DEFAULT_SCOPE,20).toLowerCase();
 if(!VALID_SCOPES.includes(scope))throw Object.assign(new Error('Invalid tutor data source.'),{status:400});
 return scope;
}
function applicationsCollection(scope=DEFAULT_SCOPE){return 'tutorApplications'+(scope==='production'?'':'Preview');}
function auditCollection(scope=DEFAULT_SCOPE){return 'tutorAdminAudit'+(scope==='production'?'':'Preview');}
const DEFAULT_APPS=applicationsCollection(DEFAULT_SCOPE);
const VALID_STATUSES=['pending','approved','rejected','inactive'];
const MAX_INTRO_BYTES=60*1024*1024,MAX_INTRO_SECONDS=60;
const INTRO_TYPES={'video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov'};
async function adminUser(event){
    const h=event.headers||{},token=String(h.authorization||h.Authorization||'').replace(/^Bearer\s+/i,'');
 if(!token)throw Object.assign(new Error('Admin sign-in required.'),{status:401});
 const user=await admin.auth().verifyIdToken(token);
 if(!user.email_verified||String(user.email||'').toLowerCase()!==ADMIN_EMAIL||user.firebase?.sign_in_provider!=='password')throw Object.assign(new Error('Sign in with the authorized admin email and password.'),{status:403});
 return user;
}
function serialize(doc){const d=doc.data();return {id:doc.id,...d,createdAt:d.createdAt?.toDate?.().toISOString()||null,updatedAt:d.updatedAt?.toDate?.().toISOString()||null,approvedAt:d.approvedAt?.toDate?.().toISOString()||null,reviewedAt:d.reviewedAt?.toDate?.().toISOString()||null,deactivatedAt:d.deactivatedAt?.toDate?.().toISOString()||null};}
async function audit(store,actor,applicationId,action,fromStatus,toStatus,extra={},scope=DEFAULT_SCOPE) {
 await store.collection(auditCollection(scope)).add({actorUid:actor.uid,actorEmail:String(actor.email||'').toLowerCase(),applicationId,action,fromStatus:fromStatus||null,toStatus:toStatus||null,details:extra,createdAt:admin.firestore.FieldValue.serverTimestamp()});
}
exports.handler=async event=>{
 try{
  const store=db();
  if(event.httpMethod==='POST'){
   const body=JSON.parse(event.body||'{}');
   if(body.action==='apply'){
    const h=event.headers||{},token=String(h.authorization||h.Authorization||'').replace(/^Bearer\s+/i,'');
    if(!token)return reply(401,{ok:false,error:'Please create your account and verify your email before submitting your tutor profile.'});
    const account=await admin.auth().verifyIdToken(token);
    const email=clean(account.email,160).toLowerCase();
    if(!account.email_verified||!email)return reply(403,{ok:false,error:'Please verify your email address, then return here and complete registration.'});
    const name=clean(body.name,80),phone=clean(body.phone,10),subjects=clean(body.subjects,180),experience=clean(body.experience,80),bio=clean(body.bio,600);
    if(name.length<2||!/^\d{10}$/.test(phone)||subjects.length<2||bio.length<20)return reply(400,{ok:false,error:'Please complete all required profile fields. Use a 10-digit phone number and a bio of at least 20 characters.'});
    const authUser=await admin.auth().getUser(account.uid);
    if(!authUser.emailVerified||String(authUser.email||'').toLowerCase()!==email)return reply(403,{ok:false,error:'Your verified account could not be confirmed. Please sign in again.'});
    const existing=await store.collection(DEFAULT_APPS).where('email','==',email).limit(1).get();
    const ref=existing.empty?store.collection(DEFAULT_APPS).doc('uid_'+account.uid):existing.docs[0].ref;
    const now=admin.firestore.FieldValue.serverTimestamp();
    const applicationStatus=await store.runTransaction(async tx=>{
     const snap=await tx.get(ref);
     if(snap.exists&&snap.data().authUid&&snap.data().authUid!==account.uid)throw Object.assign(new Error('A tutor profile already exists for this email. Please contact Englishmates.'),{status:409});
     const previous=snap.exists?snap.data():{};
     const status=VALID_STATUSES.includes(previous.status)?previous.status:'pending';
      tx.set(ref,{name,email,phone,subjects,experience,bio,status,authUid:account.uid,createdAt:previous.createdAt||now,updatedAt:now,verifiedAt:now,registrationSource:'self_service'}, {merge:true});
     return status;
    });
    const messages={pending:'Email verified. Your tutor application has been submitted for admin approval.',approved:'Your tutor profile is already approved. You can sign in to the Teacher Dashboard.',rejected:'Your tutor application is currently rejected. Please contact Englishmates for help.',inactive:'Your tutor profile is inactive. Please contact Englishmates to reactivate it.'};
    return reply(200,{ok:true,status:applicationStatus,message:messages[applicationStatus]||messages.pending});
   }
   const actor=await adminUser(event);
   const scope=normalizeScope(body.dataScope);
   const appCollection=applicationsCollection(scope);
   const id=clean(body.applicationId,180);if(!id)return reply(400,{ok:false,error:'Invalid application.'});
   const ref=store.collection(appCollection).doc(id),initial=await ref.get();
   if(!initial.exists)return reply(404,{ok:false,error:'Tutor record not found.'});
   const before=initial.data(),currentStatus=before.status||'pending';
   if(body.action==='create-intro-upload'){
    const authUid=clean(before.authUid,128),contentType=clean(body.contentType,40).toLowerCase(),size=Number(body.size),duration=Number(body.durationSeconds);
    if(!authUid)return reply(409,{ok:false,error:'This tutor needs an approved Firebase account before an intro can be assigned.'});
    if(!INTRO_TYPES[contentType]||!Number.isSafeInteger(size)||size<1||size>MAX_INTRO_BYTES)return reply(400,{ok:false,error:'Choose an MP4, WebM or MOV video no larger than 60 MB.'});
    if(!Number.isFinite(duration)||duration<=0||duration>MAX_INTRO_SECONDS)return reply(400,{ok:false,error:'Tutor introduction videos must be 60 seconds or shorter.'});
    const objectScope=scope==='production'?'tutor-media':'tutor-media-preview';
    const objectName=crypto.randomBytes(18).toString('hex')+'.'+INTRO_TYPES[contentType];
    const storagePath=objectScope+'/'+authUid+'/intro-video/'+objectName;
    return reply(200,{ok:true,storagePath,contentType});
   }
   if(body.action==='update-profile'){
    const p=body.profile||{},name=clean(p.name,80),phone=clean(p.phone,10),subjects=clean(p.subjects,180),experience=clean(p.experience,80),bio=clean(p.bio,600);
    if(name.length<2||!/^\d{10}$/.test(phone)||subjects.length<2||bio.length<20)return reply(400,{ok:false,error:'Check the name, 10-digit phone, subjects and introduction (at least 20 characters).'});
    const feeRaw=p.sessionFeePaise,sessionFeePaise=feeRaw===null||feeRaw===undefined||feeRaw===''?0:Number(feeRaw);
    if(!Number.isSafeInteger(sessionFeePaise)||sessionFeePaise<0||sessionFeePaise>10000000)return reply(400,{ok:false,error:'Set a valid 30-minute class fee from ₹0 to ₹100,000.'});
    const patch={name,phone,subjects,experience,bio,sessionFeePaise,updatedAt:admin.firestore.FieldValue.serverTimestamp(),updatedBy:actor.uid};
    const hasIntroVideo=Object.prototype.hasOwnProperty.call(p,'introVideoStoragePath');
    const oldIntroPath=clean(before.introVideoStoragePath,500);
    let validatedIntroPath='';
    if(hasIntroVideo){
     const newPath=clean(p.introVideoStoragePath,500),authUid=clean(before.authUid,128),objectScope=scope==='production'?'tutor-media':'tutor-media-preview';
     if(newPath){
      const prefix=objectScope+'/'+authUid+'/intro-video/';
      const objectName=newPath.slice(prefix.length);
      if(!authUid||!newPath.startsWith(prefix)||!/^[a-f0-9]{36}\.(mp4|webm|mov)$/i.test(objectName))return reply(400,{ok:false,error:'The uploaded intro does not match this tutor and data source. Please upload it again.'});
      const file=bucket().file(newPath),[metadata]=await file.getMetadata().catch(()=>[null]);
      if(!metadata)return reply(400,{ok:false,error:'The intro upload was not found in Firebase Storage. Upload it again.'});
      const size=Number(metadata.size||0),contentType=String(metadata.contentType||'').toLowerCase(),duration=Number(p.introVideoDurationSeconds),videoWidth=Math.round(Number(p.introVideoWidth)),videoHeight=Math.round(Number(p.introVideoHeight)),ratio=videoWidth/videoHeight;
      if(size<1||size>MAX_INTRO_BYTES||!INTRO_TYPES[contentType])return reply(400,{ok:false,error:'The uploaded intro must be a valid MP4, WebM or MOV video up to 60 MB.'});
      if(!Number.isFinite(duration)||duration<=0||duration>MAX_INTRO_SECONDS)return reply(400,{ok:false,error:'Tutor introduction videos must be 60 seconds or shorter.'});if(!Number.isSafeInteger(videoWidth)||!Number.isSafeInteger(videoHeight)||videoWidth<1||videoHeight<1||videoWidth>20000||videoHeight>20000||ratio<.2||ratio>5)return reply(400,{ok:false,error:'Could not read the introduction video orientation. Please choose the video again.'});
      // Remove Firebase download tokens so only short-lived server-issued links can read this object.
      const customMetadata={...(metadata.metadata||{}),firebaseStorageDownloadTokens:null};
      await file.setMetadata({metadata:customMetadata,cacheControl:'private, no-store',contentDisposition:'inline'});
      validatedIntroPath=newPath;patch.introVideoStoragePath=newPath;patch.introVideoDurationSeconds=Math.round(duration*10)/10;patch.introVideoWidth=videoWidth;patch.introVideoHeight=videoHeight;
      patch.introVideoUid=admin.firestore.FieldValue.delete();patch.introVideoUrl=admin.firestore.FieldValue.delete();
     }else{
      patch.introVideoStoragePath=admin.firestore.FieldValue.delete();patch.introVideoDurationSeconds=admin.firestore.FieldValue.delete();patch.introVideoWidth=admin.firestore.FieldValue.delete();patch.introVideoHeight=admin.firestore.FieldValue.delete();
      patch.introVideoUid=admin.firestore.FieldValue.delete();patch.introVideoUrl=admin.firestore.FieldValue.delete();
     }
    }
    await store.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists)throw new Error('Tutor record not found.');tx.update(ref,patch);});
    if(hasIntroVideo&&oldIntroPath&&oldIntroPath!==validatedIntroPath){
     const authUid=clean(before.authUid,128),expectedPrefix=(scope==='production'?'tutor-media':'tutor-media-preview')+'/'+authUid+'/intro-video/';
     if(authUid&&oldIntroPath.startsWith(expectedPrefix))await bucket().file(oldIntroPath).delete({ignoreNotFound:true}).catch(error=>console.error('Old tutor intro cleanup:',error.message));
    }
    await audit(store,actor,id,'profile_updated',currentStatus,currentStatus,{fields:['name','phone','subjects','experience','bio','sessionFeePaise',...(hasIntroVideo?['introVideoStoragePath']:[])],sessionFeePaise,introVideoUpdated:hasIntroVideo},scope);
    return reply(200,{ok:true,message:hasIntroVideo?(validatedIntroPath?'Tutor profile and introduction video saved.':'Tutor profile saved and introduction video removed.'):'Tutor profile and 30-minute class price saved.'});
   }
   if(body.action==='set-status'){
    const status=clean(body.status,20);if(!VALID_STATUSES.includes(status))return reply(400,{ok:false,error:'Invalid tutor status.'});
    if(status==='approved'){
     const account=await admin.auth().getUserByEmail(String(before.email||'').toLowerCase()).catch(()=>null);
     if(!account||!account.emailVerified)return reply(409,{ok:false,error:'This tutor needs a Firebase Authentication account with a verified email before approval.'});
     await store.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists)throw new Error('Tutor record not found.');const old=snap.data().status||'pending';const patch={status:'approved',authUid:account.uid,approvedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp(),updatedBy:actor.uid,deactivatedAt:admin.firestore.FieldValue.delete(),deactivatedBy:admin.firestore.FieldValue.delete()};tx.update(ref,patch);});
    }else{
     await store.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists)throw new Error('Tutor record not found.');const patch={status,updatedAt:admin.firestore.FieldValue.serverTimestamp(),updatedBy:actor.uid};if(status==='rejected')patch.reviewedAt=admin.firestore.FieldValue.serverTimestamp();if(status==='inactive'){patch.deactivatedAt=admin.firestore.FieldValue.serverTimestamp();patch.deactivatedBy=actor.uid;}tx.update(ref,patch);});
    }
    await audit(store,actor,id,'status_changed',currentStatus,status,{},scope);
    return reply(200,{ok:true,message:status==='approved'?'Tutor approved / reactivated.':status==='inactive'?'Tutor deactivated. Existing booking history was preserved.':status==='rejected'?'Tutor application rejected.':'Tutor status updated.'});
   }
   return reply(400,{ok:false,error:'Unknown action.'});
  }
  if(event.httpMethod==='GET'){
   await adminUser(event);
   const scope=normalizeScope(event.queryStringParameters?.scope);
   if(event.queryStringParameters?.bookings==='1'){
    const snap=await store.collection('tutorBookings'+(scope==='production'?'':'Preview')).orderBy('createdAt','desc').limit(200).get();
    const bookings=snap.docs.map(doc=>{const d=doc.data();return {id:doc.id,tutorName:clean(d.tutorName,90),studentName:clean(d.studentName,90),email:clean(d.email,160),phone:clean(d.phone,20),date:clean(d.date,10),startTime:clean(d.startTime,5),endTime:clean(d.endTime,5),amountPaise:Number(d.amountPaise||0),status:clean(d.status,30),paymentStatus:clean(d.paymentStatus,30),paymentId:clean(d.paymentId,100),paymentOrderId:clean(d.paymentOrderId,100),refundStatus:clean(d.refundStatus,30),refundId:clean(d.refundId,100),refundMessage:clean(d.refundMessage,200),createdAt:d.createdAt?.toDate?.().toISOString()||null};});
    return reply(200,{ok:true,scope,bookings});
   }
   const appCollection=applicationsCollection(scope);
   const status=clean(event.queryStringParameters?.status||'pending',20),limit=Math.min(100,Math.max(1,Number(event.queryStringParameters?.limit)||40));
   if(status!=='all'&&!VALID_STATUSES.includes(status))return reply(400,{ok:false,error:'Invalid status filter.'});
   const counts={};
   await Promise.all(VALID_STATUSES.map(async s=>{try{const snap=await store.collection(appCollection).where('status','==',s).count().get();counts[s]=snap.data().count;}catch{counts[s]=null;}}));
   let query=store.collection(appCollection).orderBy(admin.firestore.FieldPath.documentId());
   if(status!=='all')query=query.where('status','==',status);
   const cursor=clean(event.queryStringParameters?.cursor,180);
   if(cursor){const cursorSnap=await store.collection(appCollection).doc(cursor).get();if(cursorSnap.exists)query=query.startAfter(cursorSnap);}
   const snap=await query.limit(limit+1).get(),hasMore=snap.docs.length>limit,docs=hasMore?snap.docs.slice(0,limit):snap.docs;
   return reply(200,{ok:true,scope,applications:docs.map(serialize),counts,nextCursor:hasMore?docs[docs.length-1].id:null});
  }
  return reply(405,{ok:false,error:'Method not allowed.'});
 }catch(e){console.error('Tutor applications:',e.message);return reply(e.status||400,{ok:false,error:e.message||'Request failed.'});}
};

const handler = exports.handler;
exports.handler = async event => {
 if(event.httpMethod==='OPTIONS')return cors.options(event);
 const response=await handler(event);
 return {...response,headers:{...(response.headers||{}),...cors.headers(event)}};
};
