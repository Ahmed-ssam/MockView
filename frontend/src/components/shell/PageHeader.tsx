import Link from "next/link";
import { ChevronRight } from "lucide-react";

/** Breadcrumb, serif title, one-line description and actions, as at the top of every app page in the design. */
export function PageHeader({ crumbs, title, subtitle, actions, children }: {
  crumbs?: { href?: string; label: string }[]; title: React.ReactNode; subtitle?: React.ReactNode;
  actions?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <header className="relative">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-3 print:hidden">
          <ol className="flex flex-wrap items-center gap-1.5 text-sm text-navy/70">
            {crumbs.map((c, i) => (
              <li key={i} className="flex items-center gap-1.5">
                {i > 0 && <ChevronRight size={14} aria-hidden />}
                {c.href ? <Link href={c.href} className="hover:text-navy hover:underline">{c.label}</Link>
                  : <span aria-current="page" className="font-medium text-navy">{c.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="mt-2 max-w-2xl text-[15px] text-navy/70">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 print:hidden">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
