'use client';
import { useEffect, useState } from 'react';
import { loadProfile } from '../lib/storage/profile-storage';
export default function Greeting() {
  const [name, setName] = useState('');
  useEffect(() => {
    const read = () => setName(loadProfile().name);
    read(); window.addEventListener('storage', read);
    return () => window.removeEventListener('storage', read);
  }, []);
  return name ? <span className="greet"> {name} 😊</span> : null;
}
