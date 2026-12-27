// MOCKED: never contacts Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { generateImage } from '../lib/ai/image-engine';
process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: 'red' } }).png().toBuffer();
let sent: any[] = [];
const mock = (status: number, image?: string) => { sent = []; globalThis.fetch = async (url: any, init: any) => { sent.push({ url, ...init }); return Response.json({ result: { image } }, { status }); }; };
const run = (extra = {}) => generateImage({ prompt: 'car', ratio: '4:3', ...extra });
test('prompt-only multipart request and decoding', async () => {
  mock(200, png.toString('base64'));
  const out = await run();
  assert.equal(out.type, 'image/png'); assert.equal(out.size, png.length);
  assert.match(sent[0].url, /ai\/run\/@cf\/black-forest-labs\/flux-2-klein-4b$/);
  assert.deepEqual([...sent[0].body.keys()], ['prompt', 'width', 'height']);
  assert.equal(sent[0].headers['Content-Type'], undefined);
});
test('up to 4 references, each resized below 512', async () => {
  mock(200, png.toString('base64'));
  await run({ references: Array(4).fill(new Blob([new Uint8Array(png)])) });
  for (let i = 0; i < 4; i++) {
    const m = await sharp(Buffer.from(await sent[0].body.get(`input_image_${i}`).arrayBuffer())).metadata();
    assert.ok(m.width! < 512 && m.height! < 512);
  }
  await assert.rejects(run({ references: Array(5).fill(new Blob()) }), /at most 4/);
});
test('invalid and truncated images are rejected', async () => {
  for (const bad of [undefined, 'aGVsbG8=', png.subarray(0, 60).toString('base64')]) { mock(200, bad); await assert.rejects(run(), /no valid image/); }
});
test('errors are clear and paid calls are not repeated', async () => {
  for (const [status, message] of [[401, /authentication/], [429, /limit/], [503, /HTTP 503/]] as const) {
    mock(status); await assert.rejects(run(), message); assert.equal(sent.length, 1);
  }
  globalThis.fetch = async () => { throw new DOMException('slow', 'TimeoutError'); };
  await assert.rejects(run(), /timed out/);
});
test('wire format is multipart with an automatic boundary', async () => {
  mock(200, png.toString('base64')); await run();
  const req = new Request(sent[0].url, sent[0]), body = await req.text();
  assert.match(req.headers.get('content-type')!, /^multipart\/form-data; boundary=/);
  for (const [k, v] of [['prompt', 'car'], ['width', '1024'], ['height', '768']]) assert.ok(body.includes(`name="${k}"\r\n\r\n${v}\r\n`));
  assert.ok(!body.includes('steps'));
});
test('Cloudflare error text is kept for logs, redacted, and left out of the message', async () => {
  const reply = (body: string) => { globalThis.fetch = async () => new Response(body, { status: 400 }); };
  reply(JSON.stringify({ errors: [{ code: 5004, message: `bad test-token ${'A'.repeat(500)}` }] }));
  await assert.rejects(run(), (e: any) => e.message === 'Image Generation: provider returned HTTP 400.' && e.detail === '5004: bad [redacted] [data removed]');
  reply('no '.repeat(2000));
  await assert.rejects(run(), (e: any) => e.detail.length === 1200);
});
