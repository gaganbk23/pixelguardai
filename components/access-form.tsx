'use client';
import { useState } from 'react';
export default function AccessForm() {
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  async function signIn() {
    try {
    const res = await fetch('/api/session', { method: 'POST', body: JSON.stringify({ code }) });
    setNote(res.ok ? 'Signed in.' : (await res.json()).message);
    } catch { setNote('Sign in failed. Check that the server is running.'); }
  }
  return <div className="card space-y-2"><label className="block">Access code<input type="password" className="field" value={code} onChange={e => setCode(e.target.value)}/></label><button className="btn" onClick={signIn}>Sign in</button><p role="status">{note}</p></div>;
}
