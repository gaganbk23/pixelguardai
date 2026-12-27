import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
export const MAX_APPROVED_REPAIRS = 2;
// In memory and on globalThis so all routes in one server process share it. Not for multi-instance or serverless hosting.
export const store: { secret: string; hits: Map<string, number[]>; consents: Map<string, { uid: string; digest: string; exp: number }>; jobs: Map<string, { hash: string; n: number; inspected?: boolean }>; busy: Set<string> } =
  ((globalThis as any).__pixelguard ??= { secret: process.env.SESSION_SECRET || randomBytes(32).toString('hex'), hits: new Map(), consents: new Map(), jobs: new Map(), busy: new Set() });
export const fail = (message: string, status = 400) => Response.json({ state: 'FAILED', message }, { status });
export const mac = (s: string) => createHmac('sha256', store.secret).update(s).digest('base64url');
export const same = (a: string, b: string) => timingSafeEqual(Buffer.from(mac(a)), Buffer.from(mac(b)));
export const sha = async (v: Blob | string) => createHash('sha256').update(typeof v === 'string' ? v : Buffer.from(await v.arrayBuffer())).digest('hex');
export const sign = (data: object, ms: number) => { const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + ms })).toString('base64url'); return `${body}.${mac(body)}`; };
export function verify(token: string): any {
  const [body, sig] = token.split('.');
  if (!body || !sig || !same(sig, mac(body))) return null;
  const data = JSON.parse(Buffer.from(body, 'base64url').toString());
  return data.exp > Date.now() ? data : null;
}
const codeMark = () => mac(`code:${process.env.APP_ACCESS_CODE ?? ''}`);
export const newSession = () => sign({ uid: randomUUID(), c: codeMark() }, 7 * 86_400_000);
// Returns the session's user id, or null. Cross-origin browser requests are refused.
export function user(req: Request): string | null {
  const origin = req.headers.get('origin');
  if (origin && URL.parse(origin)?.host !== (req.headers.get('x-forwarded-host') ?? req.headers.get('host'))) return null;
  const s = verify(req.headers.get('cookie')?.match(/(?:^|;\s*)pg_session=([^;]+)/)?.[1] ?? '');
  return s && s.c === codeMark() ? s.uid : null;
}
export function limited(key: string, max: number, ms = 600_000) {
  const now = Date.now(), list = (store.hits.get(key) ?? []).filter(t => now - t < ms);
  const over = list.length >= max;
  if (!over) list.push(now);
  store.hits.set(key, list);
  return over;
}
export const tooMany = (uid: string) => limited(`user:${uid}`, 10) || limited('everyone', 60, 3_600_000);
export async function validImage(f: unknown): Promise<boolean> {
  if (!(f instanceof Blob) || !f.size || f.size > 10_485_760) return false;
  const h = Buffer.from(await f.slice(0, 12).arrayBuffer());
  const real = h[0] === 0x89 && h[1] === 0x50 ? 'image/png' : h[0] === 0xff && h[1] === 0xd8 ? 'image/jpeg' : h.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '';
  return real === f.type;
}
// A signed record of the current version of a job: owner, image, original prompt and repairs used.
export async function issue(uid: string, jobId: string, prompt: string, image: Blob, n: number, extra: { auto?: boolean } = {}) {
  const hash = await sha(image);
  store.jobs.set(`${uid}:${jobId}`, { hash, n });
  return sign({ ...extra, uid, jobId, hash, prompt: await sha(prompt), n }, 86_400_000);
}
// What a consent covers: exactly these values and no others.
export const digest = (form: FormData) => sha(JSON.stringify(['token', 'areas', 'feedback', 'report', 'requirements'].map(k => String(form.get(k) ?? ''))));
