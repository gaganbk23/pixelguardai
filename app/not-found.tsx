import PageHeader from '../components/page-header';
// Replaces Next's default 404, whose own white/black styles override the app's colours.
export default function NotFound() { return <PageHeader title="Page not found" lede="That address does not exist. Pick a page from the menu."/>; }
