// LIVE and billable. Calls FLUX.2 Klein 4B through the app's image engine: no orchestrator, no Gemma.
// Nothing is retried. Each command makes only the requests listed.
//   npm run test:flux-4b          one 1024x768 generation, fixed seed, no reference image
//   npm run test:flux-4b:inspect  one Llama 4 Scout request on the image from the last generation
//   npm run test:flux-4b:edit     one edit of that image (sent as input_image_0), then one Llama request
// To benchmark another size: npm run test:flux-4b -- --size=768x576
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { generateImage, repairImage, MODELS, type Timings } from '../lib/ai/image-engine';
import { inspectImage } from '../lib/ai/visual-inspector';
import { configured } from '../lib/ai/providers/cloudflare';
import { IMAGE_LIMIT_MS } from '../lib/deadline';
import type { Requirement } from '../lib/types';

const OUT = 'test-output';
const SEED = 1234;
const PROMPT = 'Create a photorealistic red sports car parked beside a clear blue lake at sunset. The car must face LEFT. Show exactly ONE car. The entire vehicle must be visible. The lake must be blue. Clearly show sunset lighting. Do not add additional vehicles or people.';
const EDIT = 'Keep the original red sports car, its exact appearance, position, colour and direction. Change only the distant background to include green mountains and preserve all other elements.';
const list = (items: string[]): Requirement[] => items.map((description, i) => ({ id: `r${i + 1}`, description, importance: 'critical' }));
const CHECKS = ['A red sports car is present.', 'The lake is blue.', 'The car is facing left: its front points to the left edge of the image.', 'The car is completely visible.', 'The scene shows sunset.', 'Exactly one car is present.', 'There are no unwanted vehicles.', 'There are no unwanted people.'];

const mode = process.argv.includes('--edit') ? 'edit' : process.argv.includes('--inspect') ? 'inspect' : 'generate';
const sizeArg = process.argv.find(a => a.startsWith('--size='))?.slice(7) ?? '1024x768';
const size = sizeArg.split('x').map(Number) as [number, number];

function stop(why: string): never {
  console.error(`NOT RUN: ${why} Nothing was sent.`);
  process.exit(1);
}
if (!configured()) stop('set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in .env.local.');
if (size.length !== 2 || !size.every(n => Number.isInteger(n) && n >= 256 && n <= 1920)) stop('--size must look like 768x576, with each side from 256 to 1920.');
if (process.env.IMAGE_MODEL && process.env.IMAGE_MODEL !== MODELS.klein4b) console.warn(`WARNING: IMAGE_MODEL is ${process.env.IMAGE_MODEL}, so the APP is not using 4B. This test still does. Edit .env.local.`);
process.env.IMAGE_MODEL = MODELS.klein4b;
await mkdir(OUT, { recursive: true });

// Watch what really leaves this machine and what really comes back.
const requests: { url: string; httpStatus?: number; requestId?: string; cfRay?: string; prompt?: string; reference?: object }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init: any) => {
  const seen: (typeof requests)[number] = { url: String(url).replace(/accounts\/[^/]+/, 'accounts/[redacted]') };
  requests.push(seen);
  if (init.body instanceof FormData) {
    seen.prompt = String(init.body.get('prompt'));
    const reference = init.body.get('input_image_0') as Blob | null;
    if (reference) {
      const { width, height } = await sharp(Buffer.from(await reference.arrayBuffer())).metadata();
      seen.reference = { field: 'input_image_0', width, height, bytes: reference.size };
    }
  }
  const res = await realFetch(url, init);
  Object.assign(seen, { httpStatus: res.status, requestId: res.headers.get('cf-ai-req-id') ?? undefined, cfRay: res.headers.get('cf-ray') ?? undefined });
  return res;
}) as typeof fetch;

const stamp = Date.now();
const since = (t: number) => Math.round(performance.now() - t);
const failure = (e: any) => ({
  result: e.code ?? (e.timedOut ? 'TIMEOUT' : 'FAILED'), error: e.detail ?? e.message, requestId: e.requestId ?? requests.at(-1)?.requestId,
  ...(e.code === 'IMAGE_OUTPUT_MODERATED' && { finding: "Rejected by the provider's safety system. Stopped here: not retried, and nothing was changed to get around it." }),
});
async function save(name: string, image: Blob) {
  const file = `${OUT}/${name}-${stamp}.${image.type.split('/')[1]}`;
  const bytes = Buffer.from(await image.arrayBuffer());
  await writeFile(file, bytes, { flag: 'wx' }); // never overwrites an earlier image
  const { width, height } = await sharp(bytes).metadata();
  return { file, type: image.type, imageWidth: width, imageHeight: height, bytes: bytes.length };
}
async function lastGeneration() {
  const names = (await readdir(OUT)).filter(n => /^flux4b-generate-\d+\.json$/.test(n)).sort();
  if (!names.length) stop('run npm run test:flux-4b first.');
  const record = JSON.parse(await readFile(`${OUT}/${names.at(-1)}`, 'utf8'));
  if (record.result !== 'IMAGE_RETURNED') stop(`the last generation did not return an image (${record.result}).`);
  return { file: record.file as string, image: new Blob([new Uint8Array(await readFile(record.file))], { type: record.type }) };
}
async function inspect(image: Blob, checks: string[]) {
  const started = performance.now();
  try {
    const report = await inspectImage(image, list(checks));
    return { result: 'INSPECTED', llamaMs: since(started), report };
  } catch (e) { process.exitCode = 1; return { ...failure(e), llamaMs: since(started) }; }
}

let outcome: Record<string, any>;
if (mode === 'generate') {
  const requestStartedAt = new Date().toISOString(), started = performance.now(), timings: Timings = {};
  try {
    const image = await generateImage({ prompt: PROMPT, ratio: '4:3', size, seed: SEED, timings }); // throws unless every pixel decodes
    const totalMs = since(started);
    outcome = { result: 'IMAGE_RETURNED', requestStartedAt, modelResponseMs: timings.providerMs, decodeMs: timings.decodeMs, totalMs, withinAppImageLimit: timings.providerMs! <= IMAGE_LIMIT_MS, ...await save('flux4b-image', image) };
  } catch (e) { process.exitCode = 1; outcome = { ...failure(e), requestStartedAt, totalMs: since(started) }; }
  Object.assign(outcome, { model: MODELS.klein4b, requestedSize: size.join('x'), seed: SEED, referenceImages: 0, prompt: PROMPT });
} else if (mode === 'inspect') {
  const { file, image } = await lastGeneration();
  outcome = { inspectedFile: file, ...await inspect(image, CHECKS) };
} else {
  const { file, image } = await lastGeneration();
  const started = performance.now();
  try {
    const edited = await repairImage({ previous: image, requirements: [], instruction: EDIT, preserve: [] });
    const editMs = since(started);
    const saved = await save('flux4b-edit', edited);
    outcome = { result: 'EDIT_RETURNED', originalFile: file, editMs, ...saved, inspection: await inspect(edited, [...CHECKS, 'Green mountains are visible in the distant background.']) };
  } catch (e) { process.exitCode = 1; outcome = { ...failure(e), originalFile: file, editMs: since(started) }; }
}

const record = { test: mode, at: new Date().toISOString(), ...outcome, requests };
await writeFile(`${OUT}/flux4b-${mode}-${stamp}.json`, JSON.stringify(record, null, 2), { flag: 'wx' });
console.log(JSON.stringify(record, null, 2));
console.log(`Saved ${OUT}/flux4b-${mode}-${stamp}.json`);
if (mode === 'edit' && outcome.result === 'EDIT_RETURNED') console.log('Llama sees only the edited image. Open both files yourself to check it is the same car in the same place.');
console.log(process.exitCode ? 'LIVE TEST FAILED' : `LIVE ${mode.toUpperCase()} REQUEST COMPLETED${mode === 'generate' ? '' : ': read the findings above'}`);
