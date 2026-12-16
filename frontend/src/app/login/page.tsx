"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, CalendarCheck, GraduationCap } from "lucide-react";
import { AuthShell, Field, inputCls, Notice } from "@/components/AuthShell";
import { Logo } from "@/components/Logo";
import { getSupabase } from "@/lib/supabase";
import { useLocalMode } from "@/lib/localMode";
import { WEB_URL } from "@/lib/hiring";
import { loginSchema, type LoginValues } from "@/lib/validation";

type Section = "practice" | "company";

/** Only same-site relative paths are allowed as a return target (no open redirects). */
function safeNext(next: string | null, fallback: string) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

function SectionSwitch({ value, onChange }: { value: Section; onChange: (s: Section) => void }) {
  const opt = (s: Section, label: string, Icon: typeof GraduationCap) => (
    <button type="button" role="tab" aria-selected={value === s} onClick={() => onChange(s)}
      className={`flex flex-1 items-center justify-center gap-2 rounded-control px-3 py-2 text-sm transition ${value === s ? "bg-navy text-cream shadow" : "text-navy/75 hover:text-navy"}`}>
      <Icon size={16} aria-hidden /> {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="Choose a section" className="mb-6 flex gap-1 rounded-control border border-border bg-cream p-1">
      {opt("practice", "Practice interviews", GraduationCap)}
      {opt("company", "Company hiring", Building2)}
    </div>
  );
}

function InvitationLink() {
  return (
    <Link href="/join" className="mt-5 flex items-center gap-3 rounded-card border border-border bg-white p-4 text-sm shadow-sm transition hover:border-slate-blue">
      <CalendarCheck size={22} className="shrink-0 text-slate-blue" aria-hidden />
      <span><span className="font-semibold">I have an interview invitation</span><br />
        <span className="text-navy/70">Applicants invited by a company start here with their invitation code.</span></span>
    </Link>
  );
}

/** The desktop app has no accounts: a start screen with the same two sections. */
function DesktopStart() {
  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-3xl">
        <div className="mb-8 flex justify-center"><Logo variant="full" /></div>
        <div className="grid gap-4 md:grid-cols-2">
          <Link href="/dashboard" className="card block p-6 transition hover:border-slate-blue">
            <GraduationCap size={28} className="text-slate-blue" aria-hidden />
            <h2 className="mt-3 font-serif text-2xl">Practice interviews</h2>
            <p className="mt-1 text-sm text-navy/75">Mock interviews with an AI interviewer, daily challenges and progress tracking. No account needed.</p>
            <span className="btn-primary mt-5">Start practising</span>
          </Link>
          <Link href="/join" className="card block p-6 transition hover:border-slate-blue">
            <CalendarCheck size={28} className="text-slate-blue" aria-hidden />
            <h2 className="mt-3 font-serif text-2xl">Company interview</h2>
            <p className="mt-1 text-sm text-navy/75">You were invited by a company. Enter the invitation code from your email to join at your scheduled time.</p>
            <span className="btn-cta mt-5">I have an invitation</span>
          </Link>
        </div>
        <p className="mt-6 text-center text-sm text-navy/70">
          Hiring?{" "}
          {WEB_URL
            ? <a href={`${WEB_URL.replace(/\/$/, "")}/login?as=company`} target="_blank" rel="noreferrer" className="font-medium underline">Open the company workspace</a>
            : <Link href="/company" className="font-medium underline">Company workspace</Link>}
        </p>
      </div>
    </main>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const local = useLocalMode();
  const [section, setSection] = useState<Section>(params.get("as") === "company" ? "company" : "practice");
  const [error, setError] = useState<string | null>(null);
  const supabase = getSupabase();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  if (local === undefined) return null;
  if (local) return <DesktopStart />;

  async function onSubmit(v: LoginValues) {
    setError(null);
    if (!supabase) return setError("Sign-in is not configured on this server yet.");
    const { error } = await supabase.auth.signInWithPassword({ email: v.email, password: v.password });
    if (error) {
      // Same message for unknown email and wrong password.
      return setError(error.message.toLowerCase().includes("confirm") ? "Please verify your email first." : "Incorrect email or password.");
    }
    router.push(safeNext(params.get("next"), section === "company" ? "/company" : "/dashboard"));
  }

  const company = section === "company";
  return (
    <AuthShell
      title={company ? "Company sign-in" : "Welcome back"}
      subtitle={company ? "Create positions, invite applicants and review their interviews." : "Log in to see your interviews, progress and daily challenge."}
      footer={<>New to MockView? <Link href={`/signup${company ? "?as=company" : ""}`} className="font-medium underline">
        {company ? "Create a company account" : "Create an account"}</Link></>}
    >
      <SectionSwitch value={section} onChange={setSection} />
      {!supabase && <Notice kind="info">Authentication is not configured in this environment.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Field id="email" label={company ? "Work email" : "Email"} error={errors.email?.message}>
          <input id="email" type="email" autoComplete="email" className={inputCls}
            aria-invalid={!!errors.email} aria-describedby={errors.email ? "email-error" : undefined} {...register("email")} />
        </Field>
        <Field id="password" label="Password" error={errors.password?.message}>
          <input id="password" type="password" autoComplete="current-password" className={inputCls}
            aria-invalid={!!errors.password} aria-describedby={errors.password ? "password-error" : undefined} {...register("password")} />
        </Field>
        <div className="text-right text-sm"><Link href="/reset-password" className="underline">Forgot password?</Link></div>
        <button type="submit" disabled={isSubmitting} className="btn-primary w-full justify-center disabled:opacity-60">
          {isSubmitting ? "Logging in…" : company ? "Log in to the company workspace" : "Log in"}
        </button>
      </form>
      <InvitationLink />
    </AuthShell>
  );
}

export default function LoginPage() {
  return <Suspense fallback={null}><Login /></Suspense>;
}
