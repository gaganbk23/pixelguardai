## 2026-12-27 Phase 3 Step 4: FLUX.2 Klein 4B, 30-second deadline, inspection after delivery
- LIVE TESTS: NOT RUN (AI workspace: no credentials, api.cloudflare.com blocked). No HTTP status, image, generation time, Llama findings or edit result. Klein 4B is NOT verified.
- First image: /api/agent -> runGeneration() (Gemma, FLUX). Report: /api/agent/inspect -> runInspection() (Llama, then automatic repairs if chosen). Repair mode still uses run() in one request.
- Time limits: lib/deadline.ts. Raising one means lowering another: prompt + image + 3 s reply must fit within the 27 s server limit.
- The inspect route accepts only the current version of the caller's own job, once per successful inspection. The automatic flag comes from the signed token.
- Live script: scripts/test-flux-4b.ts. Records and images go to test-output/.
- If your .env.local sets IMAGE_MODEL to 9B, the app keeps using 9B. Change it.

## 2026-12-27 Phase 3 Step 3: Llama 4 Scout (@cf/meta/llama-4-scout-17b-16e-instruct)
- LIVE TEST: NOT RUN (AI sandbox: no credentials, api.cloudflare.com does not resolve). There is no HTTP status, model response or usage. Llama is NOT verified.
- Request format checked against Cloudflare's own SDK (workers-ai-provider 4.0.1): an image_url part holding a data URI, which the code already sends. Endpoint and format unchanged.
- Fixed, each reproduced with a mocked reply and covered by tests/llama.test.ts:
  - missing or unreadable image data threw a raw library error;
  - a numeric requirementId (1 for "1") discarded the model's finding;
  - a short data URI echoed in a Cloudflare error reached the error message (shared transport);
  - a timeout while reading the reply said "invalid provider response" (shared transport).
- Added: scripts/test-llama.ts and npm run test:llama (one request through inspectImage(), with the Step 3 vision prompt added; no FLUX, Gemma or orchestrator).
- Verified in the AI sandbox: npm test 36/36 (mocked), type check and npm run build pass. The script was rehearsed with a fake fetch; that is not a Llama result.
- Not changed: Gemma and FLUX modules, orchestrator, types, UI. Inspection is still not retried on 429 or 5xx.
- Known, not changed: inspector errors in the UI still quote Cloudflare's redacted text; transparent pixels reach the inspector as black.
- Next: add credentials to .env.local, run npm run test:llama once, and record HTTP status, usage and checks here (on failure also requestId and cfRay). If it fails, keep test-output/ and read modelReply before changing code.
- Not committed to git: the earlier Gemma and FLUX work is uncommitted too, and this milestone is not live-verified.

## 2026-12-27 FLUX 3030 output moderation handling
- Real FLUX result (owner's run): HTTP 400, code 3030 "Your output has been flagged". A safety rejection of the output, not proof of a malformed request.
- Changed: 3030 is now IMAGE_OUTPUT_MODERATED (lib/ai/image-engine.ts): friendly message, API status 422, no automatic retry, earlier images kept. FLUX error messages no longer quote Cloudflare; redacted detail and request ID go to the server log. Safety filters and request parameters unchanged.
- Also changed: lib/ai/providers/cloudflare.ts, lib/types.ts, lib/agent/orchestrator.ts, both agent routes, components/workspace.tsx, tests/flux.test.ts, package.json.
- Added: scripts/diagnose-flux.ts (npm run diagnose:flux: one still-life request, no reference image), tests/moderation.test.ts.
- Gemma and Llama modules unchanged. Their errors still show Cloudflare's redacted text in the UI.
- Verified in the AI sandbox: mocked tests with global sharp 0.35.5 (# pass 29 # fail 0); server-code type check with tsc 6.0.3; Workspace and route handlers in headless Chromium with a fake provider, without Next.js.
- NOT RUN: production build (Next.js could not be installed offline), LIVE diagnostic (no network or credentials). FLUX is NOT verified.
- 3030 is not in Cloudflare's public error table; community reports show it on harmless FLUX.2 klein requests.
- Rule: never auto-retry, disable or evade provider safety filtering.
- Next: npm ci, npm test, npm run build, then npm run diagnose:flux once. Blocked again: stop, and report a possible false positive to Cloudflare with the request ID. Image returned: look at it, then plan an editing test.

## 2026-12-27 FLUX HTTP 400 debugging
- First live generation failed with HTTP 400. Cause UNKNOWN: the response body was discarded.
- Changed: lib/ai/providers/cloudflare.ts now reports Cloudflare's error (redacted, max 1200 chars). test-flux.ts makes one request per run. Request parameters unchanged.
- Mocked tests (AI sandbox, global sharp): # pass 24 # fail 0 
- Next: npm run test:flux once and record the full error or success. FLUX is not verified.

## 2026-12-27 Phase 3 Step 2: FLUX.2 Klein 9B
- Changed: lib/ai/image-engine.ts (image integrity and MIME checks, up to 4 references, guidance/seed). No automatic retry for image calls.
- Added: scripts/test-flux.ts, tests/flux.test.ts, npm run test:flux, test-output/ ignored.
- Mocked tests in the AI sandbox (global sharp): # pass 22 # fail 0 
- LIVE generation: NOT RUN. LIVE editing: NOT RUN. Production build: NOT RUN.
- Gemma: verified per owner (HTTP 200, 18/18, build passed). Llama untouched.
- Next: npm test, npm run test:flux, npm run build. Then Llama 4 Scout.

## 2026-12-27 Phase 3 Step 1: Gemma 4 (@cf/google/gemma-4-26b-a4b-it)
- Done: JSON schema output, new plan fields, validation, retries (Gemma only), clearer auth errors, npm run test:gemma.
- Files: lib/ai/providers/cloudflare.ts, lib/ai/prompt-agent.ts, lib/types.ts, package.json, tests/{gemma,flow,retry}.test.ts, scripts/test-gemma.ts, these 5 docs.
- Offline mocked tests: # pass 18 # fail 0 
- Type check: Gemma files only (exit 0). Full type check and production build NOT run (dependencies not installable).
- LIVE CLOUDFLARE TEST: NOT RUN. Gemma is unverified.
- Open: new fields not shown in UI; clarificationNeeded does not pause a run.
- Next: npm install, npm run test:gemma, npm run build. Only after they pass, verify FLUX.

# Handoff
Profile (2026-12-27): route /settings, labelled Profile. components/profile-form.tsx, components/greeting.tsx, lib/storage/profile-storage.ts; styles in the "Settings layout" block of app/globals.css. Home no longer uses Jobs.
Settings (2026-12-27): styles are the Settings variables at the top of app/globals.css and the "Settings layout" block at its end. This replaces the Settings artwork notes below.
History (2026-12-27): styles are the History variables at the top of app/globals.css and the "History layout" block at its end. This replaces the History artwork notes below.
Repair (2026-12-27): styles are the Repair variables at the top of app/globals.css and the "Repair layout" block at its end. This replaces the Repair artwork notes below.
Generate (2026-12-27): grey-black with a hero image; styles are the Generate variables at the top of app/globals.css and the "Generate layout" block at its end. This replaces the Generate artwork notes below.
Home (2026-12-27): styles are the Home variables at the top of app/globals.css plus the "Home layout" block at its end (unlayered on purpose). Images: public/images/home-{hero-racing,generate-card,repair-card}.webp. This replaces the Home artwork notes below.
Next.js App Router, TypeScript, Tailwind v4, IndexedDB. Node >= 22.15.
Run: `npm ci`, `npm test`, `npm run build`, `npm start`. Copy .env.example to .env.local; set APP_ACCESS_CODE and SESSION_SECRET.
Flow: /api/session, /api/agent (returns job token), /api/agent/inspect, /api/agent/consent, /api/agent/retry. Security code: lib/server/security.ts.
Checkpoints are git commits. Status and limits: PROJECT_STATUS.md.
UI: shared components and per-page values in app/globals.css; navigation in components/nav.tsx; page title plate in components/page-header.tsx; artwork layer and page transition in app/template.tsx.
Environments: the block at the top of app/globals.css sets each page's artwork, crop (landscape and portrait), panel tint, accents and title position. Per-screen overrides of those values must stay outside @layer, or they are silently ignored.
Artwork: public/images/{home,generate,repair,history,settings}-bg.webp, 1536x864, byte-identical to the supplied files. The earlier Home, Generate and Repair images are in git at checkpoint 4 (a8f493f).

## Phase 2 stability audit (27 Dec 2026)
- Results: build and type check pass, 13/13 tests pass. Browser checks (dev server, 1280px and 375px): five pages with no horizontal overflow or load errors; profile persistence, greeting update, upload/remove work. Expected 503 without credentials.
- Fixed: Generate/Inspect could stay stuck on a non-JSON session error; access-code sign-in failed silently on network or invalid responses.
- Untested: drag and drop, artwork appearance, rating/retry/manual correction in the browser, any live AI call.
- Open: a correction does not block a new Generate/Inspect; server state is in memory (single instance only); login rate limit is shared by all visitors; History has no delete.
- Next: set APP_ACCESS_CODE and Cloudflare credentials in .env.local; check the three model IDs against the Cloudflare catalog; with owner approval test planning, then generation, inspection, and one approved retry.

## Provider transport fixes (27 Dec 2026)
- Combined abort signal now covers reply parsing; a cancelled retry pause sends nothing more.
- Provider text is only in redacted server logs and `error.detail`, never in `error.message`.
- One generation deadline now also covers decoding and delivery.
- Mocked only: npm test 64/64, build and tsc pass. No live Cloudflare calls.
- Open: the late-delivery 504 branch in app/api/agent/route.ts has no direct test; repair and inspection have no overall deadline; live behaviour is unverified.
