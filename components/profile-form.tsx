'use client';
import { useEffect, useState } from 'react';
import { EMPTY, loadProfile, saveProfile, type Profile } from '../lib/storage/profile-storage';
export default function ProfileForm() {
  const [p, setP] = useState(EMPTY);
  const [editing, setEditing] = useState(false);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState({ ok: true, text: '' });
  useEffect(() => { const saved = loadProfile(); setP(saved); setEditing(!saved.name); setReady(true); }, []);
  const set = (k: keyof Profile) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value });
  const fail = (text: string) => setNote({ ok: false, text });
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const next = { ...p, name: p.name.trim(), country: p.country.trim() }, age = Number(next.age);
    if (!next.name) return fail('Enter your name.');
    if (next.age && !(Number.isInteger(age) && age >= 5 && age <= 120)) return fail('Enter an age from 5 to 120, or leave it empty.');
    try { saveProfile(next); } catch { return fail('This browser could not save your profile.'); }
    setP(next); setEditing(false); setNote({ ok: true, text: 'Profile saved.' });
  }
  const off = !ready || !editing;
  return <form className="profile-form" noValidate onSubmit={submit}>
    <h1>Your Profile</h1><p className="lede">Tell us a little about yourself.</p>
    <label>What is your name?<input className="field" value={p.name} onChange={set('name')} disabled={off} required maxLength={40}/></label>
    <label>How old are you? <small>Optional</small><input className="field" type="number" min={5} max={120} value={p.age} onChange={set('age')} disabled={off}/></label>
    <label>Which country are you from? <small>Optional</small><input className="field" value={p.country} onChange={set('country')} disabled={off} maxLength={60}/></label>
    <label>What is your favourite image style? <small>Optional</small><select className="field" value={p.style} onChange={set('style')} disabled={off}><option value="">Choose a style</option>{['Anime','Realistic','Fantasy','Cinematic','Other'].map(s => <option key={s}>{s}</option>)}</select></label>
    {editing ? <button key="save" type="submit" className="btn">Save Profile</button>
      : <button key="edit" type="button" className="btn" disabled={!ready} onClick={() => { setEditing(true); setNote({ ok: true, text: '' }); }}>Edit Profile</button>}
    <p role="status" className={note.ok ? 'text-emerald-300' : 'text-amber-300'}>{note.text}</p>
  </form>;
}
