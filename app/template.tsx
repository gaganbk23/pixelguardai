'use client';
import { usePathname } from 'next/navigation';
// data-page lets globals.css give each page its own artwork and colours.
// Each navigation remounts this, so artwork and content fade in together.
export default function Template({ children }: { children: React.ReactNode }) {
  return <><div className="backdrop" aria-hidden="true"/><div className="page" data-page={usePathname()}>{children}</div></>;
}
