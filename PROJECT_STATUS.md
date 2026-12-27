## 2026-12-27 Phase 3 Step 4: FLUX.2 Klein 4B, 30-second deadline, inspection after delivery
- LIVE TESTS: NOT RUN (AI workspace: no credentials, api.cloudflare.com blocked). No HTTP status, image, generation time, Llama findings or edit result. Klein 4B is NOT verified.
- Verified in the AI workspace: npm test 59/59 (mocked), npm run build passes, 24 checks in headless Chrome against a stand-in provider (that stand-in is not part of the project).
- Stand-in timings show the app's own limits only: Gemma stalled, image after 4.9 s; FLUX stalled, message after 20.5 s; both stalled, 24.5 s; server silent, 29.7 s.
- Unknown until a real run: whether Gemma answers within 4 s and FLUX within 20 s at 1024x768.
- Automatic correction mode still edits without per-edit approval (up to 2), now after the first image is shown. Manual mode asks first.
- Not added: a Fast Generation (smaller size) option. Measure first.
- Limits: a request aborted by a deadline may still be billed; a hidden browser tab can delay timers; server state is in memory (one process). Not checked: Safari, Firefox, physical devices.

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

# Project status (five page environments, 2026-12-27)
## Profile system and Home cleanup (2026-12-27): complete
Verified: build, 13 tests and 41 browser checks at 1366 and 390 px pass (history gone from Home, profile save/refresh/edit/validation, greeting, history records intact, sidebar, access code). Generate, Repair and History content unchanged. Not checked: Safari, Firefox, physical devices, real AI provider. Profile artwork is a low-resolution cut from a mockup.
## Settings page background (2026-12-27): complete
Verified: build and 13 tests pass; Home, Generate, Repair, History screenshots pixel-identical at 1366 and 390 px; Settings text and sign-in unchanged at 1920, 1440, 1366, 820 and 390 px. Not checked: Safari, Firefox, physical devices.
## History page redesign (2026-12-27): complete
Verified: build and 13 tests pass; Home, Generate, Repair, Settings screenshots pixel-identical at 1366 and 390 px; History checked with sample records at 1440, 1366, 820 and 390 px (thumbnails, enhanced prompt, open version, download). Not checked: Safari, Firefox, physical devices.
## Repair page redesign (2026-12-27): complete, throne artwork added
Verified: build and 13 tests pass; Home, Generate, History, Settings screenshots pixel-identical at 1366 and 390 px; repair upload, removal, drop, both modes and Inspect tested at 1440, 1366, 820 and 390 px up to the 'provider not configured' reply. Not checked: Safari, Firefox, physical devices, real AI provider.
## Generate page redesign (2026-12-27, supersedes older Generate notes below)
Verified: `npm run build` and `npm test` (13) pass; Home, Repair, History and Settings screenshots pixel-identical at 1920, 1366 and 390 px; Generate controls tested at 1366 and 390 px (preview with a stand-in response). Not checked: Safari, Firefox, physical devices, real AI provider.
## Home page redesign (2026-12-27, supersedes older Home notes below)
Home no longer uses a full-screen backdrop: it has a grey-black gradient, a racing-image hero and two image cards. Other pages are unchanged.
Verified: `npm ci`, `npm test`, `npm run build` pass. Headless Chromium: card sizes match the previous build at 1920, 1366, 1024, 820, 390 and 320 px; no horizontal overflow; three images load; sidebar/bottom navigation and both cards work at 1920 and 390 px.
Not checked: Safari, Firefox, physical devices, measured text contrast on the new Home page, real AI provider.
Estimated completion: about 75% (a judgment; the real AI provider is still unverified).

## Done
- Each page has its own full-screen anime artwork, panel tint and accent colours (public/images/{home,generate,repair,history,settings}-bg.webp), with one shared page header, cards, buttons and navigation.
- Themed not-found page.
- Upload, generate and repair pages; three separate AI modules with Cloudflare adapters; orchestrator; version 0 saved before AI calls; report per version; 80% satisfaction rule.
- Security: signed session cookie, optional access code (required in production), origin check, signed job token bound to owner, image and prompt, single-use server-recorded consent, 2 approved corrections per job, rate limits, image content check.
- Manual correction panel (select or ignore issues, own instructions, review, approve).
- Settings shows real credential status and access-code sign-in.

## Verification (five page environments, 2026-12-27)
- `npm ci`, `npm test` (13 passed) and `npm run build` pass.
- Headless Chromium against the production build, with a stand-in AI provider kept outside the project: 54 checks over all five pages (artwork per page after in-app navigation, sign-in, generate, automatic and manual correction, rating, two-correction limit, repair upload, history, download).
- Text contrast measured against the painted artwork at 1440, 820 and 390 px: every line measured meets WCAG AA.
- No horizontal overflow or console errors on the five pages from 320 to 2560 px wide, including a landscape phone.
- Not done: real AI provider call, Safari and Firefox, physical devices, screen reader test.

## Known limits
- Artwork is 1536x864, so large and high-DPI screens upscale it and it looks slightly soft.
- Portrait screens show the artwork as a band at the top, so more of each wide scene stays in frame. Very wide screens crop it top and bottom.
- At 1280x720 and 1366x768 the Generate button sits just below the fold (it did before this change too).
- Security state is in memory: use one server process, not serverless. Restarts reset rate limits and approvals.
- A re-upload starts a new job with a fresh correction allowance (rate limits still apply).
- Job tokens expire after 24 h; History cannot reopen a job for correction.
- Llama 4 Scout image input matches Cloudflare's SDK but is not live-tested. FLUX.2 references are shrunk below 512x512.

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
