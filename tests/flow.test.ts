import test from 'node:test';
import assert from 'node:assert';
import sharp from 'sharp';
import { POST as signIn } from '../app/api/session/route';
import { POST as agent } from '../app/api/agent/route';
import { POST as consent } from '../app/api/agent/consent/route';
import { POST as retry } from '../app/api/agent/retry/route';
// Cloudflare is a test double here. Everything between the browser request and it is the real code.
test('inspect, approve, repair twice, then stop', async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_API_TOKEN = 'test';
  const image = await sharp({ create: { width: 64, height: 64, channels: 3, background: 'red' } }).png().toBuffer();
  globalThis.fetch = (async (url: string, init: any) => {
    if (url.includes('/run/')) return Response.json({ result: { image: image.toString('base64') } });
    const content = init.body.includes('image_url') ? { requirements: [{ requirementId: 'r1', status: 'not_satisfied' }] } : { enhancedPrompt: 'p', objects: [], colors: [], positions: [], actions: [], composition: [], clarificationNeeded: [], preserve: [], assumptions: [], requirements: [{ id: 'r1', description: 'blue', importance: 'critical' }] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
  }) as any;
  const cookie = (await signIn(new Request('http://t', { method: 'POST' }))).headers.get('set-cookie')!.split(';')[0];
  const send = (route: (r: Request) => Promise<Response>, body: FormData) => route(new Request('http://t', { method: 'POST', body, headers: { cookie } }));
  let body = new FormData();
  body.set('prompt', 'blue square'); body.set('jobId', 'flow1'); body.set('correction', 'manual');
  body.set('image', new Blob([new Uint8Array(image)], { type: 'image/png' }));
  let out = await (await send(agent, body)).formData();
  for (const expected of [200, 200, 409]) {
    const { token } = JSON.parse(String(out.get('result')));
    body = new FormData();
    body.set('token', token); body.set('prompt', 'blue square'); body.set('feedback', 'make it blue');
    const approval = await send(consent, body);
    assert.equal(approval.status, expected);
    if (expected !== 200) break;
    body.set('consent', (await approval.json()).consent); body.set('image', out.get('version0') as Blob);
    const res = await send(retry, body);
    assert.equal(res.status, 200);
    out = await res.formData();
  }
});
