import { planPrompt } from '../ai/prompt-agent';
import { generateImage, repairImage, type Timings } from '../ai/image-engine';
import { inspectImage } from '../ai/visual-inspector';
import { ProviderError, unavailable } from '../ai/providers/cloudflare';
import { DeadlineError, IMAGE_LIMIT_MS, PROMPT_LIMIT_MS, RESPOND_RESERVE_MS, TIMEOUT_MESSAGE, withDeadline } from '../deadline';
import type { ErrorCode, Plan, Report, Requirement } from '../types';
import { move, type State } from './state-machine';
export const MAX_REPAIRS = 2;
function machine(start: State) {
  let state = start;
  const events: { state: State; at: string }[] = [];
  const go = (to: State) => { state = move(state, to); events.push({ state, at: new Date().toISOString() }); };
  return { go, events, now: () => state };
}
// Provider text is for the server log only. The browser gets the message without it.
function publicMessage(e: unknown, fallback: string) {
  if (!(e instanceof ProviderError)) return fallback;
  return e.safeMessage ?? e.message;
}
const isTimeout = (e: unknown) => e instanceof DeadlineError || (e instanceof ProviderError && !!e.timedOut);
// Inspects the newest version and, in automatic mode, corrects it up to MAX_REPAIRS times.
async function inspectAndCorrect(go: (to: State) => void, prompt: string, requirements: Requirement[], auto: boolean, versions: Blob[], reports: Report[]) {
  go('INSPECTING'); let report = await inspectImage(versions[versions.length - 1], requirements); reports.push(report);
  for (let n = 0; auto && n < MAX_REPAIRS && report.recommendedAction === 'repair'; n++) {
    go('REPAIRING');
    const fix = await planPrompt(prompt, { findings: report.requirements });
    const image = await repairImage({ previous: versions[versions.length - 1], requirements, instruction: fix.enhancedPrompt, preserve: fix.preserve });
    versions.push(image);
    go('REINSPECTING'); report = await inspectImage(image, requirements); reports.push(report);
  }
  go(report.recommendedAction === 'accept' ? 'COMPLETED' : !auto && report.recommendedAction === 'repair' ? 'WAITING_FOR_USER' : 'NEEDS_REVIEW');
}
export async function run(input: { prompt: string; ratio: string; auto: boolean; image?: Blob; reference?: Blob }) {
  const { go, events, now } = machine('CREATED');
  const versions: Blob[] = [];
  const reports: Report[] = []; // reports[i] belongs to versions[i]
  let enhancedPrompt: string | undefined;
  let requirements: Requirement[] = [];
  try {
    go('PLANNING'); const plan = await planPrompt(input.prompt); go('PLAN_READY'); enhancedPrompt = plan.enhancedPrompt; requirements = plan.requirements;
    let image = input.image;
    if (!image) { go('GENERATING'); image = await generateImage({ prompt: plan.enhancedPrompt, reference: input.reference, ratio: input.ratio }); go('GENERATED'); }
    versions.push(image);
    await inspectAndCorrect(go, input.prompt, requirements, input.auto, versions, reports);
    return { state: now(), events, versions, reports, report: reports.at(-1), requirements, enhancedPrompt, message: 'Finished.' };
  } catch (e) {
    go('FAILED');
    const known = e instanceof ProviderError ? e : undefined;
    const kept = known?.code && versions.length ? ' Your earlier images are unchanged.' : '';
    return { state: now(), events, versions, reports, report: reports.at(-1), requirements, enhancedPrompt, errorCode: known?.code, message: publicMessage(e, 'The agent run failed.') + kept };
  }
}

// GEMMA -> FLUX -> return. Inspection is a separate request, so it cannot delay the first image.
// `deadline` is a Date.now() time: each stage gets only what is left of it.
export async function runGeneration(input: { prompt: string; ratio: string; reference?: Blob; deadline: number }) {
  const { go, events, now } = machine('CREATED');
  const left = () => input.deadline - Date.now();
  const overall = new AbortController(); // one timer for the whole request
  const overallTimer = setTimeout(() => overall.abort(new DOMException('deadline', 'TimeoutError')), Math.max(0, left()));
  const timings: Timings = {};
  let plan: Plan | undefined;
  let promptNote: string | undefined;
  const planned = () => ({ enhancedPrompt: plan?.enhancedPrompt, requirements: plan?.requirements ?? [], assumptions: plan?.assumptions ?? [], clarifyingQuestions: plan?.clarifyingQuestions ?? [], promptNote, timings });
  try {
    go('PLANNING');
    const started = Date.now();
    try {
      plan = await withDeadline(Math.min(PROMPT_LIMIT_MS, left()), signal => planPrompt(input.prompt, undefined, AbortSignal.any([signal, overall.signal])));
    } catch (e) {
      // Gemma being slow or down must not cost the person their image: their own words are sent unchanged,
      // and they are told. A reply that cannot be used may be a refusal, so that still stops the run.
      if (!(isTimeout(e) || unavailable(e))) throw e;
      promptNote = `${isTimeout(e) ? `Prompt preparation did not finish within ${PROMPT_LIMIT_MS / 1000} seconds` : 'Prompt preparation failed'}, so your original wording was sent to the image model unchanged.`;
    }
    timings.promptMs = Date.now() - started;
    go('PLAN_READY'); go('GENERATING');
    const budget = Math.floor(Math.min(IMAGE_LIMIT_MS, left() - RESPOND_RESERVE_MS));
    if (budget <= 0) throw new DeadlineError();
    // FLUX is limited to `budget`; decoding may use the rest of the server's time.
    const image = await withDeadline(left(), () => generateImage({ prompt: plan?.enhancedPrompt ?? input.prompt, reference: input.reference, ratio: input.ratio, signal: AbortSignal.any([overall.signal, AbortSignal.timeout(budget)]), deadline: input.deadline, timings }));
    go('GENERATED');
    return { state: now(), events, versions: [image], ...planned(), errorCode: undefined as ErrorCode | undefined, message: 'Image generated. AI inspection is pending.' };
  } catch (e) {
    go('FAILED');
    const errorCode: ErrorCode | undefined = isTimeout(e) ? 'GENERATION_TIMEOUT' : e instanceof ProviderError ? e.code : undefined;
    return { state: now(), events, versions: [] as Blob[], ...planned(), errorCode, message: isTimeout(e) ? TIMEOUT_MESSAGE : publicMessage(e, 'Image generation failed.') };
  } finally { clearTimeout(overallTimer); }
}

// The second request: Llama inspects the delivered image, then automatic mode corrects as before.
export async function runInspection(input: { prompt: string; image: Blob; requirements: Requirement[]; auto: boolean }) {
  const { go, events, now } = machine('GENERATED');
  const versions: Blob[] = [input.image];
  const reports: Report[] = [];
  let requirements = input.requirements;
  try {
    // Empty only when Gemma missed its generation deadline: build the checklist now, with no rush.
    if (!requirements.length) requirements = (await planPrompt(input.prompt)).requirements;
    await inspectAndCorrect(go, input.prompt, requirements, input.auto, versions, reports);
    return { state: now(), events, versions, reports, report: reports.at(-1), requirements, message: 'AI inspection complete.' };
  } catch (e) {
    go('FAILED');
    const why = publicMessage(e, 'The inspection failed.');
    const message = !reports.length ? `AI inspection failed, so this image has not been checked. ${why}`
      : `Automatic correction stopped. ${why} Your earlier images are unchanged.`;
    return { state: now(), events, versions, reports, report: reports.at(-1), requirements, errorCode: e instanceof ProviderError ? e.code : undefined, message };
  }
}

export type RepairRequest = { prompt: string; previousPrompt?: string; image: Blob; requirements: Requirement[]; report?: Report; score?: number; feedback: string; areas: string[] };
const phases = { planPrompt, repairImage, inspectImage }; // replaceable in tests only
// One user-approved edit of the previous image. It never calls generateImage.
export async function runFeedbackRepair(input: RepairRequest, ai = phases) {
  let state: State = 'CREATED';
  const events: { state: State; at: string }[] = [];
  const go = (to: State) => { state = move(state, to); events.push({ state, at: new Date().toISOString() }); };
  const versions: Blob[] = [];
  let enhancedPrompt: string | undefined;
  let requirements = input.requirements;
  try {
    go('PLANNING');
    const plan = await ai.planPrompt(input.prompt, { findings: input.report?.requirements, score: input.score, instructions: input.feedback, categories: input.areas, previousPrompt: input.previousPrompt, requirements });
    go('PLAN_READY'); enhancedPrompt = plan.enhancedPrompt;
    if (!requirements.length) requirements = plan.requirements;
    go('REPAIRING');
    const image = await ai.repairImage({ previous: input.image, requirements, instruction: plan.enhancedPrompt, feedback: [input.areas.join(', '), input.feedback].filter(Boolean).join('. '), preserve: plan.preserve });
    versions.push(image);
    go('REINSPECTING');
    const report = await ai.inspectImage(image, requirements);
    go(report.recommendedAction === 'accept' ? 'COMPLETED' : 'NEEDS_REVIEW');
    return { state: state as State, events, versions, report, requirements, enhancedPrompt, message: 'Correction finished.' };
  } catch (e) {
    go('FAILED');
    const known = e instanceof ProviderError ? e : undefined;
    const why = publicMessage(e, 'The correction failed.');
    return { state: state as State, events, versions, requirements, enhancedPrompt, errorCode: known?.code, message: versions.length ? `The image was edited but could not be inspected. ${why}` : `${why} Your previous image is unchanged.` };
  }
}
