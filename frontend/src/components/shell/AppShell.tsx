"use client";

/**
 * The signed-in app frame: a navy sidebar with the main sections, and the page on a cream surface.
 * On small screens the sidebar becomes a drawer behind a menu button. Hidden when printing.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Briefcase, Building2, CirclePlus, ClipboardList, Flame, House, Layers, LogIn, LogOut, Menu, Settings, ShieldCheck, TrendingUp, X,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { getSupabase } from "@/lib/supabase";
import { useLocalMode } from "@/lib/localMode";

type Item = { href: string; label: string; icon: LucideIcon; active: (path: string) => boolean };
type Who = { name: string; admin: boolean } | null;

const INTERVIEW_PAGE = /^\/interview\/(?!new)[^/]+/;

const PRACTICE: Item[] = [
  { href: "/dashboard", label: "Dashboard", icon: House, active: (p) => p === "/dashboard" },
  { href: "/interview/new", label: "New Interview", icon: CirclePlus, active: (p) => p.startsWith("/interview/new") },
  { href: "/dashboard#history", label: "Interviews", icon: ClipboardList, active: (p) => INTERVIEW_PAGE.test(p) || p.startsWith("/compare") },
  { href: "/progress", label: "Progress", icon: TrendingUp, active: (p) => p.startsWith("/progress") },
  { href: "/challenge", label: "Daily Challenge", icon: Flame, active: (p) => p.startsWith("/challenge") },
  { href: "/#fields", label: "Tech Fields", icon: Layers, active: () => false },
];
const SETTINGS: Item = { href: "/settings", label: "Settings", icon: Settings, active: (p) => p.startsWith("/settings") };
const ADMIN: Item = { href: "/admin", label: "Admin", icon: ShieldCheck, active: (p) => p.startsWith("/admin") };

const COMPANY: Item[] = [
  { href: "/company", label: "Positions", icon: Briefcase, active: (p) => p === "/company" || /^\/company\/(positions\/(?!new)|applicants)/.test(p) },
  { href: "/company/positions/new", label: "New Position", icon: CirclePlus, active: (p) => p.startsWith("/company/positions/new") },
  { href: "/company/setup", label: "Company Profile", icon: Building2, active: (p) => p.startsWith("/company/setup") },
];

/** Who is signed in (null when nobody is), undefined while checking. */
function useWho(): Who | undefined {
  const [who, setWho] = useState<Who | undefined>(undefined);
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return setWho(null);
    const apply = (user: { email?: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> } | undefined) =>
      setWho(user ? {
        name: String(user.user_metadata?.display_name ?? user.email ?? ""),
        admin: (user.app_metadata as { role?: string } | undefined)?.role === "admin",
      } : null);
    supabase.auth.getSession().then(({ data }) => apply(data.session?.user));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => apply(s?.user));
    return () => data.subscription.unsubscribe();
  }, []);
  return who;
}

function NavLink({ item, path, onNavigate }: { item: Item; path: string; onNavigate: () => void }) {
  const on = item.active(path);
  return (
    <li>
      <Link href={item.href} onClick={onNavigate} aria-current={on ? "page" : undefined}
        className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
          on ? "bg-navy-400/60 text-white shadow-[inset_0_0_0_1px_rgba(143,182,217,0.25)]" : "text-cream/80 hover:bg-white/5 hover:text-cream"}`}>
        <item.icon size={18} strokeWidth={1.9} aria-hidden />
        {item.label}
      </Link>
    </li>
  );
}

export function AppShell({ section = "practice", children }: { section?: "practice" | "company"; children: React.ReactNode }) {
  const path = usePathname() ?? "";
  const router = useRouter();
  const local = useLocalMode();
  const who = useWho();
  const [open, setOpen] = useState(false);

  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const items = section === "company" ? COMPANY : [
    ...PRACTICE,
    ...(local ? [SETTINGS] : []),
    ...(who?.admin ? [ADMIN] : []),
  ];

  async function logout() {
    await getSupabase()?.auth.signOut();
    router.push(section === "company" ? "/login?as=company" : "/login");
  }

  const sidebar = (
    <div className="flex h-full flex-col bg-navy px-4 pb-5 pt-6 text-cream">
      <div className="flex items-center justify-between px-2">
        <Link href={section === "company" ? "/company" : "/dashboard"} aria-label="MockView home"><Logo variant="compact" tone="dark" /></Link>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 text-cream/70 hover:bg-white/10 lg:hidden" aria-label="Close menu">
          <X size={18} aria-hidden />
        </button>
      </div>
      {section === "company" && (
        <p className="mx-2 mt-5 inline-flex w-fit items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs text-cream/85">
          <Building2 size={13} aria-hidden /> Company workspace
        </p>
      )}
      <nav aria-label={section === "company" ? "Company" : "Practice"} className="mt-7 flex-1 overflow-y-auto">
        <ul className="space-y-1.5">
          {items.map((it) => <NavLink key={it.href} item={it} path={path} onNavigate={() => setOpen(false)} />)}
        </ul>
      </nav>
      <div className="mt-6 border-t border-white/10 pt-4">
        {local ? (
          <p className="px-2 text-xs leading-relaxed text-cream/60">Running on this computer. Your interviews stay here.</p>
        ) : who ? (
          <div className="flex items-center gap-3 px-2">
            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-soft-blue/25 text-sm font-semibold text-cream">
              {(who.name.trim()[0] ?? "?").toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-cream/85" title={who.name}>{who.name}</span>
            <button type="button" onClick={logout} className="rounded-full p-2 text-cream/70 hover:bg-white/10 hover:text-cream" aria-label="Log out" title="Log out">
              <LogOut size={17} aria-hidden />
            </button>
          </div>
        ) : who === null && local === false ? (
          <Link href={section === "company" ? "/login?as=company" : "/login"} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm text-cream/85 hover:bg-white/5">
            <LogIn size={18} aria-hidden /> Log in
          </Link>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-cream">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 print:hidden lg:block">{sidebar}</aside>

      {/* Small screens: top bar and drawer */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-navy px-4 py-3 print:hidden lg:hidden">
        <Link href={section === "company" ? "/company" : "/dashboard"} aria-label="MockView home"><Logo variant="compact" tone="dark" /></Link>
        <button type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="app-drawer"
          className="rounded-full p-2 text-cream hover:bg-white/10" aria-label="Open menu">
          <Menu size={20} aria-hidden />
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-navy/50" onClick={() => setOpen(false)} />
          <div id="app-drawer" className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-lift">{sidebar}</div>
        </div>
      )}

      <div className="lg:pl-64 print:pl-0">{children}</div>
    </div>
  );
}
