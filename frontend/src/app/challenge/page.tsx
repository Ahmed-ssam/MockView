"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Flame, Mic, Send, Square } from "lucide-react";
import { Logo } from "@/components/Logo";
import { StyleSection } from "@/components/report/StyleSection";
import { api, ApiError, type Challenge, type ChallengeHistoryItem, type SpecializationSummary } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import { useDictation, voiceSupport } from "@/lib/voice";

const CATEGORY: Record<string, string> = {
  fundamentals: "Fundamentals", problem_solving: "Problem solving", deep_dive: "Deep dive", scenario: "Scenario",
  critical_thinking: "Critical thinking", behavioral: "Behavioral",
};

export default function ChallengePage() {
  const router = useRouter();
  const [ch, setCh] = useState<Challenge | null>(null);
  const [fields, setFields] = useState<SpecializationSummary[]>([]);
  const [hist, setHist] = useState<ChallengeHistoryItem[]>([]);
  const [answer, setAnswer] = useState("");
  const [usedVoice, setUsedVoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(Date.now());
  const voiceMs = useRef(0);
  const voiceFrom = useRef(0);
  const dictation = useDictation("en", (t) => { setAnswer(t); setUsedVoice(true); });

  const load = useCallback(async (field: string | null) => {
    const t = await getAccessToken();
    if (!t) return router.replace("/login?next=/challenge");
    setError(null); setCh(null);
    try {
      setCh(await api.challengeToday(field, t));
      started.current = Date.now();
      api.challengeHistory(t).then(setHist).catch(() => undefined);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load today's challenge."); }
  }, [router]);

  useEffect(() => { void load(null); api.specializations().then(setFields).catch(() => undefined); }, [load]);
  useEffect(() => {
    if (dictation.listening) voiceFrom.current = Date.now();
    else if (voiceFrom.current) { voiceMs.current += Date.now() - voiceFrom.current; voiceFrom.current = 0; }
  }, [dictation.listening]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ch) return;
    if (dictation.listening || dictation.busy) { await dictation.stop(); await new Promise((r) => setTimeout(r, 350)); }
    if (!answer.trim()) return setError("Write or say your answer first.");
    setBusy(true); setError(null);
    try {
      const t = await getAccessToken();
      if (!t) return;
      setCh(await api.answerChallenge(ch.id, { text: answer.trim(), source: usedVoice ? "voice" : "text",
        metrics: { duration_s: Math.round(usedVoice ? voiceMs.current / 1000 : (Date.now() - started.current) / 1000) } }, t));
      api.challengeHistory(t).then(setHist).catch(() => undefined);
    } catch (er) { setError(er instanceof ApiError ? er.message : "Couldn't submit. Try again."); }
    finally { setBusy(false); }
  }

  const a = ch?.attempt;
  return (
    <div className="min-h-screen">
      <header className="bg-navy text-cream">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <Link href="/dashboard"><Logo variant="compact" tone="dark" /></Link>
          <nav className="flex gap-5 text-sm" aria-label="Practice">
            <Link href="/dashboard" className="text-cream/85 hover:text-cream">Dashboard</Link>
            <Link href="/progress" className="text-cream/85 hover:text-cream">Progress</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl">Daily interview challenge</h1>
            <p className="mt-1 text-sm text-navy/70">One question a day. Answer it in a few minutes and keep your streak alive.</p>
          </div>
          {ch && <p className="inline-flex items-center gap-1.5 rounded-full bg-sand/60 px-3 py-1 text-sm font-medium"><Flame size={16} aria-hidden /> {ch.streak.current}-day streak</p>}
        </div>
        {fields.length > 0 && (
          <label className="mt-5 block text-sm">
            <span className="mr-2 text-navy/70">Field</span>
            <select value={ch?.field.slug ?? ""} onChange={(e) => void load(e.target.value)} className="rounded-control border border-border bg-white px-2 py-1.5">
              {ch && !fields.some((f) => f.slug === ch.field.slug) && <option value={ch.field.slug}>{ch.field.name}</option>}
              {fields.map((f) => <option key={f.slug} value={f.slug}>{f.name}</option>)}
            </select>
          </label>
        )}
        {error && <p role="alert" className="mt-4 rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
        {!ch && !error && <p className="mt-6 text-sm text-navy/70">Preparing today&apos;s question…</p>}
        {ch && (
          <article className="card mt-5 p-6">
            <p className="text-xs uppercase tracking-wide text-slate-blue">{new Date(`${ch.day}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "full" })} · {CATEGORY[ch.category] ?? ch.category} · {ch.field.name}</p>
            <h2 className="mt-2 font-serif text-xl leading-snug">{ch.text}</h2>
            {ch.demo_mode && <p className="mt-2 text-xs text-navy/60">Demo mode: the question is a template and feedback is simulated.</p>}
            {!a ? (
              <form onSubmit={submit} className="mt-5 space-y-3">
                {voiceSupport().stt && (
                  <button type="button" onClick={() => dictation.listening ? void dictation.stop() : dictation.start(answer)} disabled={busy || dictation.busy}
                    className={`inline-flex items-center gap-2 rounded-control px-4 py-2 text-sm font-semibold ${dictation.listening ? "bg-danger text-white" : "bg-sand text-navy hover:bg-sand-dark"}`}>
                    {dictation.listening ? <><Square size={14} aria-hidden /> Stop</> : <><Mic size={14} aria-hidden /> Answer out loud</>}
                  </button>
                )}
                <textarea rows={6} value={answer} maxLength={6000} onChange={(e) => setAnswer(e.target.value)} readOnly={dictation.listening || dictation.busy}
                  aria-label="Your answer" placeholder="Answer as you would in an interview."
                  className="w-full rounded-control border border-border bg-white px-3 py-2.5 text-sm outline-none focus:border-slate-blue focus:ring-2 focus:ring-soft-blue/50 read-only:bg-cream" />
                {dictation.error && <p role="alert" className="text-sm text-danger">{dictation.error}</p>}
                <button type="submit" disabled={busy} className="btn-primary disabled:opacity-60"><Send size={16} aria-hidden /> {busy ? "Scoring…" : "Submit answer"}</button>
              </form>
            ) : (
              <div className="mt-5 space-y-4">
                <div className="flex items-baseline gap-3">
                  <span className="font-serif text-4xl">{Math.round(a.score)}</span><span className="text-sm text-navy/70">/ 100 · {a.verdict.replace("_", " ")}</span>
                </div>
                <div className="rounded-control bg-cream p-4 text-sm">
                  <p className="font-medium">Your answer</p>
                  <p className="mt-1 whitespace-pre-wrap text-navy/80">{a.answer}</p>
                </div>
                {a.feedback.did_well.length > 0 && <List title="What you did well" items={a.feedback.did_well} />}
                {a.feedback.missing.length > 0 && <List title="What was missing" items={a.feedback.missing} />}
                {a.feedback.explanation && <p className="text-sm">{a.feedback.explanation}</p>}
                {a.feedback.improved_answer && (
                  <details className="text-sm"><summary className="cursor-pointer font-medium">A stronger answer</summary><p className="mt-2 whitespace-pre-wrap">{a.feedback.improved_answer}</p></details>
                )}
                {a.feedback.style && (
                  <StyleSection title="How you answered" pctValue={a.feedback.style.score}
                    breakdown={{ ...a.feedback.style, feedback: a.feedback.style.feedback ? [a.feedback.style.feedback] : [] }} />
                )}
                {a.feedback.tip && <p className="rounded-control border-l-4 border-slate-blue bg-soft-blue/20 px-3 py-2 text-sm"><strong>Tip:</strong> {a.feedback.tip}</p>}
                <p className="text-sm text-navy/70">Come back tomorrow for a new question, or <Link href="/interview/new" className="underline">start a full interview</Link>.</p>
              </div>
            )}
          </article>
        )}
        {hist.length > 0 && (
          <section className="mt-8">
            <h2 className="font-serif text-xl">Past challenges</h2>
            <ul className="mt-3 divide-y divide-border rounded-card border border-border bg-white">
              {hist.slice(0, 14).map((h) => (
                <li key={`${h.day}-${h.field}`} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <span className="min-w-0"><span className="text-xs text-navy/60">{h.day} · {h.field}</span><span className="block truncate">{h.question}</span></span>
                  <strong className="tabular-nums">{Math.round(h.score)}</strong>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return <div className="text-sm"><p className="font-medium">{title}</p><ul className="mt-1 list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>;
}
