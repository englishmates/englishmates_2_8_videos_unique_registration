# Englishmates LMS Content Security Audit

**Audit date:** 13 December 2026
**Workspace branch:** `codex/release-2026-12-09`
**Deployment status:** Workspace only. No Netlify deploy was triggered, no Firebase rules were published, and no production records were changed.

## Executive summary

The LMS already has useful server-side controls: Netlify functions verify Firebase identities, check active enrollment before protected lesson playback and file access, and issue short-lived Cloudflare Stream or Firebase Storage URLs. Firestore client rules deny direct access to LMS records.

The main remaining limitation is that current delivery is not DRM. A signed link or an unlisted YouTube ID can be copied while authorized; a browser cannot reliably prevent screen capture. The LMS also has no native Android project, so Android `FLAG_SECURE` cannot be applied to this web/PWA/TWA code. PDF download remains enabled because students have an existing need to download workbooks.

This pass adds practical deterrents and server checks. It does not claim complete anti-piracy protection and it is not live yet.

## Existing architecture and access paths

| Area | Current implementation found |
| --- | --- |
| Website | Static HTML/CSS/JavaScript; shared Netlify Functions API. The public frontend config routes deploy previews to their own functions and the production site to the production Netlify functions. |
| Authentication | Firebase Authentication; LMS functions verify Firebase ID tokens server-side. |
| Course records | Firestore LMS data is served through Netlify functions using Firebase Admin. Firestore rules deny direct client read/write to protected LMS records. |
| Video | Cloudflare Stream signed tokens are generated only after the LMS checks the lesson and enrollment. Legacy unlisted YouTube lessons still return their video ID to an authorized learner. Tutor introduction videos are promotional and use a separate signed playback route. |
| PDFs | Private Storage objects are checked server-side and returned as Firebase signed read URLs expiring after 20 minutes. Both inline and attachment URLs are issued. The attachment/download behavior is deliberate. |
| Public media | Course thumbnails, homepage media, and tutor profile photos remain public for discovery/marketing. They are not premium protected lesson assets. |
| Admin | LMS administrative actions use the existing server-side admin identity check. Admin LMS UI calls the protected API; it does not write security records directly. |
| Payments/enrollment | Existing Razorpay verification and admin cash approval paths remain in place. This security work does not change paid enrollment state. |

## Findings and changes

### Implemented in this workspace

1. **Learning-session limit and revocation.** Protected lesson and course-material requests now use a Firebase-verified sign-in identity (`uid` plus Firebase `auth_time`) as the session key. The default limit is three concurrent learning sign-ins and an admin can set a limit from one to five. Sessions become inactive after 30 days without protected-content activity. Students can revoke their other sessions; admins can revoke a session or reset a learner's sessions. Self-reset now requires an active enrollment and is rate-limited.
2. **Server-side checks remain authoritative.** Session and rate checks run in Netlify functions. They do not rely on localStorage or a browser-provided device ID. Every protected request continues to check course enrollment/expiry before returning content.
3. **Dynamic visible watermark deterrent.** Protected playback and the PDF viewer show the learner name, student ID, masked phone when available, and a short session tag. Its on-screen position moves. This is a visible deterrent rendered by the page, not DRM or a tamper-proof watermark embedded in the video/PDF.
4. **Content request throttling and audit events.** Protected lesson-list, playback, and material endpoints have per-user rate limits. Authorization failures, allowed playback/material access, session-limit blocks, and admin session actions are recorded without raw IP address or full browser fingerprint.
5. **Admin LMS security panel.** Admins can view active/revoked learning sessions and recent protected-content events, change the session limit, revoke a session, or reset a learner's sessions.
6. **Course file upload validation.** The local Storage rules and LMS server upload checks validate allowed extensions/MIME types and cap course materials at 25 MB. Direct course-material storage reads remain admin-only; students receive time-limited server-issued links.
7. **Safer, actionable Gemini failure message.** The Fluency Coach now returns the upstream HTTP status/API status and a sanitized reason when Google rejects a request; logs omit the key, learner prompt, request headers, and full provider response.
8. **Razorpay checkout guidance.** The Calling Pass explains that Razorpay first opens its hosted checkout: the learner selects UPI there, mobile checkout may hand off to a supported UPI app, and desktop may offer QR. It is not a direct UPI deep link from the Englishmates button.

### Important limitations / not implemented

- **No browser screenshot guarantee.** Chrome, Edge, Firefox, and Safari do not offer a reliable web API for blocking every screenshot or screen recording. Disabling right-click or keyboard shortcuts would not solve this and was not represented as a protection.
- **No Android `FLAG_SECURE`.** This repository has a web app/TWA wrapper configuration, not a native Android source project with a controlled WebView. `FLAG_SECURE` cannot be added from page JavaScript.
- **No browser DRM integration.** Cloudflare signed playback is access control, not Widevine/FairPlay DRM. DRM would require a supported provider and account configuration; no paid service was purchased or activated.
- **Legacy YouTube lessons.** Their unlisted IDs can be copied by an enrolled learner and may continue to work outside Englishmates. Migrate those lessons to signed Cloudflare Stream for stronger access control.
- **Signed Storage links are bearer links.** A copied PDF URL can be used until its 20-minute expiry. PDF downloads and browser printing remain possible by design. The PDF watermark is an overlay around the embedded viewer, not a rendered watermark baked into every page.
- **Images.** Public course art and tutor profile images remain public. No student-specific protected image delivery pipeline was added because these are public-facing assets in the current architecture. Premium diagrams should be embedded in a protected PDF/video or moved to a dedicated authenticated delivery path before being treated as confidential.
- **Session identity is approximate.** One Firebase sign-in (`auth_time`) is the unit of session tracking; this is not hardware identity or reliable device fingerprinting. A sign-in may continue to use an already-issued Cloudflare token until its expiry (normally at least 20 minutes, and up to four hours based on lesson length). Revocation blocks the next LMS authorization but cannot claw back an already issued URL immediately.
- **Access-event retention.** Security event and rate-limit documents currently have no automatic TTL cleanup. The admin view is capped at recent records, but stored history can grow; add a deliberate retention/cleanup policy before sustained high traffic.
- **Firebase rules are only workspace files.** The updated `storage.rules` and `firestore.rules` have not been published. Existing production rules are still the ones enforced by Firebase until a separately approved rules release.
- **Provider setup is not verified by repository inspection.** This workspace cannot read Netlify secret values, Google AI Studio account eligibility, Cloudflare account configuration, Razorpay dashboard mode, or deployed function logs. No credential values were read or printed.

## Razorpay troubleshooting finding

The yearly Calling Pass path is implemented as: authenticated user → Netlify `calling-billing` creates a Razorpay order using server-only `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` → checkout opens with that `order_id` → server verifies signature and confirms the payment is captured before activating the pass.

The code currently pre-fills email only, so it does not request a UPI-preselected checkout. Razorpay web Checkout is expected to open first; the user chooses UPI within it. On mobile, a supported UPI app can open after the learner selects it. Desktop may show a QR to scan. A button click is not expected to jump directly into a UPI app. Razorpay documents the server-created order and the UPI Intent/QR flows as separate steps; test mode does not perform real UPI app/QR redirects.

If the checkout window itself never appears, read the status message next to the button. The code distinguishes missing Netlify function variables, a failed checkout script load, order/API errors, payment failures, and Firebase permission errors. Likely account-side causes include variables missing from the active deploy context, test keys being used while expecting a real payment, UPI not enabled/approved in Razorpay, a blocked checkout script/network, or an order-creation error. The precise live cause cannot be determined without the actual checkout status or Netlify function log. Never send the secret key.

## Gemini Fluency Coach troubleshooting finding

The function route exists and the configured model name `gemini-3.8-flash` is listed as a stable Gemini API model in Google's current model documentation. The server requires a verified Firebase sign-in, an active unexpired course enrollment, the Fluency Coach consent checkbox, `GEMINI_API_KEY`, and `FIREBASE_SERVICE_ACCOUNT_JSON` for the function's deploy context. It enforces a limit of ten responses per learner per India-local day.

Likely causes for a learner's failure are: no active/approved enrollment, unchecked Gemini privacy consent, daily quota exhausted, missing or wrong-context Netlify function variable, invalid/mismatched Firebase service-account JSON, Google rejecting the key/project/model, or a transient Gemini quota/service error. The API key belongs only in Netlify Functions and must never be put in frontend JavaScript. The new handler makes Google's HTTP status and safe reason visible, which identifies which branch applies after that function version is deployed. The actual failing runtime response could not be read from this local workspace.

## Files changed for this security/troubleshooting pass

- `admin-lms.html` — admin Content security panel and session controls.
- `learning-room.html` — moving learner watermark, PDF viewer overlay, and learner session-reset action.
- `netlify/lambda-handlers/lms-api.js` — backend enrollment/session/rate checks, admin session actions, event logging, and file validation.
- `netlify/lib/content-security.js` — session-key, browser-label, and file metadata helpers.
- `storage.rules` — allowed course file MIME/extension/size enforcement; local draft only.
- `firestore.rules` — explicit server-only rules for new security collections; local draft only.
- `netlify/lambda-handlers/fluency-coach.js` — sanitized Google API diagnostics for the reported Coach failure.
- `community-profile.html` — clarifies what Razorpay web checkout does for UPI on mobile and desktop.
- `tests/content-security.test.js` — helper validation tests.
- `.codex-security-backup-2026-12-13.zip` and `.codex-security-backup-2026-12-13/` — pre-change backup created before the security edits.

Other modified files in the branch predate this security pass and were preserved; they are not listed above as security changes.

## Validation performed

- Content-security helper tests: **14 passed, 0 failed** (`npm test`).
- `node --check` for the LMS API handler and content-security helper: **passed**.
- Inline JavaScript syntax checks for `admin-lms.html` and `learning-room.html`: **passed**.
- No Firebase emulator or Netlify deploy-preview test was run. No real Razorpay payment, Gemini API request, Cloudflare playback, Android device, DRM, screenshot, or screen-recording test was possible from this repository-only check.
- This is therefore **unit/static validation**, not end-to-end security certification or live readiness approval.

## Cost estimate (INR)

No new paid video/DRM product or subscription was added. The incremental fixed monthly cost of these code changes is **₹0**. Firestore activity is usage-based: its standard free tier currently includes up to 50,000 document reads/day and 20,000 writes/day (shared with the rest of this project). A protected content request adds approximately 7–9 Firestore reads and 3–4 writes, depending on current session count and retries. At 1,000 protected requests/day, that is roughly 7,000–9,000 additional reads and 3,000–4,000 writes/day before other site traffic; this often remains within the free daily allowance only if existing project usage leaves enough headroom. Beyond free quota, the exact INR amount depends on the Firestore location, current Google Cloud SKU currency conversion, storage, and network egress. Check Firebase Console → Firestore → Usage and Google Cloud Billing for the project's actual estimate.

Gemini API usage, Cloudflare Stream, Storage egress, and existing Agora/STT usage are separate existing usage costs and are not included in the content-security estimate.

## Preview and rollback instructions

1. Keep this on the existing non-production workspace branch until the working tree is reviewed. Do not publish the rules or deploy this code from this report alone.
2. Before a Deploy Preview can fully validate admin uploads, the matching Firebase rules must be validated safely (prefer Firebase Emulator) or separately approved for publication; rules are project-wide even when storage paths are named `-preview`.
3. Review the Netlify build, Functions logs, student course playback/PDF downloads, admin course file upload, payment confirmation, AI Coach, tutor pages, and other existing website flows in a Deploy Preview.
4. If rolling back before deployment, restore only the security-pass files from `.codex-security-backup-2026-12-13.zip` or revert the security-only commit once one exists. Do not restore the whole repository snapshot because it would overwrite unrelated branch work.
5. A production rollback must include any Firebase rules release as a separate rollback step; reverting website code does not roll back Firebase rules.
