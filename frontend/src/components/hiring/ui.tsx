"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Building2, LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { getAccessToken } from "@/lib/auth";
import { useLocalMode } from "@/lib/localMode";
import { getSupabase } from "@/lib/supabase";
import { WEB_URL } from "@/lib/hiring";

/** The signed-in company account's token. Sends signed-out visitors to the company log-in. */
export function useCompanyToken(): { token: string | null; local: boolean | undefined; get: () => Promise<string> } {
  const router = useRouter();
  const path = usePathname();
  const local = useLocalMode();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (local !== false) return;
    void getAccessToken().then((t) => {
      if (!t) router.replace(`/login?as=company&next=${encodeURIComponent(path)}`);
      else setToken(t);
    });
  }, [local, path, router]);
  const get = useCallback(async () => {
    const t = await getAccessToken();
    if (!t) { router.replace(`/login?as=company&next=${encodeURIComponent(path)}`); throw new Error("signed out"); }
    return t;
  }, [path, router]);
  return { token, local, get };
}

export function CompanyShell({ title, children, back, actions }: {
  title?: string; children: React.ReactNode; back?: { href: string; label: string }; actions?: React.ReactNode;
}) {
  const router = useRouter();
  const local = useLocalMode();
  async function logout() {
    await getSupabase()?.auth.signOut();
    router.push("/login?as=company");
  }
  return (
    <div className="min-h-screen">
      <header className="bg-navy text-cream">
        <nav aria-label="Company" className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <div className="flex items-center gap-4">
            <Link href="/company"><Logo variant="compact" tone="dark" /></Link>
            <span className="hidden items-center gap-1.5 rounded-full bg-cream/10 px-3 py-1 text-xs sm:inline-flex">
              <Building2 size={14} aria-hidden /> Company workspace
            </span>
          </div>
          {local === false && (
            <div className="flex items-center gap-3 text-sm">
              <Link href="/company" className="text-cream/85 hover:text-cream">Positions</Link>
              <Link href="/company/setup" className="text-cream/85 hover:text-cream">Company</Link>
              <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 rounded-full border border-cream/60 px-3 py-1 hover:bg-cream hover:text-navy">
                <LogOut size={14} aria-hidden /> Log out
              </button>
            </div>
          )}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8">
        {back && <Link href={back.href} className="text-sm text-navy/70 underline">← {back.label}</Link>}
        {(title || actions) && (
          <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
            {title && <h1 className="font-serif text-3xl">{title}</h1>}
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
          </div>
        )}
        <div className="mt-6">{local === true ? <LocalNotice /> : children}</div>
      </main>
    </div>
  );
}

/** The desktop app's local server has no accounts, so the company workspace lives on the hosted site. */
export function LocalNotice() {
  return (
    <div className="card mx-auto max-w-xl p-8 text-center">
      <h2 className="font-serif text-2xl">The company workspace is online</h2>
      <p className="mt-2 text-sm text-navy/75">
        Creating positions, importing applicants and reviewing reports needs a company account, so it runs on the
        MockView website rather than in this desktop app.
      </p>
      {WEB_URL
        ? <a href={`${WEB_URL.replace(/\/$/, "")}/login?as=company`} target="_blank" rel="noreferrer" className="btn-primary mt-5">Open the company workspace</a>
        : <p className="mt-4 text-sm text-navy/70">Ask your MockView administrator for the company workspace address.</p>}
      <div className="mt-4"><Link href="/login" className="text-sm underline">Back</Link></div>
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">{children}</p>;
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <p role="status" className="py-10 text-center text-sm text-navy/70">{what}…</p>;
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs uppercase tracking-wide text-navy/60">{label}</p>
      <p className="mt-1 font-serif text-2xl">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-navy/60">{hint}</p>}
    </div>
  );
}

/** A labelled 0–100 bar. `invert` colours high values as bad (used for cheating suspicion). */
export function Meter({ label, value, invert = false, compact = false }: { label: string; value: number | null | undefined; invert?: boolean; compact?: boolean }) {
  const v = value === null || value === undefined ? null : Math.max(0, Math.min(100, value));
  const good = v === null ? null : invert ? v < 30 : v >= 70;
  const bad = v === null ? null : invert ? v >= 60 : v < 45;
  const tone = good ? "bg-success" : bad ? "bg-danger" : "bg-slate-blue";
  return (
    <div className={compact ? "min-w-[7rem]" : ""}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-navy/75">{label}</span>
        <span className="font-semibold tabular-nums">{v === null ? "—" : `${Math.round(v)}%`}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-cream-200" role="meter" aria-label={label}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={v ?? undefined}>
        {v !== null && <div className={`h-full ${tone}`} style={{ width: `${v}%` }} />}
      </div>
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "good" | "bad" | "warn" | "info"; children: React.ReactNode }) {
  const cls = {
    neutral: "bg-cream-200 text-navy", good: "bg-success/15 text-success", bad: "bg-danger/10 text-danger",
    warn: "bg-sand/70 text-navy", info: "bg-soft-blue/40 text-navy",
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div role="tablist" aria-label="Sections" className="flex flex-wrap gap-1 border-b border-border">
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={`-mb-px rounded-t-control border-b-2 px-4 py-2 text-sm ${value === t.key ? "border-navy font-semibold" : "border-transparent text-navy/70 hover:text-navy"}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export const selectCls =
  "w-full rounded-control border border-border bg-white px-3 py-2.5 text-sm outline-none focus:border-slate-blue focus:ring-2 focus:ring-soft-blue/50";
