// MOCKED: these never contact Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planPrompt } from '../lib/ai/prompt-agent';
process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
const good = { enhancedPrompt: 'x', requirements: [{ id: 'r1', description: 'red car', importance: 'critical' }], objects: ['car'], colors: ['red'], positions: [], actions: [], composition: [], clarificationNeeded: [], preserve: [], assumptions: [] };
const mock = (...replies: [number, unknown?][]) => { let n = 0; globalThis.fetch = async () => { const [status, content] = replies[Math.min(n++, replies.length - 1)]; return Response.json({ choices: [{ message: { content } }] }, { status }); }; return () => n; };
test('valid plan', async () => { mock([200, JSON.stringify(good)]); assert.deepEqual((await planPrompt('red car')).colors, ['red']); });
test('malformed and incomplete replies are rejected', async () => {
  mock([200, 'not json']); await assert.rejects(planPrompt('a'), /valid JSON/);
  mock([200, '{"enhancedPrompt":"x"}']); await assert.rejects(planPrompt('a'), /incomplete/);
});
test('auth errors are not retried', async () => { const n = mock([401]); await assert.rejects(planPrompt('a'), /authentication/); assert.equal(n(), 1); });
test('transient errors are retried', async () => { const n = mock([503], [200, JSON.stringify(good)]); await planPrompt('a'); assert.equal(n(), 2); });
test('missing credentials', async () => { delete process.env.CLOUDFLARE_API_TOKEN; await assert.rejects(planPrompt('a'), /not configured/); });
