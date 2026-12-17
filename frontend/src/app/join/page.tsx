"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CalendarClock, Download, Laptop, MailCheck, ShieldCheck } from "lucide-react";
import { AuthShell, Field, inputCls, Notice } from "@/components/AuthShell";
import { ApiError } from "@/lib/api";
import { desktop } from "@/lib/desktop";
import {
  applicant, BROWSER_ALLOWED, deviceId, KIND_LABEL, loadApplicant, saveApplicant, when, type InvitationInfo,
} from "@/lib/hiring";

const DOWNLOAD = process.env.NEXT_PUBLIC_APP_DOWNLOAD_URL ?? "https://github.com/Ahmed-ssam/MockView/releases/latest/download/MockView_installer.exe";
const normalize = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

function Join() {
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState(params.get("code") ?? "");
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [step, setStep] = useState<"code" | "details" | "otp">("code");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [otp, setOtp] = useState("");
  const [hint, setHint] = useState("");
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isDesktop = !!desktop();
  const canTakeHere = isDesktop || BROWSER_ALLOWED;

  // Already verified on this computer: go straight to the interview.
  useEffect(() => {
    const s = loadApplicant();
    if (s && !params.get("code")) router.replace("/assessment");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }

  const lookup = (e: React.FormEvent) => { e.preventDefault(); void act(async () => { setInfo(await applicant.lookup(code.trim())); setStep("details"); }); };
  const sendOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError("Enter your full name as it appears on your application.");
    if (!consent) return setError("Please accept the interview conditions to continue.");
    void act(async () => { const r = await applicant.startVerification(code.trim()); setHint(r.email_hint); setDevOtp(r.dev_otp ?? null); setStep("otp"); });
  };
  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    void act(async () => {
      const device = await deviceId();
      const r = await applicant.completeVerification({ code: code.trim(), otp: otp.trim(), device_id: device, full_name: name.trim(), consent });
      saveApplicant({ token: r.token, device, invitation: r.invitation, applicant_name: r.applicant_name });
      router.push("/assessment");
    });
  };

  return (
    <AuthShell title="Join your interview" subtitle="For applicants invited by a company."
      footer={<>Practising on your own? <Link href="/login" className="font-medium underline">Go to practice</Link></>}>
      {error && <Notice kind="error">{error}</Notice>}
      {step === "code" && (
        <form onSubmit={lookup} className="space-y-4" noValidate>
          <Field id="code" label="Invitation code (from your email)">
            <input id="code" className={`${inputCls} font-mono uppercase tracking-wider`} value={code} autoComplete="off"
              onChange={(e) => setCode(e.target.value)} placeholder="MV-XXXX-XXXX-XXXX-XXXX" />
          </Field>
          <button type="submit" disabled={busy || normalize(code).length < 8} className="btn-primary w-full justify-center disabled:opacity-60">
            {busy ? "Checking…" : "Continue"}
          </button>
        </form>
      )}
      {step !== "code" && info && (
        <div className="mb-5 rounded-control border border-border bg-cream/60 p-4 text-sm">
          <p className="font-semibold">{info.position} · {info.company}</p>
          <p className="mt-1 flex items-center gap-1.5 text-navy/75"><CalendarClock size={14} aria-hidden /> {when(info.starts_at)} · {info.duration_min} min · {KIND_LABEL[info.kinds]}</p>
          <p className="mt-1 text-xs text-navy/65">You can start between {when(info.opens_at)} and {when(info.closes_at)}.</p>
          {info.require_camera && <p className="mt-1 text-xs text-navy/65">Your camera stays on during the interview{info.record_video ? " and is recorded" : ""}.</p>}
        </div>
      )}
      {step === "details" && info && !canTakeHere && (
        <div className="space-y-3 text-sm">
          <Notice kind="info">Interviews run in the MockView desktop app, which keeps the interview secure.</Notice>
          <a href={`mockview://join?code=${encodeURIComponent(code.trim())}`} className="btn-primary w-full justify-center"><Laptop size={16} aria-hidden /> Open in the MockView app</a>
          <a href={DOWNLOAD} className="btn-outline w-full justify-center"><Download size={16} aria-hidden /> Download MockView for Windows</a>
          <p className="text-xs text-navy/65">After installing, open MockView, choose &quot;I have an interview invitation&quot; and enter your code.</p>
        </div>
      )}
      {step === "details" && info && canTakeHere && (
        info.completed_kinds.length > 0 && (info.kinds !== "both" || info.completed_kinds.length >= 2)
          ? <Notice kind="success">You&apos;ve already completed this interview. Thank you!</Notice>
          : !info.can_start_now
          ? <Notice kind="info">Your interview isn&apos;t open yet. Come back at {when(info.opens_at)} with the same code.</Notice>
          : (
            <form onSubmit={sendOtp} className="space-y-4" noValidate>
              <Field id="name" label="Your full name">
                <input id="name" className={inputCls} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
              </Field>
              <label htmlFor="consent" className="flex items-start gap-2 text-sm">
                <input id="consent" type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>
                  I am the invited applicant. I agree that during the interview my camera, the interview window and my answers are monitored
                  for cheating, including other windows or tabs I open (their titles are recorded){info.record_video ? ", that the camera is recorded (kept only if the company needs to review it)" : ""}, and that
                  my answers and scores are shared with {info.company}. Warnings appear immediately; the interview ends after repeated warnings.
                </span>
              </label>
              <button type="submit" disabled={busy} className="btn-primary w-full justify-center disabled:opacity-60">
                <MailCheck size={16} aria-hidden /> {busy ? "Sending…" : `Email me a one-time code (${info.email_hint})`}
              </button>
            </form>
          )
      )}
      {step === "otp" && (
        <form onSubmit={verify} className="space-y-4" noValidate>
          <Notice kind="success">We sent a 6-digit code to {hint}. It expires in 10 minutes.</Notice>
          {devOtp && <Notice kind="info">Development server: your code is {devOtp}.</Notice>}
          <Field id="otp" label="One-time code">
            <input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${inputCls} font-mono tracking-[0.4em]`}
              value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <p className="flex items-start gap-1.5 text-xs text-navy/65"><ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
            Your invitation will be locked to this computer, so it can&apos;t be used anywhere else.</p>
          <button type="submit" disabled={busy || otp.length !== 6} className="btn-primary w-full justify-center disabled:opacity-60">{busy ? "Verifying…" : "Verify and continue"}</button>
          <button type="button" className="w-full text-center text-xs underline" disabled={busy}
            onClick={() => act(async () => { const r = await applicant.startVerification(code.trim()); setHint(r.email_hint); setDevOtp(r.dev_otp ?? null); })}>
            Send a new code
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default function JoinPage() {
  return <Suspense fallback={null}><Join /></Suspense>;
}
