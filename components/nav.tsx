'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Sparkles, Wrench, History, UserRound, ScanEye } from 'lucide-react';
const items = [['/','Home',Home],['/generate','Generate',Sparkles],['/repair','Repair',Wrench],['/history','History',History],['/settings','Profile',UserRound]] as const;
const Brand = () => <span className="brand"><ScanEye size={18} aria-hidden/>PixelGuard AI</span>;
export default function Nav() {
  const path = usePathname();
  return <>
    <header className="px-4 pt-4 md:hidden"><Brand/></header>
    <nav className="side" aria-label="Main"><Brand/>
      {items.map(([href, label, Icon]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}><Icon size={18} aria-hidden/>{label}</Link>)}
    </nav>
  </>;
}
