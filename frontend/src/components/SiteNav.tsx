import Link from "next/link";
import { Logo } from "./Logo";
import { NavActions } from "./NavActions";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/#fields", label: "Tech Fields" },
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/#faq", label: "FAQ" },
];

export function SiteNav() {
  return (
    <header className="border-b border-white/10 bg-navy text-cream">
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Link href="/">
          <Logo variant="compact" tone="dark" />
        </Link>
        <ul className="hidden items-center gap-8 text-sm font-medium md:flex">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="border-b-2 border-transparent pb-1 text-cream/85 transition hover:border-sand hover:text-cream">{l.label}</Link>
            </li>
          ))}
        </ul>
        <NavActions />
      </nav>
    </header>
  );
}
