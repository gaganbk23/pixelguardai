import { randomUUID } from 'node:crypto';
import { digest, fail, MAX_APPROVED_REPAIRS, store, user, verify } from '../../../../lib/server/security';
// Records the user's approval on the server. It is single-use, expires, and covers only the submitted values.
export async function POST(req: Request) {
  const uid = user(req);
  if (!uid) return fail('Not signed in.', 401);
  const form = await req.formData().catch(() => null);
  const job = verify(String(form?.get('token') ?? ''));
  if (!form || !job || job.uid !== uid) return fail('This image is not eligible for correction in this session.', 403);
  if (Math.max(job.n, store.jobs.get(`${uid}:${job.jobId}`)?.n ?? 0) >= MAX_APPROVED_REPAIRS) return fail(`Correction limit of ${MAX_APPROVED_REPAIRS} reached for this job.`, 409);
  for (const [k, c] of store.consents) if (c.exp < Date.now() || c.uid === uid) store.consents.delete(k);
  const consent = randomUUID();
  store.consents.set(consent, { uid, digest: await digest(form), exp: Date.now() + 300_000 });
  return Response.json({ consent });
}
