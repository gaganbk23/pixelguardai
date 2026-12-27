// MOCKED: these never contact Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { inspectImage } from '../lib/ai/visual-inspector';
import { ProviderError } from '../lib/ai/providers/cloudflare';

process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
const reqs = [{ id: '1', description: 'A red car must be visible.', importance: 'critical' as const }];
const png = async () => new Blob([new Uint8Array(await sharp({ create: { width: 320, height: 240, channels: 3, background: '#d50000' } }).png().toBuffer())], { type: 'image/png' });
const sent: { url: string; body: any }[] = [];
const mock = (reply: () => Response) => { sent.length = 0; globalThis.fetch = (async (url: any, init: any) => { sent.push({ url, body: JSON.parse(init.body) }); return reply(); }) as typeof fetch; };
const answer = (content: unknown) => () => Response.json({ choices: [{ message: { content } }] });
const failsWith = async (message: RegExp, image?: Blob) => assert.rejects(inspectImage(image ?? await png(), reqs), (e: any) => e instanceof ProviderError && message.test(e.message));

test('sends the image pixels to Llama 4 Scout and returns a full report', async () => {
  mock(answer(JSON.stringify({ overallAssessment: 'A red image.', requirements: [{ requirementId: '1', status: 'partially_satisfied', confidence: 0.6, observation: 'red area', suggestion: 'add a car' }], repairInstruction: 'Add a car.' })));
  const report = await inspectImage(await png(), reqs);
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /\/accounts\/test-account\/ai\/v1\/chat\/completions$/);
  assert.equal(sent[0].body.model, '@cf/meta/llama-4-scout-17b-16e-instruct');
  const [text, image] = sent[0].body.messages[0].content;
  assert.equal(text.type, 'text');
  assert.equal(image.type, 'image_url');
  assert.match(image.image_url.url, /^data:image\/jpeg;base64,/);
  const { data, info } = await sharp(Buffer.from(image.image_url.url.split(',')[1], 'base64')).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [320, 240]);
  assert.ok(data[0] > 180 && data[1] < 40 && data[2] < 40, 'the red pixels arrived');
  assert.deepEqual(report, { overallAssessment: 'A red image.', requirements: [{ requirementId: '1', status: 'partially_satisfied', confidence: 0.6, observation: 'red area', suggestion: 'add a car' }], recommendedAction: 'repair', repairInstruction: 'Add a car.' });
});

test('a numeric requirement ID still matches', async () => {
  mock(answer('```json\n{"requirements":[{"requirementId":1,"status":"satisfied","confidence":0.9,"observation":"a red car"}]}\n```'));
  const report = await inspectImage(await png(), reqs);
  assert.equal(report.requirements[0].status, 'satisfied');
  assert.equal(report.recommendedAction, 'accept');
});

test('missing or unreadable image data is rejected before any request', async () => {
  mock(answer('{}'));
  await failsWith(/no image data/, new Blob([]));
  await assert.rejects(inspectImage(undefined as any, reqs), /no image data/);
  await failsWith(/could not be read/, new Blob([new Uint8Array([1, 2, 3, 4])]));
  assert.equal(sent.length, 0);
});

test('invalid model responses and invalid JSON are reported', async () => {
  for (const content of ['not json', '{"requirements":', null]) { mock(answer(content)); await failsWith(/valid JSON/); }
  mock(answer('{"overallAssessment":"x"}')); await failsWith(/incomplete report/);
  mock(() => new Response('<html>')); await failsWith(/invalid provider response/);
});

test('HTTP errors are reported once, without a silent retry', async () => {
  for (const [status, message] of [[400, /HTTP 400/], [401, /authentication failed \(HTTP 401\)/], [403, /authentication failed \(HTTP 403\)/], [429, /limit reached \(HTTP 429\)/], [500, /HTTP 500/], [503, /HTTP 503/]] as const) {
    mock(() => new Response('no', { status }));
    await failsWith(message);
    assert.equal(sent.length, 1);
  }
});

test('timeouts are reported, before or during the reply', async () => {
  const timeout = () => new DOMException('timed out', 'TimeoutError');
  mock(() => { throw timeout(); }); await failsWith(/timed out/);
  mock(() => new Response(new ReadableStream({ start(c) { c.error(timeout()); } }))); await failsWith(/timed out/);
});

test('credentials and image data are kept out of error messages', async () => {
  mock(() => Response.json({ errors: [{ code: 8001, message: 'token test-token account test-account bad url data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ' }] }, { status: 400 }));
  await assert.rejects(inspectImage(await png(), reqs), (e: any) => {
    assert.doesNotMatch(e.message + e.detail, /test-token|test-account|\/9j\//);
    assert.match(e.detail, /base64,\[data removed\]/);
    return true;
  });
});
