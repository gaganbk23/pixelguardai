import Link from 'next/link';
import { Sparkles, Wrench } from 'lucide-react';
import Greeting from '../components/greeting';
import PageHeader from '../components/page-header';
export default function Page() {
  return <><PageHeader title={<>Welcome to PixelGuard AI<Greeting/></>} lede="Create an image from a prompt, or upload one you already have. PixelGuard AI checks it against your request and helps you fix what was missed.">
      <ol className="steps">{['Generate.','Inspect.','Correct.','Improve.'].map(s => <li key={s}>{s}</li>)}</ol></PageHeader>
    <div className="grid gap-4 sm:grid-cols-2">
      <Link href="/generate" className="card tile tile-generate"><Sparkles className="mb-3 text-(--soft)" aria-hidden/><h2>Generate Image</h2><p className="lede">Describe what you want to see.</p></Link>
      <Link href="/repair" className="card tile tile-repair"><Wrench className="mb-3 text-(--soft-2)" aria-hidden/><h2>Repair Existing Image</h2><p className="lede">Upload an image and say what to fix.</p></Link>
    </div></>;
}
