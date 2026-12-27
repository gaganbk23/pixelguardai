## 2026-12-27 Phase 3 Step 4: FLUX.2 Klein 4B, 30-second deadline, inspection after delivery
- LIVE TESTS: NOT RUN (AI workspace: no credentials, api.cloudflare.com blocked). No HTTP status, image, generation time, Llama findings or edit result. Klein 4B is NOT verified.
- Default IMAGE_MODEL is now @cf/black-forest-labs/flux-2-klein-4b. 9B is still selectable. No steps parameter is sent.
- Generate: Gemma (max 4 s) -> FLUX (max 20 s) -> image. Server answers within 27 s; the browser gives up at 29.7 s with the timeout message. Limits are in lib/deadline.ts. An elapsed timer is shown.
- Llama runs afterwards in POST /api/agent/inspect (session plus signed job token bound to image and prompt). UI states: pending, complete, correction recommended, approval required, failed (with retry).
- Gemma too slow or unavailable: the original prompt is sent unchanged and the person is told; the checklist is built at inspection. An unusable reply or an auth error still stops the run.
- Gemma instructions now cover counts, directions, exclusions, lighting and HEX colours; exclusions are phrased positively for FLUX.
- Fixed: Gemma and Llama errors no longer show Cloudflare's text in the browser; an earlier version's report is no longer shown on a newer, uninspected image.
- Added: scripts/test-flux-4b.ts (npm run test:flux-4b, :inspect, :edit), tests/flux4b.test.ts, tests/delivery.test.ts, app/api/agent/inspect/route.ts, lib/deadline.ts.
- Changed: lib/agent/orchestrator.ts, lib/ai/{image-engine,prompt-agent,providers/cloudflare}.ts, lib/server/security.ts, lib/storage/image-storage.ts, lib/types.ts, app/api/agent/route.ts, components/{workspace,jobs}.tsx, scripts/{test-gemma,test-flux,diagnose-flux}.ts, tests/flux.test.ts, package.json, .env.example.
- Not committed to git.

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

# Changelog
## 2026-12-27, Profile system and Home cleanup
Home no longer lists saved jobs. Settings is now Profile (/settings): four-field profile in localStorage ('pixelguard-profile') plus AI Configuration. Home greets by name. Art: public/images/profile-thinking-bg.webp, cut from the user's mockup.
## 2026-12-27, Settings page background
New industrial-tools artwork (public/images/settings-hero-bg.webp), centred content, charcoal cards. Modified app/globals.css only. settings-bg.webp is now unused (kept).
## 2026-12-27, History page redesign
Grey-black background, large hero with public/images/history-hero-picnic.webp, orange accents, dark cards. Modified app/globals.css only. history-bg.webp is now unused (kept).
## 2026-12-27, Repair hero artwork
Added public/images/repair-hero-throne.webp to the Repair hero only; narrower title panel. Modified app/globals.css and notes.
## 2026-12-27, Repair page redesign (artwork pending)
Grey-black background, large hero, crimson accents, preview panel aligned and sticky. Castle backdrop removed. Throne artwork NOT supplied yet. Modified app/globals.css only.
## 2026-12-27, Generate page redesign
Grey-black background, large hero with the cosmic artwork, gold accents, preview panel aligned and sticky again. Added public/images/generate-hero-cosmic.webp. Modified app/globals.css only (no component or backend changes).
## 2026-12-27, Home page redesign
Home only: grey-black background; large hero with the racing artwork behind the existing title plate; anime-artist and landscape images on the two cards (card sizes unchanged); "what missed" corrected to "what was missed". Added public/images/home-{hero-racing,generate-card,repair-card}.webp. Modified app/page.tsx, app/globals.css.
## 2026-12-26
Created V1 core app. Dependencies: next, react, tailwindcss, lucide-react, typescript. Tests: see PROJECT_STATUS.md.

## Continuation, 2026-12-26 (supersedes anything older above)
Done: Satisfaction UI with 80% rule; job rating fields; 'assets' store (IndexedDB v2, add-only versions); multipart image delivery; enhancedPrompt and report saved; double-submit guard.
Not done: Run npm install, build and route checks; test the v1 to v2 database upgrade; send retry request (previous image, findings, feedback) to the orchestrator; manual correction UI; show versions in History.
Tests: tsx --test tests/*.test.ts passed (1). Chromium harness of Workspace with a TEST FIXTURE response: PNG/JPG/WebP upload and replace, remove, empty prompt, 79% keep path, IndexedDB write: passed. NOT run: npm install/build (no network), routes, Next pages, refresh, 80%+ and NO paths in the browser.
Files: components/{satisfaction,workspace,jobs}.tsx, lib/satisfaction.ts, lib/storage/image-storage.ts, lib/agent/orchestrator.ts, app/api/agent/route.ts, tests/satisfaction.test.ts
Completion estimate: about 55%.
Next action: npm install && npm run build.

## 2026-12-26, continuation 2
Feedback correction: Satisfaction -> explicit approval -> POST /api/agent/retry -> runFeedbackRepair (plan, edit previous image, inspect) -> new add-only version. History shows saved version thumbnails, downloads, enhanced prompt, correction count, rating and approval.
Modified: lib/agent/{orchestrator,state-machine}.ts, lib/ai/prompt-agent.ts, lib/storage/image-storage.ts, lib/satisfaction.ts, components/{satisfaction,workspace,jobs}.tsx, app/api/agent/retry/route.ts (new), tests/retry.test.ts (new)
Passed: `npx tsx --test tests/*.test.ts` (5 tests); tsc 6.0.3 on lib, API routes and tests (project pins TS 7); Chromium smoke test of Workspace with fixture responses (rate low, save feedback, approve, provider failure, retry, 2 versions, 1 job).
NOT run: npm install, npm run build, the Next.js pages/routes in a dev server, History page in a browser, database upgrade. TSX files were bundled but not type-checked.

## Update 2026-12-26, continuation 3 (supersedes conflicting text above)
Done: real Cloudflare adapters for all three models; upload saved as version 0 before any AI call (repair mode); inspection report stored per version. `sharp` added to package.json.
Passed: `tsx --test tests/*.test.ts` (8 tests, provider calls mocked, sharp from a global install); tsc 6.0.3 on lib, app/api, tests.
Failed/not run: `npm ci` crashed (no network), so no production build, dev server or browser test. No real provider call was made.
Unverified: image input format for Llama 4 Scout (its published schema lists only `prompt`); test this first with real credentials.
Limits: FLUX.2 reference images must be under 512x512, so repairs lose fine detail.
Not done: manual correction panel; history comparison; server-side consent check, auth, rate limit and retry cap (/api/agent/retry still trusts approved=true: do not deploy publicly).
Next: npm install && npm run build, then one real generate-inspect-repair run.

## 2026-12-26, V3 stabilization
Retry endpoint secured (session, job token, consent route, limits); manual correction panel; settings status; dependency-free `npm test` (13 passed); manual repair mode now shows the inspected upload. Build not verified.

## 2026-12-26, UI redesign
New theme, sidebar and mobile tab bar, home hero, two-column workspace, history cards, rating screens. Workspace now shows the enhanced prompt and inspection report; history thumbnails use the latest saved version. Added self-hosted Sora and Manrope fonts. No API, lib or env changes.

## 2026-12-26, Home hero artwork
Added public/images/home-bg.webp as the Home hero background (cover, center, left-side gradient; stacked above the text on narrow screens). Other pages unchanged. Build and 13 tests pass; Home checked in Chromium at 1440, 1024, 820 and 390 px.

## 2026-12-26, Generate and Repair banners
Added public/images/generate-bg.webp and repair-bg.webp as page title banners (lossless conversions of the supplied PNGs). Banner height follows the window so the main button stays in view on laptops; prompt box reduced to 4 rows. Build and 13 tests pass; checked in Chromium at 1440, 1280, 820 and 390 px.

## 2026-12-27, five page environments
Replaced the shared purple and blue gradient and the three earlier artworks with one full-screen artwork per page (Home, Generate, Repair, History, Settings), each with its own panel tint, accent colours and crop for landscape and portrait screens. Added a shared page header (components/page-header.tsx) and a themed 404 (app/not-found.tsx). History and Settings gained a one-line description. Presentation only: app/api, lib, tests and packages are unchanged. Build and 13 tests pass.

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
