import AccessForm from '../../components/access-form';
import ProfileForm from '../../components/profile-form';
import { configured } from '../../lib/ai/providers/cloudflare';
export const dynamic = 'force-dynamic';
// The Profile page. The route stays /settings so existing links keep working.
export default function Page() {
  const ok = configured(), status = ok ? 'Credentials set, not verified by a live call' : 'Not configured';
  return <><section className="profile"><ProfileForm/><div className="profile-art" role="img" aria-label="Anime character thinking beside a glowing question mark"/></section>
    <section className="ai"><h2 className="legible">AI Configuration</h2>
      <div className="grid gap-3 lg:grid-cols-3">{['Prompt Intelligence','Image Generation','Visual Inspection'].map(n => <div key={n} className="card grid justify-items-start gap-2"><b>{n}</b><span className={`chip ${ok ? 'text-emerald-300' : 'text-amber-300'}`}>{status}</span></div>)}</div>
      <p className="legible">Add keys to .env.local (see .env.example), then restart the server.</p>
      {process.env.APP_ACCESS_CODE ? <AccessForm/> : <p className="legible">No access code is set. A production build refuses AI requests until APP_ACCESS_CODE is set.</p>}</section></>;
}
