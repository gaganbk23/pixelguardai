// One real, text-only Gemma call. No image model is called.
import { planPrompt } from '../lib/ai/prompt-agent';
import { PROMPT_LIMIT_MS } from '../lib/deadline';
try {
  const started = performance.now();
  const plan = await planPrompt('Generate an image of a red sports car parked beside a blue lake at sunset. The car must be facing left.');
  const ms = Math.round(performance.now() - started);
  console.log(JSON.stringify(plan, null, 2));
  console.log(`Gemma took ${ms} ms; the app allows ${PROMPT_LIMIT_MS} ms. ${ms <= PROMPT_LIMIT_MS ? 'WITHIN the limit.' : 'OVER the limit: the app would send your original prompt to FLUX unchanged.'}`);
  console.log('LIVE TEST PASSED: real Cloudflare response received.');
} catch (e: any) { console.error('LIVE TEST FAILED:', e.detail ?? e.message); process.exitCode = 1; }
