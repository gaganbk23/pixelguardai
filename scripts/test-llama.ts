// LIVE and billable: exactly one Llama 4 Scout request, built and parsed by the app's own inspectImage().
// No FLUX, no Gemma, no orchestrator. The image is drawn locally with Sharp.
// One change is made to the app's request: PROMPT below is put in front of the inspector's instructions.
import { createHash, randomInt } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { inspectImage } from '../lib/ai/visual-inspector';
import { configured } from '../lib/ai/providers/cloudflare';
import type { Report, Requirement } from '../lib/types';

const MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const PROMPT = 'Inspect this image. Identify the visible objects and their colours. Determine whether a red car, blue sky and blue water are present. Do not invent objects that are not visible.';

// The flag colour is random and appears in no text that is sent, so naming it requires seeing the image.
const FLAGS = { green: '#1b8a3a', yellow: '#ffd400', purple: '#7b2fbf', black: '#111111' };
const flag = Object.keys(FLAGS)[randomInt(4)] as keyof typeof FLAGS;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768">
  <rect width="1024" height="330" fill="#8ecdf2"/>
  <rect y="330" width="1024" height="260" fill="#1565c0"/>
  <path d="M60 390q40-22 80 0t80 0M430 440q40-22 80 0t80 0M720 385q40-22 80 0t80 0M150 500q40-22 80 0t80 0" fill="none" stroke="#7fc4ff" stroke-width="8"/>
  <rect y="590" width="1024" height="178" fill="#8a8a8a"/>
  <path d="M340 600L410 510H590L670 600Z" fill="#d50000"/>
  <path d="M375 592L422 530H490V592ZM510 592V530H578L635 592Z" fill="#e8f4ff"/>
  <rect x="240" y="585" width="530" height="95" rx="34" fill="#d50000"/>
  <g fill="#161616"><circle cx="355" cy="682" r="52"/><circle cx="655" cy="682" r="52"/></g>
  <g fill="#c4c4c4"><circle cx="355" cy="682" r="22"/><circle cx="655" cy="682" r="22"/></g>
  <rect x="866" y="100" width="10" height="500" fill="#5d4037"/>
  <rect x="876" y="108" width="124" height="82" fill="${FLAGS[flag]}"/>
</svg>`;

const requirements: Requirement[] = [
  { id: 'r1', description: 'A red car must be visible.', importance: 'critical' },
  { id: 'r2', description: 'Blue sky must be visible.', importance: 'critical' },
  { id: 'r3', description: 'Blue water must be visible.', importance: 'critical' },
  { id: 'r4', description: 'A flag must be visible. Name its colour in the observation.', importance: 'normal' },
  // Control: there is no boat, so "satisfied" here would be an invented object.
  { id: 'r5', description: 'A boat must be visible on the water.', importance: 'normal' },
];

function stop(why: string): never {
  console.error(`NOT RUN: ${why} Nothing was sent.`);
  process.exit(1);
}
console.log('Model:', MODEL);
if (!configured()) stop('set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in .env.local.');
if (process.env.INSPECTOR_MODEL && process.env.INSPECTOR_MODEL !== MODEL) stop(`INSPECTOR_MODEL is ${process.env.INSPECTOR_MODEL}.`);

const png = await sharp(Buffer.from(svg)).png().toBuffer();
await mkdir('test-output', { recursive: true });
const stamp = Date.now();
await writeFile(`test-output/llama-input-${stamp}.png`, png, { flag: 'wx' });

// Watch the single request: what really leaves this machine, and what really comes back.
const seen: { requests: number; model?: string; image?: object; status?: number; reply?: unknown; usage?: unknown } = { requests: 0 };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init: any) => {
  const body = JSON.parse(init.body);
  const parts = body.messages[0].content;
  const text = parts.find((p: any) => p.type === 'text');
  text.text = `${PROMPT}\n\n${text.text}`;
  const uri: string = parts.find((p: any) => p.type === 'image_url').image_url.url;
  const sent = Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64');
  const { format, width, height } = await sharp(sent).metadata();
  seen.model = body.model;
  seen.image = { format, width, height, bytes: sent.length, sha256: createHash('sha256').update(sent).digest('hex') };
  seen.requests++;
  const res = await realFetch(url, { ...init, body: JSON.stringify(body) });
  seen.status = res.status;
  if (res.ok) {
    const data: any = await res.clone().json().catch(() => null);
    seen.reply = data?.choices?.[0]?.message?.content;
    seen.usage = data?.usage;
  }
  return res;
}) as typeof fetch;

let report: Report | undefined;
let failure: object | undefined;
try {
  report = await inspectImage(new Blob([new Uint8Array(png)], { type: 'image/png' }), requirements);
} catch (e: any) {
  failure = { error: e.detail ?? e.message, requestId: e.requestId, cfRay: e.ray };
}

const found = (id: string) => report?.requirements.find(f => f.requirementId === id);
// "Not assessed." is what inspectImage() writes when the model skipped a requirement.
const inspected = Boolean(report?.requirements.every(f => f.observation !== 'Not assessed.'));
const checks = {
  'red car, blue sky and blue water satisfied': ['r1', 'r2', 'r3'].every(id => found(id)?.status === 'satisfied'),
  [`flag colour (${flag}) named`]: new RegExp(flag === 'purple' ? 'purple|violet' : flag, 'i').test(found('r4')?.observation ?? ''),
  'absent boat rejected': found('r5')?.status === 'not_satisfied',
};
const passed = inspected && Object.values(checks).every(Boolean);

const record = JSON.stringify({
  at: new Date().toISOString(), model: seen.model, requestsSent: seen.requests, imageSent: seen.image,
  httpStatus: seen.status ?? 'no response', usage: seen.usage ?? 'not reported', modelReply: seen.reply ?? null,
  report: report ?? null, ...failure, imageInspected: inspected, checks,
}, null, 2).replace(/[A-Za-z0-9+/=]{200,}/g, '[data removed]');
await writeFile(`test-output/llama-result-${stamp}.json`, record, { flag: 'wx' });
console.log(record);
console.log(`Saved test-output/llama-input-${stamp}.png and llama-result-${stamp}.json`);
console.log(passed ? 'LIVE TEST PASSED' : 'LIVE TEST FAILED');
process.exitCode = passed ? 0 : 1;
