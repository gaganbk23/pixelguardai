import test from 'node:test';
import assert from 'node:assert';
import sharp from 'sharp';
import { inspectImage } from '../lib/ai/visual-inspector';
import { repairImage } from '../lib/ai/image-engine';
import { run } from '../lib/agent/orchestrator';
// fetch is mocked here: nothing reaches Cloudflare.
const reqs = [{ id: 'r1', description: 'red', importance: 'critical' as const }];
const chat = (content: string) => { globalThis.fetch = (async () => Response.json({ choices: [{ message: { content } }] })) as any; };
const png = async () => new Blob([new Uint8Array(await sharp({ create: { width: 1200, height: 800, channels: 3, background: 'red' } }).png().toBuffer())], { type: 'image/png' });
test('missing credentials are reported', async () => {
  delete process.env.CLOUDFLARE_API_TOKEN;
  assert.match((await run({ prompt: 'x', ratio: '1:1', auto: true })).message, /not configured/);
});
test('inspection rejects bad JSON and derives the action', async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_API_TOKEN = 'test';
  chat('no json'); await assert.rejects(inspectImage(await png(), reqs), /valid JSON/);
  chat('{"requirements":[]}'); assert.equal((await inspectImage(await png(), reqs)).recommendedAction, 'review');
  chat('{"requirements":[{"requirementId":"r1","status":"not_satisfied"}]}'); assert.equal((await inspectImage(await png(), reqs)).recommendedAction, 'repair');
});
test('repair sends a reference under 512px', async () => {
  const image = Buffer.from(await (await png()).arrayBuffer()).toString('base64');
  let sent: any;
  globalThis.fetch = (async (_: any, init: any) => { sent = init.body; return Response.json({ result: { image } }); }) as any;
  await repairImage({ previous: await png(), requirements: reqs, instruction: 'fix', preserve: [] });
  const m = await sharp(Buffer.from(await sent.get('input_image_0').arrayBuffer())).metadata();
  assert.ok(m.width! < 512 && m.height! < 512);
  assert.equal(sent.get('width'), '1024');
});
