import { fail, limited, newSession, same, user } from '../../../lib/server/security';
export async function POST(req: Request) {
  if (user(req)) return Response.json({ ok: true });
  const need = process.env.APP_ACCESS_CODE, production = process.env.NODE_ENV === 'production';
  if (!need && production) return fail('Set APP_ACCESS_CODE on the server before using a production build.', 503);
  if (need) {
    const code = (await req.json().catch(() => null))?.code;
    if (!code) return fail('Enter the access code in Profile.', 401);
    if (limited('login', 10)) return fail('Too many attempts. Wait a few minutes.', 429);
    if (!same(String(code), need)) return fail('Wrong access code.', 401);
  }
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': `pg_session=${newSession()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${production ? '; Secure' : ''}` } });
}
