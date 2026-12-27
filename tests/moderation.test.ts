// MOCKED: never contacts Cloudflare. The rejection copies the wording of the real FLUX 3030 error.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { generateImage } from '../lib/ai/image-engine';
import { POST as signIn } from '../app/api/session/route';
import { POST as agent } from '../app/api/agent/route';
import { POST as consent } from '../app/api/agent/consent/route';
import { POST as retry } from '../app/api/agent/retry/route';

process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
const logged: string[] = [];
console.error = (...a: unknown[]) => { logged.push(a.join(' ')); };

const ID = '00000000-0000-4000-8000-000000000000';
const FLAGGED = `AiError: AiError: Your output has been flagged. Please choose another prompt / input image combination (${ID})`;
const LEAK = /AiError|Cloudflare says|flagged|00000000-0000|test-token|test-account/;
const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: 'red' } }).png().toBuffer();
const upload = () => new Blob([new Uint8Array(png)], { type: 'image/png' });
const plan = { enhancedPrompt: 'p', requirements: [{ id: 'r1', description: 'blue', importance: 'critical' }], objects: [], colors: [], positions: [], actions: [], composition: [], clarificationNeeded: [], preserve: [], assumptions: [] };

let code = 3030, runs = 0; // every FLUX call in this file is rejected
globalThis.fetch = (async (url: string, init: any) => {
  if (url.includes('/run/')) {
    runs++;
    return Response.json({ success: false, errors: [{ code, message: code === 3030 ? FLAGGED : 'Invalid data type' }] }, { status: 400, headers: { 'cf-ray': 'test-ray' } });
  }
  const content = init.body.includes('image_url') ? { requirements: [{ requirementId: 'r1', status: 'not_satisfied' }] } : plan;
  return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
}) as any;

const session = async () => (await signIn(new Request('http://t', { method: 'POST' }))).headers.get('set-cookie')!.split(';')[0];
const form = (fields: Record<string, string | Blob>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const send = (route: (r: Request) => Promise<Response>, body: FormData, cookie: string) => route(new Request('http://t', { method: 'POST', body, headers: { cookie } }));

test('3030 is its own category, sent once, with a friendly message', async () => {
  code = 3030; runs = 0;
  await assert.rejects(generateImage({ prompt: 'x', ratio: '1:1' }), (e: any) => {
    assert.equal(e.code, 'IMAGE_OUTPUT_MODERATED'); assert.equal(e.status, 400); assert.equal(e.requestId, ID); assert.equal(e.ray, 'test-ray');
    assert.match(e.message, /safety system blocked/); assert.doesNotMatch(e.message, LEAK);
    return true;
  });
  assert.equal(runs, 1);
  assert.match(logged.at(-1)!, /IMAGE_OUTPUT_MODERATED HTTP 400 3030: AiError/);
});

test('an ordinary HTTP 400 is not treated as moderation', async () => {
  code = 5004; runs = 0;
  await assert.rejects(generateImage({ prompt: 'x', ratio: '1:1' }), (e: any) => e.code === undefined && e.message === 'Image Generation: provider returned HTTP 400.' && e.detail === '5004: Invalid data type');
  assert.equal(runs, 1);
});

test('blocked generation: 422, FAILED, no image or token, one FLUX call', async () => {
  code = 3030; runs = 0;
  const res = await send(agent, form({ prompt: 'oranges', jobId: 'a', correction: 'automatic' }), await session());
  assert.equal(res.status, 422);
  const text = await res.text(), data = JSON.parse(text);
  assert.equal(data.state, 'FAILED'); assert.equal(data.errorCode, 'IMAGE_OUTPUT_MODERATED'); assert.equal(data.token, undefined);
  assert.doesNotMatch(text, LEAK);
  assert.equal(runs, 1);
});

test('blocked automatic repair returns the original, byte for byte, and nothing else', async () => {
  code = 3030; runs = 0;
  const res = await send(agent, form({ prompt: 'blue', jobId: 'b', correction: 'automatic', image: upload() }), await session());
  assert.equal(res.status, 422);
  const out = await res.formData();
  assert.deepEqual([...out.keys()], ['result', 'version0']);
  assert.deepEqual(Buffer.from(await (out.get('version0') as Blob).arrayBuffer()), png);
  const result = String(out.get('result'));
  assert.match(JSON.parse(result).message, /earlier images are unchanged/);
  assert.doesNotMatch(result, LEAK);
  assert.equal(runs, 1);
});

test('blocked approved repair: previous image unchanged and no correction used up', async () => {
  code = 3030;
  const cookie = await session();
  const first = await (await send(agent, form({ prompt: 'blue', jobId: 'c', correction: 'manual', image: upload() }), cookie)).formData();
  const fields = { token: JSON.parse(String(first.get('result'))).token, prompt: 'blue', feedback: 'make it blue' };
  // The limit is 2 corrections: two blocked attempts must still leave a third approval available.
  for (let i = 0; i < 2; i++) {
    runs = 0;
    const approval = await (await send(consent, form(fields), cookie)).json();
    const res = await send(retry, form({ ...fields, consent: approval.consent, image: upload() }), cookie);
    assert.equal(res.status, 422);
    const text = await res.text();
    assert.match(text, /previous image is unchanged/); assert.doesNotMatch(text, LEAK);
    assert.equal(runs, 1);
  }
  assert.equal((await send(consent, form(fields), cookie)).status, 200);
});
