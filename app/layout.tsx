import './globals.css';
import Nav from '../components/nav';
export const metadata = { title: 'PixelGuard AI', description: 'Generate. Inspect. Correct. Improve.' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body className="min-h-screen"><Nav/><main>{children}</main></body></html>;
}
