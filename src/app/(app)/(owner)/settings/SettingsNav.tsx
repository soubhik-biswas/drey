import Link from "next/link";

export function SettingsNav() {
  return (
    <nav className="row" aria-label="Settings">
      <Link href="/settings">General</Link>
      <Link href="/settings/storage">Storage</Link>
      <Link href="/settings/addons">Add-ons</Link>
      <Link href="/account">Your account</Link>
    </nav>
  );
}
