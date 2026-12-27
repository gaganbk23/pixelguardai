import { runFeedbackRepair } from '../../../../lib/agent/orchestrator';
import { AREAS, THRESHOLD } from '../../../../lib/satisfaction';
import { digest, fail, issue, MAX_APPROVED_REPAIRS, sha, store, tooMany, user, validImage, verify } from '../../../../lib/server/security';
export async function POST(req: Request) {
  const uid = user(req);
  if (!uid) return fail('Not signed in.', 401);
  const form = await req.formData().catch(() => null);
  if (!form) return fail('Send the request as multipart form data.');
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const job = verify(get('token'));
  if (!job || job.uid !== uid) return fail('This image is not eligible for correction in this session.', 403);
  const prompt = get('prompt'), feedback = get('feedback'), image = form.get('image') as Blob;
  if (!prompt || prompt.length > 2000 || await sha(prompt) !== job.prompt) return fail('The original prompt is missing or was changed.');
  if (!await validImage(image)) return fail('The previous image is missing or is not a PNG, JPG or WebP up to 10 MB.');
  const key = `${uid}:${job.jobId}`, known = store.jobs.get(key);
  const hash = await sha(image);
  if (hash !== job.hash || (known && known.hash !== hash)) return fail('This is not the current version of this job.', 409);
  let requirements: any, report: any, areas: any, ids: any;
  try {
    requirements = JSON.parse(get('requirements') || '[]'); report = JSON.parse(get('report') || 'null');
    areas = JSON.parse(get('areas') || '[]'); ids = JSON.parse(get('versionIds') || '[]');
  } catch { return fail('The request contains invalid JSON.'); }
  if (!Array.isArray(requirements) || !requirements.every(r => typeof r?.id === 'string' && typeof r?.description === 'string')) return fail('Invalid requirements list.');
  if (report !== null && !Array.isArray(report?.requirements)) return fail('Invalid inspection report.');
  if (!Array.isArray(ids) || !ids.every(i => typeof i === 'string')) return fail('Invalid version list.');
  if (!Array.isArray(areas) || !areas.every(a => AREAS.includes(a)) || feedback.length > 1000 || !(areas.length || feedback || report?.requirements.some((f: any) => f?.status !== 'satisfied')))
    return fail('Choose what to improve, or write up to 1000 characters of instructions.');
  const score = get('score') === '' ? undefined : Number(get('score'));
  if (score !== undefined && !(Number.isInteger(score) && score >= 0 && score < THRESHOLD)) return fail(`A correction is only for ratings from 0 to ${THRESHOLD - 1}.`);
  const used = Math.max(job.n, known?.n ?? 0);
  const consent = store.consents.get(get('consent'));
  if (!consent || consent.uid !== uid || consent.exp < Date.now() || consent.digest !== await digest(form)) return fail('A correction needs your approval first.', 403);
  // No await between these checks and the lock, so a duplicate cannot slip through.
  if (!store.consents.delete(get('consent'))) return fail('This approval was already used.', 409);
  if (used >= MAX_APPROVED_REPAIRS) return fail(`Correction limit of ${MAX_APPROVED_REPAIRS} reached for this job.`, 409);
  if (store.busy.has(key)) return fail('A correction is already running for this job.', 409);
  if (tooMany(uid)) return fail('Too many requests. Wait a few minutes.', 429);
  store.busy.add(key);
  try {
    const { versions, ...result } = await runFeedbackRepair({ prompt, previousPrompt: get('previousPrompt').slice(0, 4000), image, requirements, report: report ?? undefined, score, feedback, areas });
    const status = result.state !== 'FAILED' ? 200 : result.errorCode === 'IMAGE_OUTPUT_MODERATED' ? 422 : 503;
    if (!versions.length) return Response.json(result, { status });
    const out = new FormData();
    out.set('result', JSON.stringify({ ...result, token: await issue(uid, job.jobId, prompt, versions[0], used + 1) }));
    out.set('version0', versions[0]);
    return new Response(out, { status });
  } finally { store.busy.delete(key); }
}
