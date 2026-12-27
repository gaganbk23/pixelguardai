import test from 'node:test';
import assert from 'node:assert';
import { POST } from '../app/api/agent/retry/route';
import { POST as consent } from '../app/api/agent/consent/route';
import { POST as signIn } from '../app/api/session/route';
import { issue, newSession, verify } from '../lib/server/security';
import { runFeedbackRepair } from '../lib/agent/orchestrator';

delete process.env.CLOUDFLARE_API_TOKEN;
const png = (t: string) => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47]), t], { type: 'image/png' });
const call = (route: (r: Request) => Promise<Response>, body: FormData | string, cookie = '', headers: Record<string, string> = {}) =>
  route(new Request('http://test/x', { method: 'POST', body, headers: { cookie, ...headers } }));
// A signed-in person with a current image, filling the retry form.
let jobs = 0;
async function job(used = 0, over: Record<string, string | Blob> = {}) {
  const session = newSession(), uid = verify(session).uid;
  const body = new FormData();
  const all = { token: await issue(uid, `job${++jobs}`, 'a cat', png('old'), used), prompt: 'a cat', feedback: 'brighter', score: '79', image: png('old'), ...over };
  for (const [k, v] of Object.entries(all)) body.set(k, v);
  return { body, cookie: `pg_session=${session}` };
}
async function approve(j: { body: FormData; cookie: string }) {
  const res = await call(consent, j.body, j.cookie);
  const data = await res.json();
  if (data.consent) j.body.set('consent', data.consent);
  return res.status;
}
const request = { prompt: 'a cat', image: png('old'), requirements: [], feedback: 'brighter', areas: ['Lighting'] };
// Test doubles only: these are not real AI results.
const fake = {
  planPrompt: async () => ({ enhancedPrompt: 'edit', requirements: [], preserve: [], assumptions: [], clarifyingQuestions: [], objects: [], colors: [], positions: [], actions: [], composition: [], clarificationNeeded: [] }),
  repairImage: async (i: any) => new Blob([i.previous, '+edit'], { type: 'image/png' }),
  inspectImage: async () => ({ overallAssessment: 'ok', requirements: [], recommendedAction: 'accept' as const, repairInstruction: '' }),
};

test('requires a session and refuses other origins', async () => {
  const j = await job();
  assert.equal((await call(POST, j.body)).status, 401);
  assert.equal((await call(POST, j.body, j.cookie, { origin: 'http://evil.test', host: 'test' })).status, 401);
  assert.equal((await call(POST, j.body, j.cookie + 'x')).status, 401);
});
test('requires recorded consent; approved=true is not enough', async () => {
  const j = await job(0, { approved: 'true' });
  assert.equal((await call(POST, j.body, j.cookie)).status, 403);
});
test('consent covers only the approved values and works once', async () => {
  const j = await job();
  assert.equal(await approve(j), 200);
  j.body.set('feedback', 'something else');
  assert.equal((await call(POST, j.body, j.cookie)).status, 403);
  j.body.set('feedback', 'brighter');
  const res = await call(POST, j.body, j.cookie);
  assert.equal(res.status, 503);
  assert.match((await res.json()).message, /not configured/);
  assert.equal((await call(POST, j.body, j.cookie)).status, 403);
});
test('rejects other images, prompts, owners and bad input', async () => {
  assert.equal((await call(POST, (await job(0, { image: png('other') })).body, (await job()).cookie)).status, 403);
  for (const [over, status] of [[{ image: png('other') }, 409], [{ prompt: 'a dog' }, 400], [{ score: '80' }, 400], [{ areas: 'not json' }, 400], [{ feedback: '' }, 400]] as const) {
    const j = await job(0, over);
    assert.equal((await call(POST, j.body, j.cookie)).status, status);
  }
});
test('stops at the correction limit', async () => {
  assert.equal(await approve(await job(2)), 409);
});
test('access code and production gate', async () => {
  process.env.APP_ACCESS_CODE = 'letmein';
  assert.equal((await call(signIn, '{"code":"wrong"}')).status, 401);
  assert.match((await call(signIn, '{"code":"letmein"}')).headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/);
  for (let i = 0; i < 10; i++) await call(signIn, '{"code":"wrong"}');
  assert.equal((await call(signIn, '{"code":"letmein"}')).status, 429);
  delete process.env.APP_ACCESS_CODE;
  Object.assign(process.env, { NODE_ENV: 'production' });
  assert.equal((await call(signIn, '{}')).status, 503);
});
test('edits the previous image exactly once', async () => {
  const out = await runFeedbackRepair(request, fake);
  assert.equal(out.state, 'COMPLETED');
  assert.equal(out.versions.length, 1);
  assert.match(await out.versions[0].text(), /old\+edit$/);
});
test('keeps the edited image when inspection fails', async () => {
  const out = await runFeedbackRepair(request, { ...fake, inspectImage: async () => { throw new Error('down'); } });
  assert.equal(out.state, 'FAILED');
  assert.equal(out.versions.length, 1);
});
