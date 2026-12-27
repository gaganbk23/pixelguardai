// MOCKED: never contacts Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { generateImage, MODELS, type Timings } from '../lib/ai/image-engine';
import { planPrompt } from '../lib/ai/prompt-agent';
process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
delete process.env.IMAGE_MODEL;
console.info = () => {};
const png = await sharp({ create: { width: 1024, height: 768, channels: 3, background: 'red' } }).png().toBuffer();
let sent: { url: string; body: any; signal: AbortSignal }[] = [];
const answer = (body: object = { result: { image: png.toString('base64') } }) => { sent = []; globalThis.fetch = (async (url: any, init: any) => { sent.push({ url, ...init }); return Response.json(body); }) as typeof fetch; };

test('Klein 4B is the default model, and 9B can still be selected', async () => {
  answer();
  await generateImage({ prompt: 'x', ratio: '4:3' });
  assert.equal(sent[0].url, 'https://api.cloudflare.com/client/v4/accounts/test-account/ai/run/@cf/black-forest-labs/flux-2-klein-4b');
  process.env.IMAGE_MODEL = MODELS.klein9b;
  await generateImage({ prompt: 'x', ratio: '4:3' });
  assert.match(sent[1].url, /flux-2-klein-9b$/);
  delete process.env.IMAGE_MODEL;
});

test('the prompt is sent unchanged, sizes are supported, and no steps field exists', async () => {
  const prompt = 'Exactly ONE red (#D10000) car, facing LEFT.\nNo people — ünïcode kept.';
  for (const [ratio, width, height] of [['1:1', 1024, 1024], ['4:3', 1024, 768], ['16:9', 1024, 576], ['9:16', 576, 1024]] as const) {
    answer();
    await generateImage({ prompt, ratio });
    const form = sent[0].body as FormData;
    assert.ok(form instanceof FormData);
    assert.equal(form.get('prompt'), prompt);
    assert.deepEqual([form.get('width'), form.get('height')], [String(width), String(height)]);
    for (const side of [width, height]) assert.ok(side >= 256 && side <= 1920);
    assert.deepEqual([...form.keys()], ['prompt', 'width', 'height']);
  }
});

test('seed and guidance are sent only when given, including seed 0', async () => {
  answer();
  await generateImage({ prompt: 'x', ratio: '4:3', seed: 0, guidance: 2 });
  const form = sent[0].body as FormData;
  assert.deepEqual([form.get('seed'), form.get('guidance'), form.has('steps')], ['0', '2', false]);
});

test('a reference goes as input_image_0 bytes under 512x512, and the original is untouched', async () => {
  answer();
  const original = new Blob([new Uint8Array(png)], { type: 'image/png' });
  await generateImage({ prompt: 'edit', ratio: '4:3', reference: original });
  const reference = (sent[0].body as FormData).get('input_image_0') as Blob;
  const { width, height, format } = await sharp(Buffer.from(await reference.arrayBuffer())).metadata();
  assert.deepEqual([format, width! < 512, height! < 512], ['png', true, true]);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), png);
});

test('base64 is decoded byte for byte, timed, and bad replies are refused', async () => {
  answer();
  const timings: Timings = {};
  const image = await generateImage({ prompt: 'x', ratio: '4:3', timings });
  assert.equal(image.type, 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  assert.ok(timings.providerMs! >= 0 && timings.decodeMs! >= 0);
  for (const bad of [{}, { result: {} }, { result: { image: '' } }, { result: { image: 'bm90IGFuIGltYWdl' } }]) {
    answer(bad);
    await assert.rejects(generateImage({ prompt: 'x', ratio: '4:3' }), /no valid image/);
  }
});

test('a passed deadline aborts the one request and is reported as a timeout', async () => {
  let calls = 0;
  globalThis.fetch = (async (_: any, init: any) => { calls++; return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))); }) as typeof fetch;
  // AbortSignal.timeout does not keep Node running on its own.
  const alive = setInterval(() => {}, 1000);
  await assert.rejects(generateImage({ prompt: 'x', ratio: '4:3', signal: AbortSignal.timeout(50) }), (e: any) => e.timedOut === true && /timed out/.test(e.message));
  clearInterval(alive);
  assert.equal(calls, 1);
});

test('Gemma receives the original prompt verbatim with the accuracy rules', async () => {
  const plan = { enhancedPrompt: 'p', requirements: [{ id: 'r1', description: 'd', importance: 'critical' }], objects: [], colors: [], positions: [], actions: [], composition: [], clarificationNeeded: [], preserve: [], assumptions: [] };
  answer({ choices: [{ message: { content: JSON.stringify(plan) } }] });
  const original = 'Two green apples LEFT of one blue mug. No people.';
  await planPrompt(original);
  const [system, user] = JSON.parse(sent[0].body as string).messages;
  assert.equal(JSON.parse(user.content).originalPrompt, original);
  for (const rule of [/exact object counts/, /directions and orientations/, /every exclusion/, /no negative prompt/, /HEX/, /never contradict/]) assert.match(system.content, rule);
});
