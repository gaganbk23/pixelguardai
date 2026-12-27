import { runInspection } from '../../../../lib/agent/orchestrator';
import { fail, issue, limited, sha, store, user, validImage, verify } from '../../../../lib/server/security';
// Inspects an image the person already has on screen. Only the current version of their own job is accepted,
// and whether it may be corrected automatically comes from the signed token, not from this request.
export async function POST(req: Request) {
  const uid = user(req);
  if (!uid) return fail('Not signed in.', 401);
  const form = await req.formData().catch(() => null);
  if (!form) return fail('Send the request as multipart form data.');
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const job = verify(get('token'));
  if (!job || job.uid !== uid) return fail('This image is not eligible for inspection in this session.', 403);
  const prompt = get('prompt'), image = form.get('image') as Blob;
  if (!prompt || prompt.length > 2000 || await sha(prompt) !== job.prompt) return fail('The original prompt is missing or was changed.');
  if (!await validImage(image)) return fail('The image is missing or is not a PNG, JPG or WebP up to 10 MB.');
  let requirements: any;
  try { requirements = JSON.parse(get('requirements') || '[]'); } catch { return fail('The request contains invalid JSON.'); }
  if (!Array.isArray(requirements) || requirements.length > 50 || !requirements.every(r => typeof r?.id === 'string' && typeof r?.description === 'string')) return fail('Invalid requirements list.');
  const key = `${uid}:${job.jobId}`, known = store.jobs.get(key);
  const hash = await sha(image);
  if (hash !== job.hash || (known && known.hash !== hash)) return fail('This is not the current version of this job.', 409);
  // No await between these checks and the lock, so a duplicate cannot slip through.
  if (store.jobs.get(key)?.inspected) return fail('This version was already inspected.', 409);
  if (store.busy.has(key)) return fail('This job is already being processed.', 409);
  if (limited(`inspect:${uid}`, 10) || limited('inspect:everyone', 60, 3_600_000)) return fail('Too many requests. Wait a few minutes.', 429);
  store.busy.add(key);
  try {
    const used = Math.max(job.n, known?.n ?? 0);
    const { versions, ...result } = await runInspection({ prompt, image, requirements, auto: job.auto === true });
    const status = result.state !== 'FAILED' ? 200 : result.errorCode === 'IMAGE_OUTPUT_MODERATED' ? 422 : 503;
    // Automatic correction is spent once an inspection has succeeded.
    const token = await issue(uid, job.jobId, prompt, versions[versions.length - 1], used, { auto: job.auto === true && !result.reports.length });
    if (result.reports.length === versions.length) store.jobs.get(key)!.inspected = true;
    const out = new FormData();
    out.set('result', JSON.stringify({ ...result, token }));
    versions.forEach((v, i) => out.set(`version${i}`, v));
    return new Response(out, { status });
  } finally { store.busy.delete(key); }
}
