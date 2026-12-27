// One real, billable FLUX request: a plain still life, no reference image, never retried.
// Run it once. If it is blocked too, stop generating and report a possible false positive.
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { generateImage, imageModel } from '../lib/ai/image-engine';
import { configured, ProviderError } from '../lib/ai/providers/cloudflare';

const prompt = 'A simple photograph of three oranges on a wooden table in a bright sunlit kitchen.';
const model = imageModel();
const name = `test-output/flux-diagnostic-${Date.now()}`;

if (!configured()) {
  console.error('NOT RUN: set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in .env.local. Nothing was sent.');
  process.exit(1);
}
await mkdir('test-output', { recursive: true });
let outcome: object;
try {
  // 4:3 matches scripts/test-flux.ts, so the prompt is what differs from the rejected run.
  const image = await generateImage({ prompt, ratio: '4:3' }); // throws unless every pixel decodes
  const bytes = Buffer.from(await image.arrayBuffer());
  const { width, height } = await sharp(bytes).metadata();
  const file = `${name}.${image.type.split('/')[1]}`;
  await writeFile(file, bytes, { flag: 'wx' });
  outcome = { result: 'IMAGE_RETURNED', file, type: image.type, width, height, bytes: bytes.length };
} catch (e: any) {
  const blocked = e instanceof ProviderError && e.code === 'IMAGE_OUTPUT_MODERATED';
  outcome = {
    result: e.code ?? 'FAILED', httpStatus: e.status, providerError: e.detail ?? e.message, requestId: e.requestId, cfRay: e.ray,
    ...(blocked && { finding: 'Possible provider-side moderation false positive. Stop generation attempts.' }),
  };
  process.exitCode = 1;
}
const record = { at: new Date().toISOString(), model, prompt, referenceImages: 0, ...outcome };
await writeFile(`${name}.json`, JSON.stringify(record, null, 2), { flag: 'wx' });
console.log(record);
