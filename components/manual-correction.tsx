'use client';
import { useState } from 'react';
import type { Finding, Report, Requirement } from '../lib/types';
export default function ManualCorrection({ report, requirements, onApprove }: { report: Report; requirements: Requirement[]; onApprove: (findings: Finding[], text: string) => Promise<string | null> }) {
  const issues = report.requirements.filter(f => f.status !== 'satisfied');
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const chosen = issues.filter(f => picked.includes(f.requirementId));
  const name = (id: string) => requirements.find(r => r.id === id)?.description ?? id;
  if (!issues.length) return null;
  async function approve() {
    setBusy(true); setNote('Working…');
    const error = await onApprove(chosen, text.trim()).catch(() => 'The correction failed. Your previous image is unchanged.');
    setNote(error ?? ''); setBusy(false); setReview(false);
  }
  return <section className="card space-y-3"><h2>Manual correction</h2>
    <p className="text-sm text-zinc-400">Tick the issues to fix. Unticked issues are ignored. Nothing is sent until you approve.</p>
    {issues.map(f => <label key={f.requirementId} className="pick">
      <input type="checkbox" disabled={review} checked={picked.includes(f.requirementId)} onChange={() => setPicked(p => p.includes(f.requirementId) ? p.filter(x => x !== f.requirementId) : [...p, f.requirementId])}/>
      <span><b>{name(f.requirementId)}</b><br/><span className="text-sm text-zinc-400">{f.status.replaceAll('_', ' ')}, confidence {Math.round(f.confidence * 100)}%</span><br/>{f.observation}{f.suggestion && <><br/>Suggested fix: {f.suggestion}</>}</span></label>)}
    <textarea className="field" aria-label="Your correction instructions" placeholder="Your own instructions (optional)" maxLength={1000} disabled={review} value={text} onChange={e => setText(e.target.value)}/>
    {!review ? <button className="btn" disabled={!chosen.length && !text.trim()} onClick={() => setReview(true)}>Review corrections</button>
      : <><p>Fix: {chosen.map(f => name(f.requirementId)).join('; ') || 'your instructions only'}. {text.trim()}</p>
        <button className="btn mr-2" disabled={busy} onClick={approve}>Approve edit</button><button className="ghost" disabled={busy} onClick={() => setReview(false)}>Change</button></>}
    <p role="status">{note}</p></section>;
}
