"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, AudioLines, BarChart3, Clock, Eraser, Layers, Mic, RotateCcw, Send, SkipForward, Square, UserRound, Volume2, VolumeX, X } from "lucide-react";
import { JoinGate } from "@/components/room/JoinGate";
import { VoicePicker } from "@/components/room/VoicePicker";
import { api, ApiError, type InterviewView } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import { useDictation, useSpeaker, voiceSupport } from "@/lib/voice";

const MAX = 6000;

function parseUtc(ts: string): number {
  // SQLite returns timestamps without an offset; treat those as UTC.
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(ts) ? ts : `${ts}Z`).getTime();
}
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function InterviewRoomPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [view, setView] = useState<InterviewView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [usedVoice, setUsedVoice] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showTimer, setShowTimer] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [joined, setJoined] = useState(false);
  const [textOnly, setTextOnly] = useState(false); // candidate chose typing instead of voice
  const [voiceOn, setVoiceOn] = useState(true); // interviewer's voice on/off
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const spokenRef = useRef(0); // how many messages have already been spoken
  const answerRef = useRef("");
  answerRef.current = answer;
  // Delivery metrics for the response-style analysis (per question): speaking time, typing vs. pasting.
  const metrics = useRef({ start: Date.now(), keys: 0, typed: 0, pasted: 0, pastes: 0, voiceMs: 0, voiceFrom: 0 });

  const lang = view?.language ?? "en";
  const speaker = useSpeaker(lang, view?.interviewer.voice_gender);
  const dictation = useDictation(lang, (text) => { setAnswer(text); setUsedVoice(true); });

  const voiceMode = !!view && view.mode !== "text" && !textOnly;
  const micAvailable = voiceMode && voiceSupport().stt;

  const load = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) return router.replace(`/login?next=/interview/${id}`);
    try {
      setView(await api.interview(id, token));
    } catch (e) {
      setLoadError(e instanceof ApiError ? (e.status === 404 ? "We couldn't find this interview." : e.message) : "Something went wrong.");
    }
  }, [id, router]);

  useEffect(() => { void load(); }, [load]);

  // The interviewer speaks every new message of theirs, in order (captions always stay in the log).
  useEffect(() => {
    if (!view || !joined || !voiceMode) return;
    const fresh = view.messages.slice(spokenRef.current).filter((m) => m.role === "interviewer").map((m) => m.text);
    spokenRef.current = view.messages.length;
    if (voiceOn && fresh.length) speaker.speak(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.messages.length, joined, voiceMode, voiceOn]);

  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [view?.messages.length, submitting, answer]);
  useEffect(() => { metrics.current = { start: Date.now(), keys: 0, typed: 0, pasted: 0, pastes: 0, voiceMs: 0, voiceFrom: 0 }; }, [view?.current_question?.id]);
  useEffect(() => {
    const m = metrics.current;
    if (dictation.listening) m.voiceFrom = Date.now();
    else if (m.voiceFrom) { m.voiceMs += Date.now() - m.voiceFrom; m.voiceFrom = 0; }
  }, [dictation.listening]);

  useEffect(() => {
    if (!showTimer || !view) return;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - parseUtc(view.started_at)) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [showTimer, view]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (confirmEnd && !d.open) d.showModal();
    if (!confirmEnd && d.open) d.close();
  }, [confirmEnd]);

  function handleJoin() {
    if (view) spokenRef.current = view.messages.map((m) => m.role).lastIndexOf("candidate") + 1; // only speak what's pending
    setJoined(true);
  }

  function toggleMic() {
    if (dictation.listening) return void dictation.stop();
    speaker.cancel();
    dictation.start(answerRef.current);
  }

  async function send(skipped: boolean) {
    if (!view || submitting) return;
    if (dictation.listening || dictation.busy) {
      await dictation.stop();                          // desktop app: waits for the transcription
      await new Promise((r) => setTimeout(r, 350));    // let the last words arrive
    }
    speaker.cancel();
    const text = answerRef.current;
    if (!skipped && !text.trim()) return setSubmitError("Say or type your answer, or choose Skip.");
    setSubmitting(true);
    setSubmitError(null);
    try {
      const token = await getAccessToken();
      if (!token) return router.replace(`/login?next=/interview/${id}`);
      const m = metrics.current;
      await api.submitAnswer(id, {
        text: skipped ? "" : text, skipped, source: usedVoice ? "voice" : "text",
        metrics: skipped ? undefined : {
          duration_s: Math.round(usedVoice ? m.voiceMs / 1000 : (Date.now() - m.start) / 1000),
          keystrokes: m.keys, typed_chars: m.typed, pasted_chars: m.pasted, paste_events: m.pastes,
        },
      }, token);
      setAnswer("");
      setUsedVoice(false);
      dictation.clearError();
      setView(await api.interview(id, token));
      setTimeout(() => inputRef.current?.focus(), 0);
    } catch (e) {
      // The server stores nothing on failure, so the answer stays and can be sent again safely.
      setSubmitError(e instanceof ApiError ? e.message : "Something went wrong. Your answer is still here; please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  async function finishInterview() {
    setFinishError(null);
    setFinishing(true);
    try {
      const token = await getAccessToken();
      if (!token) return router.replace(`/login?next=/interview/${id}`);
      await api.finishInterview(id, token);
      router.push(`/interview/${id}/report`);
    } catch (e) {
      setFinishError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      setFinishing(false);
    }
  }

  async function endInterview() {
    speaker.cancel();
    dictation.stop();
    const token = await getAccessToken();
    try {
      if (token) await api.abandonInterview(id, token);
    } catch { /* leaving anyway */ }
    router.push("/dashboard");
  }

  if (loadError) {
    return (
      <main className="mx-auto max-w-lg px-5 py-20 text-center">
        <h1 className="page-title text-2xl sm:text-3xl">{loadError}</h1>
        <Link href="/dashboard" className="btn-outline mt-6">Back to dashboard</Link>
      </main>
    );
  }
  if (!view) return <p className="px-8 py-10 text-sm text-navy/70">Loading your interview…</p>;

  const live = view.status === "in_progress";

  if (live && voiceMode && !joined) {
    return (
      <JoinGate role={view.interviewer.role_title}
        avatarUrl={view.interviewer.avatar_url} lang={view.language} voiceGender={view.interviewer.voice_gender}
        onJoin={handleJoin} onUseTyping={() => setTextOnly(true)} />
    );
  }

  const q = view.current_question;
  const dir = view.language === "ar" ? "rtl" : "ltr";
  const total = view.progress.total_main;
  const answered = view.progress.answered_main;
  const status = submitting ? "Answer sent" : speaker.speaking ? "Listening to your interviewer"
    : dictation.busy ? "Transcribing your answer" : dictation.listening ? "Recording your answer" : live ? "Your turn" : "Finished";
  const modeLabel = view.mode === "text" || textOnly ? "Text" : view.mode === "both" ? "Voice & Text" : "Voice";
  const help = dictation.busy ? "Transcribing your answer…"
    : dictation.listening ? "Recording. Speak naturally, then press the microphone again when you're done."
    : speaker.speaking ? "Listen to the interviewer, then press the microphone to answer. Skip audio cuts them short."
    : micAvailable && answer ? "Review the text and fix anything misheard before sending."
    : micAvailable ? "Press the microphone and speak, or type. You can edit the text before sending."
    : "Ctrl+Enter sends your answer.";

  return (
    <main className="mx-auto max-w-7xl px-5 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard" className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-navy hover:underline">
          <ArrowLeft size={16} aria-hidden /> <span className="truncate">Interview – {view.specialization_name}</span>
        </Link>
        <p role="status" className="chip border-transparent bg-cream-200 text-navy/80">
          <span aria-hidden className={`h-2 w-2 rounded-full ${dictation.listening ? "bg-danger" : speaker.speaking ? "bg-sand-dark" : live ? "bg-success" : "bg-navy/40"}`} />
          {status}
        </p>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.2fr)]">
        <aside className="space-y-4" aria-label="Interviewer">
          <div className="relative aspect-[4/3] overflow-hidden rounded-card bg-gradient-to-b from-navy-500 via-navy-700 to-navy shadow-card">
            <div aria-hidden className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-sand/25 blur-3xl" />
            <div aria-hidden className="absolute -left-10 bottom-0 h-40 w-40 rounded-full bg-soft-blue/20 blur-3xl" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={view.interviewer.avatar_url} alt=""
              className={`absolute bottom-0 left-1/2 h-[88%] w-auto -translate-x-1/2 object-contain transition ${speaker.speaking ? "scale-[1.02]" : ""}`} />
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-navy/95 via-navy/70 to-transparent px-5 pb-4 pt-12 text-cream">
              <div className="flex min-w-0 items-center gap-3">
                <UserRound size={22} className="shrink-0 text-cream/80" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate font-semibold">{view.interviewer.role_title}</p>
                  <p className="truncate text-xs text-cream/75">{view.interviewer.personality}</p>
                </div>
              </div>
              <AudioLines size={26} aria-hidden className={`shrink-0 ${speaker.speaking ? "animate-pulse text-sand" : "text-cream/50"}`} />
            </div>
            <p role="status" className="sr-only">{speaker.speaking ? "Your interviewer is speaking" : ""}</p>
          </div>

          <dl className="card grid grid-cols-3 divide-x divide-border text-center">
            {[[Layers, "Field", view.specialization_name], [BarChart3, "Level", `${view.level} · ${view.difficulty}`], [Mic, "Mode", modeLabel]].map(([Icon, k, v]) => {
              const I = Icon as typeof Layers;
              return (
                <div key={k as string} className="px-2 py-4">
                  <I size={20} className="mx-auto text-navy" aria-hidden />
                  <dt className="mt-1.5 text-xs font-semibold text-navy">{k as string}</dt>
                  <dd className="mt-0.5 truncate px-1 text-xs capitalize text-navy/70" title={v as string}>{v as string}</dd>
                </div>
              );
            })}
          </dl>

          {voiceMode && view.interviewer && (
            <details className="card p-4 text-sm">
              <summary className="cursor-pointer font-semibold">Interviewer voice</summary>
              <VoicePicker lang={lang} defaultGender={view.interviewer.voice_gender} speaking={speaker.speaking}
                onPreview={() => speaker.speak([lang === "ar" ? "مرحباً! هل تسمعني بوضوح؟" : "Hello! Can you hear me clearly?"])} />
            </details>
          )}
          {speaker.noVoice && (
            <p className="card p-4 text-xs text-navy/75">
              No {view.language === "ar" ? "Arabic " : ""}voice is installed on this device, so the interviewer&apos;s words appear as text only.
            </p>
          )}
          {view.demo_mode && (
            <p className="rounded-card border border-sand-dark/50 bg-sand-50 p-4 text-xs">
              <strong>Demo mode.</strong> No AI provider is configured. Questions are templates and feedback is simulated, so don&apos;t treat it as real.
            </p>
          )}
        </aside>

        <section className="flex min-w-0 flex-col gap-4" aria-label="Interview conversation">
          <div className="card flex min-h-[24rem] flex-col p-5">
            <div className="flex items-center justify-between gap-3">
              <h1 className="font-sans text-base font-semibold text-navy">
                {q && live ? (q.kind === "intro" ? "Introduction" : `Question ${q.position} of ${total}`) : live ? "All questions answered" : "Interview ended"}
                {q && live && q.is_followup && <span className="ml-2 chip align-middle">Follow-up</span>}
              </h1>
              <button type="button" onClick={() => setShowTimer((v) => !v)} aria-pressed={showTimer}
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-sm font-semibold tabular-nums text-navy hover:bg-cream-200">
                <Clock size={17} aria-hidden />
                {showTimer ? `${fmt(elapsed)}${view.duration_min ? ` / ${view.duration_min}:00` : ""}` : <span className="font-medium text-navy/70">Show timer</span>}
              </button>
            </div>
            <div className="mt-3 flex gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered}
              aria-label="Interview progress">
              {Array.from({ length: total }).map((_, i) => (
                <span key={i} aria-hidden className={`h-1.5 flex-1 rounded-full ${i < answered ? "bg-navy" : i === answered && live ? "bg-ocean/60" : "bg-cream-200"}`} />
              ))}
            </div>
            <p className="mt-2 text-xs text-navy/70">{answered} of {total} main questions answered</p>

            <div ref={logRef} role="log" aria-live="polite" aria-label="Conversation history" dir={dir}
              className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1" style={{ maxHeight: "52vh" }}>
              {view.messages.map((m, i) => (
                <div key={i} className={`flex items-start gap-3 ${m.role === "candidate" ? "flex-row-reverse" : ""}`}>
                  {m.role === "candidate" ? (
                    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ocean-100 text-ocean"><UserRound size={18} /></span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={view.interviewer.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full bg-navy object-cover" />
                  )}
                  <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.role === "candidate" ? "rounded-tr-md border border-ocean-100 bg-ocean-50 text-navy" : "rounded-tl-md bg-cream-200/70 text-navy"}`}>
                    <span className="sr-only">{m.role === "candidate" ? "You: " : "Interviewer: "}</span>
                    {m.text}
                  </div>
                </div>
              ))}
              {submitting && <p role="status" className="pl-12 text-xs text-navy/70">Your interviewer is thinking…</p>}
            </div>
          </div>

          {live && !view.ready_to_finish && q && (
            <form className="card p-4" onSubmit={(e) => { e.preventDefault(); void send(false); }}>
              <label htmlFor="answer" className="sr-only">{micAvailable ? "Your answer (transcript, you can edit it)" : "Your answer"}</label>
              <textarea id="answer" ref={inputRef} rows={4} dir={dir} value={answer} maxLength={MAX}
                disabled={submitting} readOnly={dictation.listening || dictation.busy}
                onChange={(e) => setAnswer(e.target.value)}
                onPaste={(e) => { metrics.current.pasted += e.clipboardData.getData("text").length; metrics.current.pastes += 1; }}
                onKeyDown={(e) => {
                  metrics.current.keys += 1;
                  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) metrics.current.typed += 1;
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); void send(false); }
                }}
                className="w-full resize-none bg-transparent px-1 py-1 text-[15px] text-navy outline-none placeholder:text-navy/45 disabled:opacity-60 read-only:text-navy/80"
                placeholder={dictation.listening ? "Listening…" : micAvailable ? "Speak or type your answer…" : "Type your answer…"} />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
                <p role="status" className="min-w-0 flex-1 text-xs text-navy/70">
                  {dictation.listening && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-danger align-middle" aria-hidden />}
                  {help} <span className="tabular-nums text-navy/70">· {answer.length}/{MAX}</span>
                </p>
                <div className="flex items-center gap-2">
                  {micAvailable && (
                    <button type="button" onClick={toggleMic} disabled={speaker.speaking || submitting || dictation.busy} aria-pressed={dictation.listening}
                      aria-label={dictation.listening ? "Stop recording" : answer ? "Continue answering by voice" : "Start answering by voice"}
                      title={dictation.listening ? "Stop recording" : "Answer by voice"}
                      className={`flex h-11 w-11 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        dictation.listening ? "border-danger bg-danger text-white" : "border-border bg-white text-navy hover:border-navy"}`}>
                      {dictation.listening ? <Square size={16} aria-hidden /> : <Mic size={19} aria-hidden />}
                    </button>
                  )}
                  <button type="submit" disabled={submitting || dictation.busy} aria-label={submitting ? "Sending" : "Send answer"} title="Send answer"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-navy text-cream shadow-card transition hover:bg-navy-600 disabled:cursor-wait disabled:opacity-60">
                    <Send size={18} aria-hidden />
                  </button>
                </div>
              </div>
              {dictation.error && (
                <p role="alert" className="mt-3 rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">{dictation.error}</p>
              )}
              {submitError && (
                <p role="alert" className="mt-3 rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">{submitError}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2 text-sm">
                {voiceMode && speaker.speaking && (
                  <button type="button" onClick={speaker.cancel} className="btn-outline px-3.5 py-1.5">Skip audio</button>
                )}
                {voiceMode && (
                  <button type="button" onClick={() => speaker.speak([q.text])} disabled={speaker.speaking || dictation.listening || !voiceOn}
                    className="btn-outline px-3.5 py-1.5 disabled:opacity-50"><RotateCcw size={15} aria-hidden /> Repeat question</button>
                )}
                {voiceMode && (
                  <button type="button" onClick={() => { speaker.cancel(); setVoiceOn((v) => !v); }} aria-pressed={!voiceOn} className="btn-outline px-3.5 py-1.5">
                    {voiceOn ? <Volume2 size={15} aria-hidden /> : <VolumeX size={15} aria-hidden />}{voiceOn ? "Mute interviewer" : "Unmute interviewer"}
                  </button>
                )}
                {answer && !dictation.listening && (
                  <button type="button" disabled={submitting} onClick={() => { setAnswer(""); setUsedVoice(false); }} className="btn-outline px-3.5 py-1.5">
                    <Eraser size={15} aria-hidden /> {micAvailable ? "Clear and re-record" : "Clear"}
                  </button>
                )}
                <button type="button" disabled={submitting} onClick={() => void send(true)} className="btn-outline px-3.5 py-1.5 disabled:opacity-60">
                  <SkipForward size={15} aria-hidden /> {q.kind === "intro" ? "Skip introduction" : "Skip question"}
                </button>
              </div>
            </form>
          )}

          {live && view.ready_to_finish && (
            <div className="card p-6 text-center">
              <h2 className="font-serif text-2xl">Interview complete</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-navy/75">
                All {total} questions are answered and saved. Generate your report to see your scores, radar chart and study plan.
              </p>
              {finishError && <p role="alert" className="mt-3 text-sm text-danger">{finishError}</p>}
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <button type="button" onClick={finishInterview} disabled={finishing} className="btn-cta disabled:cursor-wait disabled:opacity-60">
                  {finishing ? "Building your report…" : "View my report"}
                </button>
                <Link href="/dashboard" className="btn-outline">Back to dashboard</Link>
              </div>
            </div>
          )}

          {!live && (
            <div className="card p-6 text-center">
              <h2 className="font-serif text-2xl">This interview has ended</h2>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {view.status === "completed" && <Link href={`/interview/${id}/report`} className="btn-cta">View report</Link>}
                <Link href="/interview/new" className="btn-primary">Start a new interview</Link>
              </div>
            </div>
          )}

          {live && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => setConfirmEnd(true)} className="btn-danger-outline py-2">
                <X size={16} aria-hidden /> End Interview
              </button>
              <p className="text-xs text-navy/70">Your answers are saved after each question.</p>
            </div>
          )}
        </section>
      </div>

      <dialog ref={dialogRef} onClose={() => setConfirmEnd(false)} aria-labelledby="end-title"
        className="rounded-card border border-border bg-cream-50 p-6 shadow-lift backdrop:bg-navy/50">
        <h2 id="end-title" className="font-serif text-xl">End this interview?</h2>
        <p className="mt-2 max-w-sm text-sm text-navy/75">Your progress is saved, but you won&apos;t be able to continue this interview.</p>
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" autoFocus onClick={() => setConfirmEnd(false)} className="btn-outline">Keep going</button>
          <button type="button" onClick={endInterview} className="btn-primary">End interview</button>
        </div>
      </dialog>
    </main>
  );
}
