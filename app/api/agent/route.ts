import { run, runGeneration } from '../../../lib/agent/orchestrator';
import { SERVER_LIMIT_MS, TIMEOUT_MESSAGE } from '../../../lib/deadline';
import { fail, issue, sha, store, tooMany, user, validImage } from '../../../lib/server/security';
// Generate: returns the image as soon as FLUX does (inspection is /api/agent/inspect).
// Repair (an uploaded `image`): inspects and corrects in this one request.
export async function POST(req: Request) {
  const received = Date.now();
  const uid = user(req);
  if (!uid) return fail('Not signed in. If an access code is set, enter it in Profile.', 401);
  const form = await req.formData().catch(() => null);
  const prompt = String(form?.get('prompt') ?? '').trim(), jobId = String(form?.get('jobId') ?? '');
  if (!form || !prompt || prompt.length > 2000) return fail('Enter a prompt of up to 2000 characters.');
  if (!/^[\w-]{1,64}$/.test(jobId)) return fail('Invalid job ID.');
  const files: Record<string, Blob> = {};
  for (const key of ['image', 'reference']) {
    const f = form.get(key);
    if (f === null) continue;
    if (!await validImage(f)) return fail('Use a PNG, JPG or WebP up to 10 MB.');
    files[key] = f as Blob;
  }
  const ratio = String(form.get('ratio') ?? '1:1'), auto = form.get('correction') === 'automatic';
  const lock = `${uid}:${jobId}`;
  // A generation is also locked by its content, so the same request cannot be paid for twice at once.
  const same = files.image ? lock : `${uid}:generate:${await sha(JSON.stringify([prompt, ratio, files.reference ? await sha(files.reference) : '']))}`;
  // No await between these checks and the lock, so a duplicate cannot slip through.
  if (store.busy.has(lock) || store.jobs.has(lock)) return fail('This job was already submitted.', 409);
  if (store.busy.has(same)) return fail('The same request is still running. Wait a moment, then try again.', 409);
  if (tooMany(uid)) return fail('Too many requests. Wait a few minutes.', 429);
  store.busy.add(lock).add(same);
  try {
    // The browser may shorten the server's time (it has already spent some), never extend it.
    const budget = Math.min(SERVER_LIMIT_MS, Number(form.get('budgetMs')) || SERVER_LIMIT_MS);
    const { versions, ...result } = files.image
      ? await run({ prompt, ratio, auto, ...files })
      : await runGeneration({ prompt, ratio, reference: files.reference, deadline: received + budget });
    const status = result.state !== 'FAILED' ? 200 : result.errorCode === 'IMAGE_OUTPUT_MODERATED' ? 422 : result.errorCode === 'GENERATION_TIMEOUT' ? 504 : 503;
    if ('timings' in result) console.info('[generate]', result.state, result.errorCode ?? '', JSON.stringify(result.timings), `total=${Date.now() - received}ms`);
    if (!versions.length) return Response.json(result, { status });
    // Images travel as binary multipart parts, not base64 in JSON.
    const out = new FormData();
    const token = await issue(uid, jobId, prompt, versions[versions.length - 1], 0, { auto: !files.image && auto });
    out.set('result', JSON.stringify({ ...result, token }));
    versions.forEach((v, i) => out.set(`version${i}`, v));
    // The same deadline covers delivery: a generation that is now late is not sent.
    if (!files.image && Date.now() >= received + budget) {
      store.jobs.delete(lock);
      return Response.json({ state: 'FAILED', errorCode: 'GENERATION_TIMEOUT', message: TIMEOUT_MESSAGE }, { status: 504 });
    }
    return new Response(out, { status });
  } finally { store.busy.delete(lock); store.busy.delete(same); }
}
