'use client';
import { useState } from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import { AREAS, THRESHOLD, approve, retain, improve, type Rating } from '../lib/satisfaction';
export default function Satisfaction({ assetId, onSave, onRetry }: { assetId: string; onSave: (r: Rating) => Promise<unknown>; onRetry: (areas: string[], text: string, score?: number) => Promise<string | null> }) {
  const [step, setStep] = useState<'ask' | 'rate' | 'low' | 'improve' | 'approve' | 'done'>('ask');
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState<number>();
  const [value, setValue] = useState(50);
  const [areas, setAreas] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  async function save(r: Rating, message: string, next: 'approve' | 'done' = 'done') {
    try { await onSave(r); setNote(message); setStep(next); } catch { setNote('Could not save your answer. Try again.'); }
  }
  async function retry() {
    setBusy(true); setNote('Working…');
    const error = await onRetry(areas, text.trim(), score).catch(() => 'The correction failed. Your previous image is unchanged.');
    setNote(error ?? ''); setBusy(false);
  }
  return <section className="card space-y-3">
    {step === 'ask' && <><h2>Are you satisfied with this image?</h2>
      <div className="grid grid-cols-2 gap-3"><button className="btn text-lg" onClick={() => setStep('rate')}><ThumbsUp aria-hidden/>Yes</button><button className="ghost text-lg" onClick={() => setStep('improve')}><ThumbsDown aria-hidden/>No</button></div></>}
    {step === 'rate' && <><label className="block">How satisfied are you with this image?
      <input type="range" min={0} max={100} value={value} className="mt-3 w-full" onChange={e => setValue(Number(e.target.value))}/></label>
      <div className="relative h-8 text-xs text-zinc-400" aria-hidden><span className="absolute -translate-x-1/2 border-t-2 border-emerald-300 pt-1 whitespace-nowrap" style={{ left: `calc(${THRESHOLD}% - 5px)` }}>{THRESHOLD}% approves</span></div>
      <p className={`text-5xl font-semibold ${value >= THRESHOLD ? 'text-emerald-300' : 'text-amber-300'}`}>{value}%</p>
      <p className="text-sm text-zinc-400">{value >= THRESHOLD ? 'This rating approves the image.' : `Below ${THRESHOLD}%, you can ask for another edit.`}</p>
      <button className="btn" onClick={() => { setScore(value); value >= THRESHOLD ? save(approve(value, assetId), `Approved at ${value}%. This is your final image.`) : setStep('low'); }}>Save rating</button></>}
    {step === 'low' && <><p>Your satisfaction is below 80%. Would you like PixelGuard AI to improve this image further?</p>
      <button className="btn mr-2 mb-2" onClick={() => setStep('improve')}>Yes, try again</button><button className="ghost" onClick={() => save(retain(score!, assetId), 'Kept this image.')}>No, keep this image</button></>}
    {step === 'improve' && <><h2>What would you like us to improve?</h2>
      <div className="flex flex-wrap gap-3">{AREAS.map(a => <label key={a} className="pick capitalize"><input type="checkbox" checked={areas.includes(a)} onChange={() => setAreas(s => s.includes(a) ? s.filter(x => x !== a) : [...s, a])}/> {a}</label>)}</div>
      <textarea className="field" aria-label="Additional instructions" placeholder="Additional instructions (optional)" maxLength={1000} value={text} onChange={e => setText(e.target.value)}/>
      <button className="btn" disabled={!areas.length && !text.trim()} onClick={() => save(improve(areas, text, score), 'Feedback saved. Nothing has been sent yet.', 'approve')}>Save feedback</button></>}
    {step === 'approve' && <><p>Edit this image once using your feedback? This sends it to the AI provider and may use credits.</p>
      <button className="btn mr-2 mb-2" disabled={busy} onClick={retry}>Yes, edit the image</button><button className="ghost" disabled={busy} onClick={() => save(retain(score, assetId), 'Kept this image.')}>No, keep this image</button></>}
    <p role="status">{note}</p></section>;
}
