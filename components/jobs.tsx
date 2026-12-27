'use client';
import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { listJobs, listAssets, type Asset, type Job } from '../lib/storage/image-storage';
function Card({ j, full }: { j: Job & { url?: string }; full: boolean }) {
  const [list, setList] = useState<(Asset & { url: string })[]>([]);
  useEffect(() => {
    let live = true; const urls: string[] = [];
    listAssets(j.id).then(all => { if (live) setList(all.map(a => { const url = URL.createObjectURL(a.blob); urls.push(url); return { ...a, url }; })); }).catch(() => {});
    return () => { live = false; urls.forEach(URL.revokeObjectURL); };
  }, [j.id]);
  const latest = list[list.length - 1];
  const src = latest?.url ?? j.url;
  return <article className="card flex min-w-0 flex-col gap-2 p-3!">
    <div className="thumb">{src ? <img src={src} alt=""/> : <ImageOff aria-label="No image saved"/>}</div>
    <p className={`break-words font-semibold ${full ? '' : 'line-clamp-2'}`}>{j.prompt}</p>
    <p className="flex flex-wrap gap-1">{latest && <span className="chip">Version {latest.version + 1}</span>}<span className="chip">{j.status}</span>{j.inspection && j.inspection !== 'complete' && <span className="chip text-amber-300">Not inspected</span>}<span className="chip">{j.satisfactionPercentage === undefined ? 'Not rated' : `Rated ${j.satisfactionPercentage}%`}</span></p>
    <p className="text-sm text-zinc-400">{j.mode}, {new Date(j.createdAt).toLocaleString()}</p>
    {full && <><p className="text-sm text-zinc-400">Corrections: {j.repairs ?? 0}. {j.userApproved ? 'Approved' : j.satisfactionStatus === 'user_retained' ? 'Kept as is' : 'Not approved'}.</p>
      {j.enhancedPrompt && <details className="text-sm"><summary>Enhanced prompt</summary><p className="break-words">{j.enhancedPrompt}</p></details>}
      <div className="flex flex-wrap gap-2">{list.map(a => <figure key={a.id} className="text-xs">
        <a href={a.url} target="_blank"><img src={a.url} alt={`Version ${a.version + 1}`} className="size-20 rounded-lg object-cover"/></a>
        <figcaption>Version {a.version + 1}, {a.kind}<br/><a className="underline" href={a.url} download={`pixelguard-v${a.version + 1}.${a.blob.type.split('/')[1]}`}>Download</a></figcaption></figure>)}</div></>}
  </article>;
}
export default function Jobs({ stats, limit }: { stats?: boolean; limit?: number }) {
  const [jobs, setJobs] = useState<(Job & { url?: string })[]>([]);
  const [note, setNote] = useState('Loading…');
  useEffect(() => {
    let urls: string[] = [];
    listJobs().then(all => {
      setJobs(all.map(j => { if (!j.image) return j; const url = URL.createObjectURL(j.image); urls.push(url); return { ...j, url }; }));
      setNote(all.length ? '' : 'No jobs yet. Start with Generate Image or Repair Image.');
    }).catch(() => setNote('Local storage is unavailable in this browser.'));
    return () => urls.forEach(URL.revokeObjectURL);
  }, []);
  const rated = jobs.filter(j => j.satisfactionPercentage !== undefined);
  return <>{stats && <div className="grid gap-3 sm:grid-cols-3">{[
      ['Images processed', jobs.filter(j => j.status === 'COMPLETED').length],
      ['Correction attempts', jobs.reduce((n, j) => n + (j.repairs ?? 0), 0)],
      ['Satisfaction', rated.length ? Math.round(rated.reduce((n, j) => n + j.satisfactionPercentage!, 0) / rated.length) + '%' : 'No ratings yet'],
    ].map(([k, v]) => <div key={k} className="card"><p className="text-sm text-zinc-400">{k}</p><b>{v}</b></div>)}</div>}
    <p className="legible">{note}</p>
    <div className={`grid gap-4 sm:grid-cols-2 ${limit ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>{jobs.slice(0, limit).map(j => <Card key={j.id} j={j} full={!limit}/>)}</div></>;
}
