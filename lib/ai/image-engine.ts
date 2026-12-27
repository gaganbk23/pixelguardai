import sharp from 'sharp';
import { call, ProviderError } from './providers/cloudflare';
import { DeadlineError } from '../deadline';
import type { Requirement } from '../types';

export const MODELS = {
  lucidOrigin: '@cf/leonardo/lucid-origin',
  fluxSchnell: '@cf/black-forest-labs/flux-1-schnell',
  klein4b: '@cf/black-forest-labs/flux-2-klein-4b',
  klein9b: '@cf/black-forest-labs/flux-2-klein-9b',
} as const;

export const imageModel = () => process.env.IMAGE_MODEL || MODELS.lucidOrigin;
const isKlein = (model: string) => model.includes('flux-2-klein');

const SIZES: Record<string, number[]> = { '1:1': [1024, 1024], '4:3': [1024, 768], '16:9': [1024, 576], '9:16': [576, 1024] };
const bytes = async (b: Blob) => Buffer.from(await b.arrayBuffer());
// Cloudflare requires FLUX.2 input images to be smaller than 512x512.
const small = async (b: Blob) => new Blob([new Uint8Array(await sharp(await bytes(b)).rotate().resize(511, 511, { fit: 'inside', withoutEnlargement: true }).png().toBuffer())], { type: 'image/png' });
const MIME: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };

async function decode(phase: string, data: unknown): Promise<Blob> {
  const bad = () => new ProviderError(`${phase}: no valid image was returned.`);
  if (typeof data !== 'string' || !data) throw bad();
  const out = new Uint8Array(Buffer.from(data, 'base64'));
  try {
    const image = sharp(out);
    const { format = '' } = await image.metadata();
    await image.stats(); // reads every pixel, so a truncated file fails here
    if (!MIME[format]) throw bad();
    return new Blob([out], { type: MIME[format] });
  } catch { throw bad(); }
}

export type Timings = { promptMs?: number; providerMs?: number; decodeMs?: number };
type Options = { guidance?: number; seed?: number; signal?: AbortSignal; timings?: Timings; deadline?: number };

const FLAGGED = 3030;
const BLOCKED = "The image provider's safety system blocked the generated image, so nothing was returned. This can happen even with harmless requests. It was not retried automatically.";

function forUser(e: unknown) {
  if (!(e instanceof ProviderError) || !e.status) return e;
  if (e.providerCodes?.includes(FLAGGED)) e.code = 'IMAGE_OUTPUT_MODERATED';
  console.error('[flux]', e.code ?? 'PROVIDER_ERROR', `HTTP ${e.status}`, e.detail, `request=${e.requestId ?? 'none'}`, `ray=${e.ray ?? 'none'}`);
  e.message = e.safeMessage = e.code ? BLOCKED : e.safeMessage!;
  return e;
}

async function generateWithModel(
  phase: string,
  model: string,
  prompt: string,
  [width, height]: number[],
  images: Blob[] = [],
  { guidance, seed, signal, timings = {}, deadline }: Options = {}
): Promise<Blob> {
  const expired = () => { if (deadline !== undefined && Date.now() >= deadline) throw new DeadlineError(); };
  if (!prompt.trim()) throw new ProviderError(`${phase}: a prompt is required.`);
  if (images.length > 4) throw new ProviderError(`${phase}: at most 4 reference images are allowed.`);

  let payload: FormData | Record<string, unknown>;
  if (isKlein(model)) {
    const form = new FormData();
    form.set('prompt', prompt);
    form.set('width', String(width));
    form.set('height', String(height));
    if (guidance !== undefined) form.set('guidance', String(guidance));
    if (seed !== undefined) form.set('seed', String(seed));
    for (const [i, image] of images.entries()) form.set(`input_image_${i}`, await small(image), `input${i}.png`);
    payload = form;
  } else {
    payload = {
      prompt,
      width,
      height,
      ...(model.includes('schnell') ? { num_steps: 4 } : { steps: 12 }),
      ...(guidance !== undefined ? { guidance } : {}),
      ...(seed !== undefined ? { seed } : {}),
    };
  }

  expired();
  const sent = Date.now();
  const data = await call(phase, `run/${model}`, payload, 0, signal).catch(e => { throw forUser(e); });
  timings.providerMs = Date.now() - sent;
  const image = await decode(phase, data.result?.image);
  timings.decodeMs = Date.now() - sent - timings.providerMs;
  expired();
  return image;
}

export async function generateImage(input: { prompt: string; reference?: Blob; references?: Blob[]; ratio: string; size?: [number, number]; resolution?: '1K' } & Options): Promise<Blob> {
  const refs = input.references ?? (input.reference ? [input.reference] : []);
  const model = refs.length > 0 && !isKlein(imageModel()) ? MODELS.klein4b : imageModel();
  return generateWithModel('Image Generation', model, input.prompt, input.size ?? SIZES[input.ratio] ?? SIZES['1:1'], refs, input);
}

export async function repairImage(input: { previous: Blob; requirements: Requirement[]; instruction: string; feedback?: string; preserve: string[] }): Promise<Blob> {
  const { width = 1, height = 1, orientation = 1 } = await sharp(await bytes(input.previous)).metadata();
  const [w, h] = orientation >= 5 ? [height, width] : [width, height];
  const size = [w, h].map(v => Math.max(256, Math.round(v * 1024 / Math.max(w, h) / 16) * 16));
  const model = imageModel();
  if (isKlein(model)) {
    const prompt = `Edit image 0. ${input.instruction}${input.feedback ? ` User request: ${input.feedback}.` : ''}${input.preserve.length ? ` Keep unchanged: ${input.preserve.join(', ')}.` : ''}`;
    return generateWithModel('Image Repair', model, prompt, size, [input.previous]);
  }
  const prompt = `${input.instruction}${input.feedback ? ` ${input.feedback}.` : ''}${input.preserve.length ? ` Keep: ${input.preserve.join(', ')}.` : ''}`;
  return generateWithModel('Image Repair', model, prompt, size, []);
}