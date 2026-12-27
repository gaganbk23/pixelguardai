// MOCKED: never contacts Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { call } from '../lib/ai/providers/cloudflare';
import { generateImage } from '../lib/ai/image-engine';
import { runGeneration } from '../lib/agent/orchestrator';

process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
delete process.env.IMAGE_MODEL;
const logs: string[] = [];
console.info = () => {}; console.error = (...a: unknown[]) => { logs.push(a.join(' ')); };
const mock = (fn: (url: string, init: any) => any) => { globalThis.fetch = (async (u: string, i: any) => fn(u, i)) as typeof fetch; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const png = (await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).png().toBuffer()).toString('base64');
const image = () => Response.json({ result: { image: png } });
const timedOut = (e: any) => e.timedOut === true;

test('a timeout while the body is being read is reported as a timeout', async () => {
  mock(() => ({ ok: true, status: 200, json: () => new Promise(() => {}) }));
  const c = new AbortController(); setTimeout(() => c.abort(), 30);
  await assert.rejects(call('P', 'x', {}, 2, c.signal), timedOut);
});

test('cancelling during the retry pause issues no further fetch', async () => {
  let n = 0; mock(() => { n++; return new Response('busy', { status: 503 }); });
  const c = new AbortController(); setTimeout(() => c.abort(), 30);
  await assert.rejects(call('P', 'x', {}, 2, c.signal), timedOut);
  assert.equal(n, 1);
});

test('provider text reaches the redacted log, not the response', async () => {
  logs.length = 0;
  mock(() => Response.json({ errors: [{ code: 10000, message: 'private detail test-token' }] }, { status: 401 }));
  const result = await runGeneration({ prompt: 'x', ratio: '1:1', deadline: Date.now() + 20_000 });
  assert.equal(result.state, 'FAILED');
  assert.doesNotMatch(JSON.stringify({ ...result, versions: [] }), /private detail|test-token/);
  assert.match(logs.join(), /private detail \[redacted\]/);
  assert.doesNotMatch(logs.join(), /test-token/);
});

test('FLUX gets only the time Gemma left over', async () => {
  let flux: AbortSignal | undefined;
  mock(async (url, init) => {
    if (!url.includes('/run/')) { await wait(150);
      const lists = Object.fromEntries(['objects', 'colors', 'positions', 'actions', 'composition', 'clarificationNeeded', 'preserve', 'assumptions'].map(k => [k, []]));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ ...lists, enhancedPrompt: 'x', requirements: [{ id: 'r1', description: 'x' }] }) } }] });
    }
    flux = init.signal;
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  });
  const start = Date.now();
  const result = await runGeneration({ prompt: 'x', ratio: '1:1', deadline: start + 3_400 });
  assert.equal(result.errorCode, 'GENERATION_TIMEOUT');
  assert.ok(flux?.aborted);
  assert.ok(Date.now() - start <= 3_600);
});

test('an expired deadline sends nothing, and a late image is rejected after decoding', async () => {
  let n = 0; mock(async () => { n++; await wait(60); return image(); });
  const late = (e: any) => e.name === 'DeadlineError';
  await assert.rejects(generateImage({ prompt: 'x', ratio: '1:1', deadline: Date.now() - 1 }), late);
  assert.equal(n, 0);
  await assert.rejects(generateImage({ prompt: 'x', ratio: '1:1', deadline: Date.now() + 30 }), late);
  assert.equal(n, 1);
});
