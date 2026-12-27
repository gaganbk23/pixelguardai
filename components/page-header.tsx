// The same title plate on every page; globals.css places it to suit that page's artwork.
export default function PageHeader({ title, lede, children }: { title: React.ReactNode; lede: string; children?: React.ReactNode }) {
  return <header className="hero"><div className="plate frame"><h1>{title}</h1><p className="lede">{lede}</p>{children}</div></header>;
}
