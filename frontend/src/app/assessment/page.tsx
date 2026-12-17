"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertOctagon, Camera, CheckCircle2, Clock, Mic, Send, ShieldAlert, SkipForward, Square, Volume2, VolumeX } from "lucide-react";
import { Logo } from "@/components/Logo";
import { CodeEditor } from "@/components/assessment/CodeEditor";
import { QuestionMaterial } from "@/components/assessment/QuestionMaterial";
import { ApiError, type CodingPayload, type InterviewView } from "@/lib/api";
import { desktop } from "@/lib/desktop";
import { applicant, clearApplicant, loadApplicant, refreshApplicant, type ApplicantSession, type ProctorState } from "@/lib/hiring";
import { useProctoring } from "@/lib/proctor";
import { useDictation, useSpeaker, voiceSupport } from "@/lib/voice";

type Phase = "loading" | "lobby" | "room" | "between" | "done" | "terminated" | "closed";
const MAX = 6000;
const parseUtc = (ts: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(ts) ? ts : `${ts}Z`).getTime();
const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

export default function AssessmentPage() {
  const router = useRouter();
  const [session, setSession] = useState<ApplicantSession | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [view, setView] = useState<InterviewView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [warn, setWarn] = useState<{ count: number; max: number }>({ count: 0, max: 5 });
  const [alert, setAlert] = useState<string | null>(null);
  const [nextKind, setNextKind] = useState<"technical" | "hr" | null>(null);
  const sid = useRef<string>("");
  const sessionRef = useRef<ApplicantSession | null>(null);
  sessionRef.current = session;

  const onState = useCallback((st: ProctorState) => {
    setWarn({ count: st.warning_count, max: st.max_warnings });
    const last = st.messages[st.messages.length - 1];
    if (last) {
      setAlert(`Warning ${last.number} of ${last.of}: ${last.message}`);
      window.setTimeout(() => setAlert(null), 8000);
    }
    if (st.terminated) { setMessage(st.reason ?? "The interview was ended after repeated warnings."); setPhase("terminated"); }
  }, []);

  const proctor = useProctoring({
    record: !!(session?.invitation.require_camera && session.invitation.record_video),
    send: (events) => applicant.events(sessionRef.current!, sid.current, events),
    uploadChunk: (seq, part) => applicant.chunk(sessionRef.current!, sid.current, seq, part),
    uploadIdentity: (photo) => applicant.identity(sessionRef.current!, sid.current, photo),
    onState,
  });

  useEffect(() => {
    const s = loadApplicant();
    if (!s) { router.replace("/join"); return; }
    setSession(s);
    setPhase("lobby");
    // The company may have changed the rules (camera, recording) since this computer was verified.
    applicant.info(s).then((inv) => setSession(refreshApplicant(s, inv))).catch((e) => {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setError(e.message);
    });
  }, [router]);

  // Termination or the end: stop the camera, unlock the window and forget the sign-in.
  useEffect(() => {
    if (phase === "terminated" || phase === "done" || phase === "closed") {
      void proctor.end();
      if (phase !== "closed") clearApplicant();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  async function startInterview(kind?: "technical" | "hr") {
    if (!session) return;
    setBusy(true); setError(null);
    try {
      if (session.invitation.require_camera && !(await proctor.startCamera())) return;
      const v = await applicant.start(session, kind);
      sid.current = v.id;
      setView(v);
      if (v.hiring) setWarn({ count: v.hiring.warning_count, max: v.hiring.max_warnings });
      await proctor.begin(); // window and paste checks always; camera checks when the company requires the camera
      setPhase("room");
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        clearApplicant();
        setMessage(e.message || "Please verify your invitation again.");
        setPhase("closed");
      } else setError(e instanceof ApiError ? e.message : "The interview couldn't start. Please try again.");
    } finally { setBusy(false); }
  }

  if (phase === "loading" || !session) return <p className="p-8 text-sm text-navy/70">Loading…</p>;

  const inv = session.invitation;
  const shell = (body: React.ReactNode) => (
    <div className="min-h-screen">
      <header className="bg-navy text-cream">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <Logo variant="compact" tone="dark" />
          <span className="text-sm text-cream/85">{inv.company} · {inv.position}</span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">{body}</main>
    </div>
  );

  if (phase === "lobby") {
    const isDesktop = !!desktop();
    return shell(
      <div className="space-y-6">
        <div>
          <h1 className="font-serif text-3xl">Before you start, {session.applicant_name.split(" ")[0]}</h1>
          <p className="mt-2 text-sm text-navy/75">{inv.require_camera ? "Check your camera, read the rules, then start when you're ready." : "Read the rules, then start when you're ready."} The interviewer will guide you.</p>
        </div>
        {inv.require_camera && (
          <div className="card grid gap-5 p-5 sm:grid-cols-[280px_1fr]">
            <div className="overflow-hidden rounded-control bg-navy">
              <video ref={proctor.attach} muted playsInline className="aspect-[4/3] w-full -scale-x-100 object-cover" />
            </div>
            <div className="space-y-3 text-sm">
              {proctor.camera !== "on" && (
                <button type="button" className="btn-outline" onClick={() => void proctor.startCamera()} disabled={proctor.camera === "starting"}>
                  <Camera size={16} aria-hidden /> {proctor.camera === "starting" ? "Starting camera…" : "Test my camera"}
                </button>
              )}
              {proctor.cameraError && <p role="alert" className="text-danger">{proctor.cameraError}</p>}
              <ul className="space-y-1.5">
                <Check ok={proctor.camera === "on"} label="Camera and microphone working" />
                <Check ok={proctor.faceSupport !== false} label={proctor.faceSupport === false ? "Face checks unavailable on this computer (other checks still run)" : "Face checks ready"} />
                <Check ok={isDesktop} label={isDesktop ? "Secure desktop app" : "Running in a browser (development only)"} />
              </ul>
            </div>
          </div>
        )}
        <div className="card space-y-2 p-5 text-sm">
          <h2 className="flex items-center gap-2 font-semibold"><ShieldAlert size={16} aria-hidden /> Interview rules</h2>
          <ul className="list-disc space-y-1 pl-5 text-navy/80">
            <li>{inv.require_camera ? "Stay alone, in front of the camera, with your face clearly visible." : "Take the interview alone and answer on your own."}</li>
            <li>Don&apos;t leave the interview window. It opens full screen and is hidden from screen sharing.</li>
            <li>Don&apos;t open other windows or tabs. Windows that appear on your screen during the interview are detected, and their titles are shown to the company.</li>
            <li>Pasting is blocked; type or speak your own answers. Written answers are checked for AI-generated text.</li>
            <li>Each problem shows a warning right away. After {warn.max} warnings the interview ends immediately.</li>
            {inv.require_camera && inv.record_video && <li>Your camera is recorded. The company only keeps the recording if it needs a person to review your interview.</li>}
            {inv.kinds === "both" && <li>You have a technical and an HR interview{inv.completed_kinds.includes("technical") ? "; the technical one is done" : ""}.</li>}
          </ul>
        </div>
        {error && <p role="alert" className="rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
        <button type="button" disabled={busy || (inv.require_camera && proctor.camera !== "on")} onClick={() => void startInterview()} className="btn-cta disabled:opacity-50">
          {busy ? "Starting…" : "Start interview"}
        </button>
      </div>
    );
  }

  if (phase === "between") {
    return shell(
      <div className="card p-8 text-center">
        <CheckCircle2 size={40} className="mx-auto text-success" aria-hidden />
        <h1 className="mt-3 font-serif text-2xl">Technical interview submitted</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-navy/75">{message ?? "Your HR interview is next."}</p>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        <button type="button" disabled={busy} className="btn-cta mt-5" onClick={() => void startInterview(nextKind ?? undefined)}>
          {busy ? "Starting…" : `Start the ${nextKind === "hr" ? "HR" : "next"} interview`}
        </button>
      </div>
    );
  }

  if (phase === "done" || phase === "terminated" || phase === "closed") {
    const bad = phase === "terminated";
    return shell(
      <div className="card p-8 text-center">
        {bad ? <AlertOctagon size={40} className="mx-auto text-danger" aria-hidden /> : <CheckCircle2 size={40} className="mx-auto text-success" aria-hidden />}
        <h1 className="mt-3 font-serif text-2xl">{bad ? "The interview was ended" : phase === "done" ? "Thank you, you're all done" : "Interview closed"}</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-navy/75">
          {message ?? (phase === "done" ? `Your answers were submitted to ${inv.company}. They will contact you about the next steps.` : "")}
        </p>
        {bad && <p className="mx-auto mt-2 max-w-md text-xs text-navy/70">Your answers so far were submitted with the warnings recorded. Contact the company if you believe this was a mistake.</p>}
        <div className="mt-5 flex justify-center gap-3">
          {phase === "closed" && <Link href="/join" className="btn-primary">Enter my code again</Link>}
          <Link href="/login" className="btn-outline">Close</Link>
        </div>
      </div>
    );
  }

  return view && <Room view={view} setView={setView} session={session} proctor={proctor} warn={warn} alert={alert}
    onSubmitted={(r) => {
      if (r.next_kind && inv.kinds === "both") { setNextKind(r.next_kind); setMessage("Take a short breath. Your HR interview starts as soon as you are ready."); setPhase("between"); void proctor.end(); }
      else { setMessage(r.message); setPhase("done"); }
    }}
    onClosed={(msg) => { setMessage(msg); setPhase("closed"); }}
    onTerminated={(msg) => { setMessage(msg); setPhase("terminated"); }} />;
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return <li className="flex items-center gap-2"><span className={`inline-block h-2.5 w-2.5 rounded-full ${ok ? "bg-success" : "bg-sand-dark"}`} aria-hidden />{label}</li>;
}

function Room({ view, setView, session, proctor, warn, alert, onSubmitted, onClosed, onTerminated }: {
  view: InterviewView; setView: (v: InterviewView) => void; session: ApplicantSession;
  proctor: ReturnType<typeof useProctoring>; warn: { count: number; max: number }; alert: string | null;
  onSubmitted: (r: { next_kind: "technical" | "hr" | null; message: string }) => void;
  onClosed: (msg: string) => void; onTerminated: (msg: string) => void;
}) {
  const [answer, setAnswer] = useState("");
  const [code, setCode] = useState("");
  const [usedVoice, setUsedVoice] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceOn, setVoiceOn] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [confirmLeave, setConfirmLeave] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const spoken = useRef(0);
  const m = useRef({ keystrokes: 0, typed: 0, pastes: 0, focus: 0, start: Date.now(), voiceMs: 0, voiceFrom: 0 });
  const answerRef = useRef("");
  answerRef.current = answer;
  const submitting = useRef(false);

  const lang = view.language;
  const q = view.current_question;
  const speaker = useSpeaker(lang, view.interviewer.voice_gender);
  const dictation = useDictation(lang, (t) => { setAnswer(t); setUsedVoice(true); }, (blob, l) => applicant.transcribe(session, blob, l));
  const canSpeak = voiceSupport().stt;

  // Per-question delivery metrics and starter code.
  useEffect(() => {
    m.current = { keystrokes: 0, typed: 0, pastes: 0, focus: 0, start: Date.now(), voiceMs: 0, voiceFrom: 0 };
    setCode(q?.qtype === "coding" ? ((q.payload as CodingPayload | null)?.starter_code ?? "") : "");
  }, [q?.id, q?.qtype, q?.payload]);
  useEffect(() => {
    if (dictation.listening) m.current.voiceFrom = Date.now();
    else if (m.current.voiceFrom) { m.current.voiceMs += Date.now() - m.current.voiceFrom; m.current.voiceFrom = 0; }
  }, [dictation.listening]);
  useEffect(() => {
    const onBlur = () => { m.current.focus += 1; };
    window.addEventListener("blur", onBlur);
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    const leave = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", leave);
    return () => { window.removeEventListener("blur", onBlur); window.clearInterval(t); window.removeEventListener("beforeunload", leave); };
  }, []);

  // The interviewer reads out new messages.
  useEffect(() => {
    const fresh = view.messages.slice(spoken.current).filter((x) => x.role === "interviewer").map((x) => x.text);
    spoken.current = view.messages.length;
    if (voiceOn && fresh.length) speaker.speak(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.messages.length]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [view.messages.length, sending]);

  const elapsed = Math.floor((now - parseUtc(view.started_at)) / 1000);
  const total = (view.duration_min ?? 45) * 60;
  const left = total - elapsed;

  const submitAll = useCallback(async () => {
    if (submitting.current) return;
    submitting.current = true;
    setSending(true); setError(null);
    speaker.cancel();
    try {
      await proctor.end(); // upload the last recording parts before the report decides whether to keep it
      onSubmitted(await applicant.finish(session, view.id));
    } catch (e) {
      submitting.current = false;
      if (e instanceof ApiError && e.status === 409 && /ended|terminated/i.test(e.message)) onTerminated(e.message);
      else setError(e instanceof ApiError ? e.message : "Couldn't submit. Check your connection and try again.");
    } finally { setSending(false); }
  }, [onSubmitted, onTerminated, proctor, session, speaker, view.id]);

  // Time is up: submit what has been answered (unanswered questions count as skipped).
  useEffect(() => { if (left <= 0 && !submitting.current) void submitAll(); }, [left, submitAll]);

  async function send(skipped: boolean) {
    if (!q || sending) return;
    if (dictation.listening || dictation.busy) { await dictation.stop(); await new Promise((r) => setTimeout(r, 350)); }
    speaker.cancel();
    const text = answerRef.current.trim();
    const isCoding = q.qtype === "coding";
    if (!skipped && !text && !(isCoding && code.trim())) return setError(isCoding ? "Write your code (and a short explanation) or skip." : "Say or type your answer, or skip.");
    setSending(true); setError(null);
    const mm = m.current;
    try {
      await applicant.answer(session, view.id, {
        text: skipped ? "" : text, skipped, source: usedVoice ? "voice" : "text",
        ...(isCoding && !skipped ? { code, code_language: (q.payload as CodingPayload | null)?.language ?? undefined } : {}),
        metrics: {
          duration_s: Math.round(usedVoice ? mm.voiceMs / 1000 : (Date.now() - mm.start) / 1000),
          keystrokes: mm.keystrokes, typed_chars: mm.typed, pasted_chars: 0, paste_events: mm.pastes, focus_losses: mm.focus,
        },
      });
      setAnswer(""); setUsedVoice(false); dictation.clearError();
      setView(await applicant.interview(session, view.id));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const v = await applicant.interview(session, view.id).catch(() => null);
        if (v?.hiring?.terminated_reason) return onTerminated(v.hiring.terminated_reason);
      }
      setError(e instanceof ApiError ? e.message : "Couldn't send. Your answer is still here; try again.");
    } finally { setSending(false); }
  }

  function onKey(e: React.KeyboardEvent) {
    m.current.keystrokes += 1;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) m.current.typed += 1;
  }
  function pasteAttempt(chars: number) {
    m.current.pastes += 1;
    proctor.report("paste", { chars });
  }

  async function leave() {
    setConfirmLeave(false);
    await proctor.end();
    await applicant.leave(session, view.id).catch(() => undefined);
    onClosed("You left the interview. Your answers so far were submitted.");
  }

  const dir = lang === "ar" ? "rtl" : "ltr";
  const pctDone = Math.round((view.progress.answered_main / Math.max(1, view.progress.total_main)) * 100);
  const h = view.hiring;

  return (
    <div className="flex min-h-screen flex-col">
      {alert && (
        <div role="alert" className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-danger px-4 py-3 text-sm font-semibold text-white shadow-lg">
          <ShieldAlert size={18} aria-hidden /> {alert}
        </div>
      )}
      <header className="bg-navy text-cream">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <Logo variant="compact" tone="dark" />
            <span className="hidden text-sm text-cream/85 sm:inline">{h?.company} · {h?.position_title} · {h?.interview_kind === "hr" ? "HR interview" : "Technical interview"}</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${warn.count === 0 ? "bg-cream/15" : warn.count >= warn.max - 1 ? "bg-danger" : "bg-sand text-navy"}`}>
              Warnings {warn.count} / {warn.max}
            </span>
            <span className={`inline-flex items-center gap-1.5 tabular-nums ${left < 300 ? "text-sand" : "text-cream/85"}`}><Clock size={16} aria-hidden /> {mmss(left)} left</span>
            <button type="button" onClick={() => setConfirmLeave(true)} className="rounded-control border border-cream/50 px-3 py-1.5 hover:bg-cream hover:text-navy">Leave</button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-5 py-6 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-4">
          <div className="card overflow-hidden">
            <video ref={proctor.attach} muted playsInline aria-label="Your camera" className="aspect-[4/3] w-full -scale-x-100 bg-navy object-cover" />
            <p className="px-3 py-2 text-xs text-navy/70">{proctor.camera === "on" ? "Camera on · keep your face in view" : "Camera off"}</p>
          </div>
          <div className="card p-4 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={view.interviewer.avatar_url} alt="" width={72} height={72} className={`mx-auto h-16 w-16 rounded-full ${speaker.speaking ? "ring-4 ring-sand" : ""}`} />
            <p className="mt-2 text-sm font-medium">{view.interviewer.role_title}</p>
            <button type="button" onClick={() => { speaker.cancel(); setVoiceOn((v) => !v); }} className="mt-2 inline-flex items-center gap-1 text-xs underline">
              {voiceOn ? <Volume2 size={12} aria-hidden /> : <VolumeX size={12} aria-hidden />} {voiceOn ? "Mute interviewer" : "Unmute interviewer"}
            </button>
          </div>
          <div className="card p-4 text-sm">
            <div className="h-2 overflow-hidden rounded-full bg-cream-200" role="progressbar" aria-valuemin={0} aria-valuemax={view.progress.total_main}
              aria-valuenow={view.progress.answered_main} aria-label="Interview progress">
              <div className="h-full bg-slate-blue" style={{ width: `${pctDone}%` }} />
            </div>
            <p className="mt-2 text-xs text-navy/70">{view.progress.answered_main} of {view.progress.total_main} questions answered</p>
          </div>
          {view.demo_mode && <p className="rounded-control border border-sand-dark/60 bg-sand/40 p-3 text-xs">Demo mode: no AI is configured on the server.</p>}
        </aside>

        <section className="flex min-w-0 flex-col gap-4" aria-label="Interview">
          {q && !view.ready_to_finish && q.qtype && q.qtype !== "verbal" && <QuestionMaterial q={q} />}
          <div ref={logRef} role="log" aria-live="polite" aria-label="Conversation" dir={dir}
            className="card space-y-3 overflow-y-auto p-4" style={{ maxHeight: q?.qtype === "coding" ? "24vh" : "42vh" }}>
            {view.messages.map((x, i) => (
              <div key={i} className={`flex ${x.role === "candidate" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-card px-4 py-2.5 text-sm ${x.role === "candidate" ? "bg-sand/50" : "bg-navy text-cream"}`}>{x.text}</div>
              </div>
            ))}
            {sending && <p role="status" className="text-xs text-navy/70">The interviewer is reviewing your answer…</p>}
          </div>

          {q && !view.ready_to_finish && (
            <form onSubmit={(e) => { e.preventDefault(); void send(false); }} className="space-y-3">
              {q.qtype === "coding" && (
                <CodeEditor value={code} onChange={setCode} language={(q.payload as CodingPayload | null)?.language ?? "code"}
                  onKey={onKey} onPasteAttempt={pasteAttempt} disabled={sending} />
              )}
              {canSpeak && (
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => { if (dictation.listening) void dictation.stop(); else { speaker.cancel(); dictation.start(answerRef.current); } }}
                    disabled={sending || dictation.busy} aria-pressed={dictation.listening}
                    className={`inline-flex items-center gap-2 rounded-control px-4 py-2 text-sm font-semibold ${dictation.listening ? "bg-danger text-white" : "bg-sand text-navy hover:bg-sand-dark"}`}>
                    {dictation.listening ? <><Square size={14} aria-hidden /> Stop</> : <><Mic size={14} aria-hidden /> {q.qtype === "coding" ? "Explain out loud" : "Answer out loud"}</>}
                  </button>
                  <span role="status" className="text-xs text-navy/70">{dictation.busy ? "Transcribing…" : dictation.listening ? "Recording your answer…" : ""}</span>
                </div>
              )}
              <textarea rows={q.qtype === "coding" ? 3 : 5} dir={dir} value={answer} maxLength={MAX} disabled={sending}
                readOnly={dictation.listening || dictation.busy} aria-label={q.qtype === "coding" ? "Explain your approach" : "Your answer"}
                onChange={(e) => setAnswer(e.target.value)} onKeyDown={onKey}
                onPaste={(e) => { e.preventDefault(); pasteAttempt(e.clipboardData.getData("text").length); }}
                onDrop={(e) => e.preventDefault()}
                placeholder={q.qtype === "coding" ? "Briefly explain your approach and its time complexity." : "Type your answer, or answer out loud."}
                className="w-full rounded-control border border-border bg-white px-3 py-2.5 text-sm outline-none focus:border-slate-blue focus:ring-2 focus:ring-soft-blue/50 read-only:bg-cream" />
              {dictation.error && <p role="alert" className="text-sm text-danger">{dictation.error}</p>}
              {error && <p role="alert" className="rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={sending || dictation.busy} className="btn-primary disabled:opacity-60"><Send size={16} aria-hidden /> {sending ? "Sending…" : "Send answer"}</button>
                <button type="button" disabled={sending} onClick={() => void send(true)} className="btn-outline"><SkipForward size={16} aria-hidden /> {q.kind === "intro" ? "Skip introduction" : "Skip"}</button>
              </div>
            </form>
          )}

          {view.ready_to_finish && (
            <div className="card p-6 text-center">
              <h2 className="font-serif text-xl">All questions answered</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-navy/75">Submit your interview to {h?.company}. You can&apos;t change your answers afterwards.</p>
              {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
              <button type="button" onClick={() => void submitAll()} disabled={sending} className="btn-cta mt-4">{sending ? "Submitting…" : "Submit interview"}</button>
            </div>
          )}
        </section>
      </main>

      {confirmLeave && (
        <div role="dialog" aria-modal="true" aria-labelledby="leave-title" className="fixed inset-0 z-40 flex items-center justify-center bg-navy/50 p-4">
          <div className="card max-w-sm p-6">
            <h2 id="leave-title" className="font-serif text-xl">Leave the interview?</h2>
            <p className="mt-2 text-sm text-navy/75">Your answers so far are submitted and you can&apos;t come back to this interview.</p>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" autoFocus className="btn-outline" onClick={() => setConfirmLeave(false)}>Stay</button>
              <button type="button" className="btn-primary" onClick={() => void leave()}>Leave</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
