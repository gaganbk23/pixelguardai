'use client';
import { useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import Satisfaction from './satisfaction';
import ManualCorrection from './manual-correction';
import PageHeader from './page-header';
import type { Finding, Report } from '../lib/types';
import { CLIENT_LIMIT_MS, DeadlineError, RENDER_MARGIN_MS, TIMEOUT_MESSAGE, withDeadline } from '../lib/deadline';
import { saveJob, addAsset, getAsset, listAssets, setReport, type Job } from '../lib/storage/image-storage';
const clock = (ms: number) => new Date(ms).toISOString().slice(14, 19);
// Returns '' when signed in, otherwise the reason.
const signIn = (signal?: AbortSignal) => fetch('/api/session', { method: 'POST', signal }).then(async r => r.ok ? '' : String((await r.json()).message)).catch(() => 'The server is unreachable or returned an invalid response.');
async function reply(res: Response) {
  const form = res.headers.get('content-type')?.includes('multipart') ? await res.formData() : null;
  const data = form ? JSON.parse(String(form.get('result'))) : await res.json();
  const blobs = form ? [...form.entries()].filter(([k]) => k.startsWith('version')).map(([, v]) => v as Blob) : [];
  return { data, blobs };
}
export default function Workspace({ mode }: { mode: 'generate' | 'repair' }) {
  const repair = mode === 'repair';
  const [prompt, setPrompt] = useState('');
  const [file, setFile] = useState<File>();
  const [url, setUrl] = useState('');
  const [dims, setDims] = useState('');
  const [ratio, setRatio] = useState('1:1');
  const [correction, setCorrection] = useState('automatic');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const current = useRef(''); // the job on screen; late replies for an earlier one only reach History
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<{ job: Job; urls: string[]; assetId: string }>();
  function pick(f?: File) {
    if (url) URL.revokeObjectURL(url);
    const bad = f && (!['image/png','image/jpeg','image/webp'].includes(f.type) || f.size > 10485760);
    const ok = bad ? undefined : f;
    setMsg(bad ? 'Use a PNG, JPG or WebP up to 10 MB.' : ''); setDims('');
    setFile(ok); setUrl(ok ? URL.createObjectURL(ok) : '');
  }
  async function submit() {
    if (!prompt.trim()) return setMsg('Enter a prompt first.');
    if (repair && !file) return setMsg('Upload an image first.');
    if (lock.current) return;
    lock.current = true; setBusy(true); setElapsed(0); setMsg(''); result?.urls.forEach(URL.revokeObjectURL); setResult(undefined);
    const body = new FormData();
    body.set('prompt', prompt); body.set('ratio', ratio); body.set('correction', correction);
    if (file) body.set(repair ? 'image' : 'reference', file);
    const job: Job = { id: crypto.randomUUID?.() ?? String(Date.now()), mode, prompt, status: 'INTERRUPTED', createdAt: new Date().toISOString(), image: file, satisfactionStatus: 'pending', correctionIteration: 0 };
    current.current = job.id;
    body.set('jobId', job.id);
    if (repair) await inspectUpload(job, body);
    else await generate(job, body);
  }
  const done = () => { lock.current = false; setBusy(false); };
  // One 30 s limit from the click until the image is ready to show. Inspection starts only afterwards.
  async function generate(job: Job, body: FormData) {
    const started = performance.now();
    const spent = () => performance.now() - started;
    const tick = setInterval(() => setElapsed(spent()), 250);
    let data: any, blob: Blob | undefined, url = '', recorded = false; // History only lists requests that got as far as being sent
    try {
      ({ data, blob, url = '' } = await withDeadline(CLIENT_LIMIT_MS - RENDER_MARGIN_MS, async signal => {
        const session = await signIn(signal);
        if (session || signal.aborted) return { data: { message: session } };
        recorded = true;
        await saveJob(job).catch(() => {});
        // The server gets only the time that is left, minus a margin for the reply to travel back.
        body.set('budgetMs', String(Math.max(1, Math.round(CLIENT_LIMIT_MS - spent() - 2000))));
        const { data, blobs: [blob] } = await reply(await fetch('/api/agent', { method: 'POST', body, signal }));
        if (!blob) return { data };
        const url = URL.createObjectURL(blob), img = new Image();
        await new Promise(loaded => { img.onload = img.onerror = loaded; img.src = url; });
        return { data, blob, url };
      }));
    } catch (e) {
      data = { state: 'FAILED', message: e instanceof DeadlineError ? TIMEOUT_MESSAGE : 'The request failed. Try again.' };
    }
    clearInterval(tick);
    if (!blob) setMsg(data.message); // on success the status chips say it
    Object.assign(job, { status: data.state ?? job.status, enhancedPrompt: data.enhancedPrompt, requirements: data.requirements, assumptions: data.assumptions, questions: data.clarifyingQuestions, promptNote: data.promptNote, token: data.token });
    if (!blob) { if (recorded) await saveJob({ ...job, status: 'FAILED' }).catch(() => {}); return done(); }
    Object.assign(job, { generationMs: Math.round(spent()), inspection: 'pending' });
    const assetId = `${job.id}:0`;
    setResult({ job: { ...job }, assetId, urls: [url] });
    done();
    try {
      await saveJob(job);
      await addAsset({ id: assetId, jobId: job.id, version: 0, kind: 'generated', blob });
    } catch { setMsg('Could not save to this browser. Keep this tab open.'); }
    await inspect(job, blob, assetId);
  }
  // A separate request. Nothing here can remove or delay the image already shown.
  async function inspect(job: Job, image: Blob, assetId: string) {
    const show = (next: Partial<NonNullable<typeof result>>) => { if (current.current === job.id) setResult(r => r && { ...r, ...next, job: { ...job } }); };
    const say = (text: string) => { if (current.current === job.id) setMsg(text); };
    job.inspection = 'pending'; show({});
    const body = new FormData();
    body.set('token', job.token ?? ''); body.set('prompt', job.prompt); body.set('requirements', JSON.stringify(job.requirements ?? [])); body.set('image', image);
    let data: any, blobs: Blob[] = [];
    try { ({ data, blobs } = await reply(await fetch('/api/agent/inspect', { method: 'POST', body }))); }
    catch { job.inspection = 'failed'; show({}); say('AI inspection failed, so this image has not been checked.'); return saveJob(job).catch(() => {}); }
    const reports: Report[] = data.reports ?? [];
    // Complete only if the newest version was inspected, not just an earlier one.
    const complete = reports.length > 0 && reports.length === blobs.length;
    Object.assign(job, { inspection: complete ? 'complete' : 'failed', token: data.token ?? job.token, requirements: data.requirements ?? job.requirements });
    if (reports.length) Object.assign(job, { report: complete ? data.report : undefined, status: data.state === 'FAILED' ? 'NEEDS_REVIEW' : data.state, repairs: (job.repairs ?? 0) + blobs.length - 1 });
    const base = Number(assetId.split(':')[1]);
    const next: Partial<NonNullable<typeof result>> = {};
    if (blobs.length > 1) Object.assign(next, { assetId: `${job.id}:${base + blobs.length - 1}`, urls: blobs.slice(-2).map(b => URL.createObjectURL(b)) });
    show(next);
    if (data.state === 'FAILED') say(data.message); // success is shown by the chips; keep any storage warning
    try {
      if (reports[0]) await setReport(assetId, reports[0]);
      for (let i = 1; i < blobs.length; i++) await addAsset({ id: `${job.id}:${base + i}`, jobId: job.id, version: base + i, parentId: `${job.id}:${base + i - 1}`, kind: 'repaired', blob: blobs[i], report: reports[i] });
      await saveJob(job);
    } catch { say('Could not save to this browser. Keep this tab open.'); }
  }
  async function retryInspection() {
    const saved = await getAsset(result!.assetId).catch(() => undefined);
    const image = saved?.blob ?? await fetch(result!.urls[result!.urls.length - 1]).then(r => r.blob());
    await inspect({ ...result!.job }, image, result!.assetId);
  }
  // Repair mode: the upload is inspected (and, in automatic mode, corrected) in one request.
  async function inspectUpload(job: Job, body: FormData) {
    const session = await signIn();
    if (session) { setMsg(session); return done(); }
    try {
      // The upload is stored as version 0 before any AI call.
      try {
        await saveJob(job);
        await addAsset({ id: `${job.id}:0`, jobId: job.id, version: 0, kind: 'original', blob: file! });
      } catch {
        setMsg('Could not save your original in this browser, so nothing was sent.'); return done();
      }
      const { data, blobs } = await reply(await fetch('/api/agent', { method: 'POST', body }));
      setMsg(data.message);
      Object.assign(job, { status: data.state, enhancedPrompt: data.enhancedPrompt, report: data.reports?.length === blobs.length ? data.report : undefined, requirements: data.requirements, repairs: Math.max(0, blobs.length - 1), token: data.token });
      // The first version is the upload itself, so on its own it is not a result.
      if (blobs.length > (data.report ? 0 : 1)) setResult({ job, assetId: `${job.id}:${blobs.length - 1}`, urls: blobs.slice(-2).map(b => URL.createObjectURL(b)) });
      try {
        await saveJob(job);
        for (const [i, blob] of blobs.entries()) {
          const id = `${job.id}:${i}`, report = data.reports?.[i];
          if (!i) { if (report) await setReport(id, report); }
          else await addAsset({ id, jobId: job.id, version: i, parentId: `${job.id}:${i - 1}`, kind: 'repaired', blob, report });
        }
      } catch { setMsg('Could not save to this browser. Keep this tab open.'); }
    } catch {
      setMsg('The request failed. Try again.');
      await saveJob({ ...job, status: 'FAILED' }).catch(() => {});
    }
    done();
  }
  // Returns an error message, or null when a new version was made.
  async function retry(areas: string[], text: string, score?: number, findings?: Finding[]) {
    const { job, assetId, urls } = result!;
    const previous = await getAsset(assetId);
    if (!previous) return 'The previous image is missing from this browser, so nothing was sent.';
    const saved = await listAssets(job.id);
    const body = new FormData();
    const report = findings && job.report ? { ...job.report, requirements: findings } : job.report ?? null;
    const fields = { token: job.token ?? '', prompt: job.prompt, previousPrompt: job.enhancedPrompt ?? '', feedback: text, areas: JSON.stringify(areas), requirements: JSON.stringify(job.requirements ?? []), report: JSON.stringify(report), score: score === undefined ? '' : String(score) };
    Object.entries(fields).forEach(([k, v]) => body.set(k, v));
    // The person's approval click is recorded on the server before the image is sent.
    const approval = await fetch('/api/agent/consent', { method: 'POST', body });
    const approved = await approval.json();
    if (!approval.ok) return String(approved.message);
    body.set('consent', approved.consent);
    body.set('image', previous.blob);
    const res = await fetch('/api/agent/retry', { method: 'POST', body });
    const form = res.headers.get('content-type')?.includes('multipart') ? await res.formData() : null;
    const data = form ? JSON.parse(String(form.get('result'))) : await res.json();
    const blob = form?.get('version0') as Blob | null;
    if (!blob) return data.errorCode === 'IMAGE_OUTPUT_MODERATED' ? String(data.message) : `${data.message} Your feedback is saved, so you can try again.`;
    const version = Math.max(...saved.map(a => a.version)) + 1;
    const id = `${job.id}:${version}`;
    const next: Job = { ...job, token: data.token, status: data.state, report: data.report, requirements: data.requirements, enhancedPrompt: data.enhancedPrompt, repairs: (job.repairs ?? 0) + 1, inspection: job.inspection ? (data.report ? 'complete' as const : 'failed' as const) : undefined, correctionIteration: (job.correctionIteration ?? 0) + 1, satisfactionStatus: 'pending', satisfactionPercentage: undefined, userApproved: false, finalAssetId: undefined };
    let note: string = data.message;
    try {
      await addAsset({ id, jobId: job.id, version, parentId: assetId, kind: 'repaired', blob, report: data.report });
      await saveJob(next);
    } catch { note = 'The new image could not be saved in this browser. Right-click it and save it now.'; }
    urls.slice(0, -1).forEach(URL.revokeObjectURL);
    setResult({ job: next, assetId: id, urls: [urls[urls.length - 1], URL.createObjectURL(blob)] });
    setMsg(note);
    return null;
  }
  const seg = (name: string, value: string, set: (v: string) => void, options: string[]) => <div className="seg">{options.map(o => <label key={o}><input type="radio" name={name} checked={value === o} onChange={() => set(o)}/><span>{o}</span></label>)}</div>;
  const report = result?.job.report;
  const inspection = result?.job.inspection;
  const list = (title: string, items?: string[]) => !!items?.length && <><h3 className="mt-3 font-semibold">{title}</h3><ul className="list-disc pl-5 text-sm">{items.map((t, i) => <li key={i}>{t}</li>)}</ul></>;
  return <><PageHeader title={repair ? 'Repair Image' : 'Generate Image'} lede={repair ? 'Upload an image and say what to check or fix.' : 'Describe the image you want. A reference image is optional.'}/>
    <div className="studio">
      <div className="card space-y-3">
        <label className="block space-y-2"><span>{repair ? 'What should be fixed?' : 'Prompt'}</span><textarea className="field" rows={4} maxLength={2000} value={prompt} onChange={e => setPrompt(e.target.value)}
          placeholder={repair ? 'What would you like PixelGuard AI to inspect or improve?' : 'Describe the image you want PixelGuard AI to create...'}/></label>
        <label className="drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
          <ImagePlus aria-hidden/>{file ? 'Replace image' : repair ? 'Drop an image or click to browse' : 'Add a reference image (optional)'}<small>PNG, JPG or WebP, up to 10 MB</small>
          <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }}/>
        </label>
        {file && <div className="flex items-center gap-3 text-sm">
          <img src={url} alt="Selected upload" className="size-16 rounded-lg object-cover" onLoad={e => setDims(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}/>
          <div className="min-w-0"><p className="break-all">{file.name}, {(file.size / 1024).toFixed(1)} KB, {dims}</p><button className="underline" onClick={() => pick()}>Remove image</button></div></div>}
        {!repair && <fieldset><legend>Aspect ratio (1K)</legend>{seg('ratio', ratio, setRatio, ['1:1','4:3','16:9','9:16'])}</fieldset>}
        <fieldset><legend>Correction mode</legend>{seg('correction', correction, setCorrection, ['automatic','manual'])}</fieldset>
        <button className="btn w-full" disabled={busy} onClick={submit}>{busy ? 'Working…' : repair ? 'Inspect image' : 'Generate image'}</button>
        <p role="status" className="text-amber-300">{msg}</p>
      </div>
      <div className="stage frame" data-busy={busy || undefined}>
        {result ? <div className="compare">{result.urls.map((u, i) => { const label = i === result.urls.length - 1 ? 'Result' : 'Previous version'; return <figure key={u}><img src={u} alt={label}/><figcaption>{label}</figcaption></figure>; })}</div>
          : repair && file ? <img src={url} alt="Image to repair"/>
          : <p>{!busy ? 'Your image will appear here.' : repair ? 'Working on your image…' : <>Generating image… <span className="tabular-nums">{clock(elapsed)}</span></>}</p>}
      </div>
    </div>
    {result && <>
      {inspection && <section className="card space-y-2">
        <p role="status" className="flex flex-wrap items-center gap-2">
          <span className="chip text-emerald-300">{!result.assetId.endsWith(':0') ? 'Corrected version' : `Image generated${result.job.generationMs ? ` in ${(result.job.generationMs / 1000).toFixed(1)} s` : ''}`}</span>
          {inspection === 'pending' && <span className="chip text-amber-300">AI inspection pending</span>}
          {inspection === 'complete' && <span className="chip">AI inspection complete</span>}
          {inspection === 'complete' && report?.recommendedAction === 'repair' && <><span className="chip text-amber-300">Correction recommended</span><span className="chip text-amber-300">User approval required</span></>}
          {inspection === 'complete' && report?.recommendedAction === 'review' && <span className="chip text-amber-300">Needs your review</span>}
          {inspection === 'failed' && <span className="chip text-amber-300">AI inspection failed: not checked</span>}
        </p>
        {inspection === 'failed' && <button className="ghost" onClick={retryInspection}>Retry inspection</button>}
        {result.job.promptNote && <p className="text-sm text-amber-300">{result.job.promptNote}</p>}
      </section>}
      {result.job.enhancedPrompt && <details className="card" open><summary>Enhanced prompt</summary><p className="lede break-words">{result.job.enhancedPrompt}</p>
        {list('Your requirements', result.job.requirements?.map(r => r.description))}
        {list('Choices the assistant added (not from you)', result.job.assumptions)}
        {list('Open questions about your prompt', result.job.questions)}</details>}
      {report && <section className="card space-y-3"><h2>Inspection report</h2><p>{report.overallAssessment}</p>
        <p className="text-sm text-zinc-400">Confidence is the inspector model's own estimate, not a guarantee that the image is accurate.</p>
        {report.requirements.map(f => <div key={f.requirementId} className="pick flex-col gap-1!"><b>{result.job.requirements?.find(r => r.id === f.requirementId)?.description ?? f.requirementId}</b>
          <span><span className={`chip ${f.status === 'satisfied' ? 'text-emerald-300' : 'text-amber-300'}`}>{f.status.replaceAll('_', ' ')}</span> {Math.round(f.confidence * 100)}% confidence</span><span className="text-sm">{f.observation}</span></div>)}</section>}
      {report && inspection !== 'pending' && <ManualCorrection key={`fix-${result.assetId}`} report={report} requirements={result.job.requirements ?? []} onApprove={(findings, text) => retry([], text, undefined, findings)}/>}
      {inspection !== 'pending' && !(repair && result.assetId.endsWith(':0')) && <Satisfaction key={result.assetId} assetId={result.assetId} onRetry={retry} onSave={r => saveJob(Object.assign(result.job, r))}/>}</>}</>;
}
