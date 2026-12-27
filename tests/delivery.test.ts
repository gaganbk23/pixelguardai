// MOCKED: never contacts Cloudflare. The routes, orchestrator and engines are the real code.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { POST as signIn } from '../app/api/session/route';
import { POST as agent } from '../app/api/agent/route';
import { POST as inspect } from '../app/api/agent/inspect/route';
import { CLIENT_LIMIT_MS, DeadlineError, IMAGE_LIMIT_MS, PROMPT_LIMIT_MS, RESPOND_RESERVE_MS, SERVER_LIMIT_MS, TIMEOUT_MESSAGE, withDeadline } from '../lib/deadline';

process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
delete process.env.IMAGE_MODEL;
console.info = () => {}; console.error = () => {};

const colour = (background: string) => sharp({ create: { width: 1024, height: 768, channels: 3, background } }).png().toBuffer();
const red = await colour('#d50000'), blue = await colour('#0000d5');
const PROMPT = 'one red square';
const plan = { enhancedPrompt: 'ENHANCED one red square', requirements: [{ id: 'r1', description: 'one red square', importance: 'critical' }], objects: [], colors: [], positions: [], actions: [], composition: [], clarificationNeeded: ['How big?'], preserve: [], assumptions: ['plain background'] };

type Stage = (init: any) => Promise<Response> | Response;
const chat = (content: object) => Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
const hang: Stage = init => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
let calls: { stage: 'gemma' | 'flux' | 'llama'; body: any }[] = [];
function provider(over: Partial<Record<'gemma' | 'flux' | 'llama', Stage>> = {}) {
  calls = [];
  const usual = {
    gemma: () => chat(plan),
    flux: (init: any) => Response.json({ result: { image: (init.body.has('input_image_0') ? blue : red).toString('base64') } }),
    llama: () => chat({ overallAssessment: 'ok', requirements: [{ requirementId: 'r1', status: 'satisfied', confidence: 0.9, observation: 'seen' }] }),
  };
  const stages = { ...usual, ...over };
  globalThis.fetch = (async (url: string, init: any) => {
    const stage = url.includes('/run/') ? 'flux' : init.body.includes('image_url') ? 'llama' : 'gemma';
    calls.push({ stage, body: init.body });
    return stages[stage](init);
  }) as typeof fetch;
}
const stages = () => calls.map(c => c.stage);
const unhappy: Stage = () => chat({ requirements: [{ requirementId: 'r1', status: 'not_satisfied', confidence: 0.8 }] });

const session = async () => (await signIn(new Request('http://t', { method: 'POST' }))).headers.get('set-cookie')!.split(';')[0];
const form = (fields: Record<string, string | Blob>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const send = (route: (r: Request) => Promise<Response>, body: FormData, cookie: string) => route(new Request('http://t', { method: 'POST', body, headers: { cookie } }));
let jobs = 0;
const generate = (cookie: string, fields: Record<string, string> = {}) => send(agent, form({ prompt: PROMPT, ratio: '4:3', correction: 'automatic', jobId: `job${++jobs}`, ...fields }), cookie);
async function open(res: Response) {
  const out = await res.formData();
  const versions = await Promise.all([...out.entries()].filter(([k]) => k.startsWith('version')).map(async ([, v]) => Buffer.from(await (v as Blob).arrayBuffer())));
  return { data: JSON.parse(String(out.get('result'))), versions, image: out.get('version0') as Blob };
}
const inspectFields = (first: Awaited<ReturnType<typeof open>>) => ({ token: first.data.token, prompt: PROMPT, requirements: JSON.stringify(first.data.requirements), image: first.image });

test('the first image is returned without waiting for Llama', async () => {
  provider();
  const res = await generate(await session());
  assert.equal(res.status, 200);
  const { data, versions } = await open(res);
  assert.deepEqual(stages(), ['gemma', 'flux']);
  assert.deepEqual(versions, [red]);
  assert.equal(data.state, 'GENERATED');
  assert.equal(data.report, undefined);
  assert.match(data.message, /inspection is pending/);
  assert.equal(calls[1].body.get('prompt'), plan.enhancedPrompt);
  assert.deepEqual([data.requirements.length, data.assumptions, data.clarifyingQuestions], [1, ['plain background'], ['How big?']]);
});

test('inspection is a separate signed-in request on the delivered bytes and the checklist', async () => {
  provider();
  const cookie = await session();
  const first = await open(await generate(cookie));
  const fields = inspectFields(first);
  calls = [];
  assert.equal((await send(inspect, form(fields), '')).status, 401);
  assert.equal((await send(inspect, form(fields), await session())).status, 403);
  assert.equal((await send(inspect, form({ ...fields, image: new Blob([new Uint8Array(blue)], { type: 'image/png' }) }), cookie)).status, 409);
  assert.equal((await send(inspect, form({ ...fields, prompt: 'another' }), cookie)).status, 400);
  assert.equal(calls.length, 0);
  const res = await send(inspect, form(fields), cookie);
  assert.equal(res.status, 200);
  const { data, versions } = await open(res);
  assert.deepEqual(stages(), ['llama']);
  const [text, image] = JSON.parse(calls[0].body).messages[0].content;
  assert.match(text.text, /one red square/);
  const { data: pixels } = await sharp(Buffer.from(image.image_url.url.split(',')[1], 'base64')).raw().toBuffer({ resolveWithObject: true });
  assert.ok(pixels[0] > 180 && pixels[2] < 40, 'the red image arrived');
  assert.deepEqual([data.state, data.reports.length, versions.length], ['COMPLETED', 1, 1]);
  assert.equal((await send(inspect, form({ ...fields, token: data.token }), cookie)).status, 409);
  assert.equal(calls.length, 1);
});

test('automatic correction runs after delivery and keeps every version', async () => {
  provider({ llama: unhappy });
  const cookie = await session();
  const first = await open(await generate(cookie));
  const fields = inspectFields(first);
  calls = [];
  const { data, versions, image } = await open(await send(inspect, form(fields), cookie));
  assert.deepEqual(versions, [red, blue, blue]);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), red);
  assert.equal(data.reports.length, 3);
  assert.equal(stages().filter(s => s === 'flux').length, 2);
  // The new token cannot start another round of automatic edits.
  calls = [];
  assert.equal((await send(inspect, form({ ...fields, token: data.token, image: new Blob([new Uint8Array(blue)], { type: 'image/png' }) }), cookie)).status, 409);
  assert.equal(calls.length, 0);
});

test('manual mode recommends a correction and edits nothing', async () => {
  provider({ llama: unhappy });
  const cookie = await session();
  const first = await open(await generate(cookie, { correction: 'manual' }));
  calls = [];
  const { data } = await open(await send(inspect, form(inspectFields(first)), cookie));
  assert.deepEqual(stages(), ['llama']);
  assert.deepEqual([data.state, data.report.recommendedAction], ['WAITING_FOR_USER', 'repair']);
});

test('a failed inspection reports nothing as checked and can be retried', async () => {
  provider({ llama: () => new Response('secret provider text', { status: 503 }) });
  const cookie = await session();
  const first = await open(await generate(cookie));
  const res = await send(inspect, form(inspectFields(first)), cookie);
  assert.equal(res.status, 503);
  const failed = await open(res);
  assert.deepEqual([failed.data.state, failed.data.reports.length, failed.data.report], ['FAILED', 0, undefined]);
  assert.match(failed.data.message, /has not been checked/);
  assert.doesNotMatch(JSON.stringify(failed.data), /secret provider text|Cloudflare says/);
  provider();
  const again = await send(inspect, form({ ...inspectFields(first), token: failed.data.token }), cookie);
  assert.equal(again.status, 200);
});

test('an unavailable Gemma: the original words go to FLUX and the person is told', async () => {
  provider({ gemma: () => new Response('busy', { status: 503 }) });
  const { data } = await open(await generate(await session()));
  assert.equal(calls.at(-1)!.body.get('prompt'), PROMPT);
  assert.match(data.promptNote, /original wording was sent/);
  assert.equal(data.enhancedPrompt, undefined);
});

test('an unusable or refusing Gemma reply stops the run before FLUX', async () => {
  for (const content of ['I cannot help with that.', '{"enhancedPrompt":"x"}']) {
    provider({ gemma: () => Response.json({ choices: [{ message: { content } }] }) });
    const res = await generate(await session());
    assert.equal(res.status, 503);
    assert.match((await res.json()).message, /valid JSON|incomplete plan/);
    assert.deepEqual(stages(), ['gemma']);
  }
});

test('a reference image reaches FLUX as input_image_0', async () => {
  provider();
  const res = await generate(await session(), { reference: new Blob([new Uint8Array(red)], { type: 'image/png' }) as any });
  assert.equal(res.status, 200);
  const sent = calls[1].body.get('input_image_0') as Blob;
  const { width, height } = await sharp(Buffer.from(await sent.arrayBuffer())).metadata();
  assert.ok(width! < 512 && height! < 512);
});

test('an odd budget from a browser is still handled', async () => {
  provider();
  assert.equal((await generate(await session(), { budgetMs: '20000.7' })).status, 200);
  for (const budgetMs of ['-5', '0.4']) {
    provider({ flux: hang, gemma: hang });
    assert.equal((await generate(await session(), { budgetMs })).status, 504);
    assert.ok(!stages().includes('flux'), 'no paid image call without time for it');
  }
});

test(`Gemma slower than ${PROMPT_LIMIT_MS / 1000} s is cut off and does not cost the image`, async () => {
  provider({ gemma: hang });
  const cookie = await session();
  const started = Date.now();
  const first = await open(await generate(cookie));
  const took = Date.now() - started;
  assert.ok(took >= PROMPT_LIMIT_MS - 100 && took < PROMPT_LIMIT_MS + 1500, `took ${took} ms`);
  assert.match(first.data.promptNote, /did not finish within 4 seconds/);
  assert.deepEqual(stages(), ['gemma', 'flux']);
  assert.equal(calls[1].body.get('prompt'), PROMPT);
  // The checklist is then built during inspection, which has no 30-second limit.
  provider();
  const { data } = await open(await send(inspect, form(inspectFields(first)), cookie));
  assert.deepEqual(stages(), ['gemma', 'llama']);
  assert.equal(data.requirements.length, 1);
});

test('a stalled image model gives an honest 504 inside the time allowed, once', async () => {
  provider({ flux: hang });
  const started = Date.now();
  const res = await generate(await session(), { budgetMs: '4000' });
  assert.ok(Date.now() - started < 4000);
  assert.equal(res.status, 504);
  const data = await res.json();
  assert.deepEqual([data.state, data.errorCode, data.message, data.token], ['FAILED', 'GENERATION_TIMEOUT', TIMEOUT_MESSAGE, undefined]);
  assert.deepEqual(stages(), ['gemma', 'flux']);
});

test('the server still answers on time when the provider ignores the abort', async () => {
  provider({ flux: () => new Promise<Response>(() => {}) });
  const started = Date.now();
  const res = await generate(await session(), { budgetMs: '4000' });
  const took = Date.now() - started;
  assert.equal(res.status, 504);
  assert.ok(took < 4500, `took ${took} ms`);
});

test('the stage limits fit inside 30 s, and a browser cannot raise them', async () => {
  assert.equal(CLIENT_LIMIT_MS, 30_000);
  assert.ok(SERVER_LIMIT_MS < CLIENT_LIMIT_MS);
  assert.ok(PROMPT_LIMIT_MS + IMAGE_LIMIT_MS + RESPOND_RESERVE_MS <= SERVER_LIMIT_MS);
  const real = AbortSignal.timeout.bind(AbortSignal), limits: number[] = [];
  AbortSignal.timeout = (ms: number) => { limits.push(ms); return real(ms); };
  try {
    provider();
    assert.equal((await generate(await session(), { budgetMs: '999999' })).status, 200);
  } finally { AbortSignal.timeout = real; }
  assert.equal(Math.max(...limits.filter(ms => ms !== 90_000)), IMAGE_LIMIT_MS);
});

test('the browser deadline rejects with the exact message, and passes fast results through', async () => {
  let aborted = false;
  await assert.rejects(withDeadline(30, signal => new Promise(() => signal.addEventListener('abort', () => { aborted = true; }))), (e: any) => e instanceof DeadlineError && e.message === 'Image generation exceeded the 30-second limit. Please try again later.');
  assert.ok(aborted);
  assert.equal(await withDeadline(1000, async () => 'image'), 'image');
});

test('the same request cannot run twice at once, nor a finished job again', async () => {
  provider({ flux: () => new Promise(done => setTimeout(() => done(Response.json({ result: { image: red.toString('base64') } })), 200)) });
  const cookie = await session();
  const [a, b] = await Promise.all([generate(cookie, { jobId: 'twin1' }), generate(cookie, { jobId: 'twin2' })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal(stages().filter(s => s === 'flux').length, 1);
  assert.equal((await generate(cookie, { jobId: a.status === 200 ? 'twin1' : 'twin2' })).status, 409);
});

test('FLUX HTTP errors are one call each and never quote the provider', async () => {
  for (const [status, message] of [[400, /HTTP 400/], [401, /authentication/], [403, /authentication/], [429, /limit reached/], [500, /HTTP 500/]] as const) {
    provider({ flux: () => new Response('secret provider text', { status }) });
    const res = await generate(await session());
    assert.equal(res.status, 503);
    const data = await res.json();
    assert.match(data.message, message);
    assert.doesNotMatch(JSON.stringify(data), /secret provider text|test-token|test-account/);
    assert.equal(stages().filter(s => s === 'flux').length, 1);
  }
  provider({ flux: () => { throw new TypeError('fetch failed'); } });
  assert.match((await (await generate(await session())).json()).message, /network error/);
});
