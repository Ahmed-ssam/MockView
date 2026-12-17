"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Film, Star, Trash2, X } from "lucide-react";
import { Badge, CompanyShell, ErrorNote, Loading, Meter, useCompanyToken } from "@/components/hiring/ui";
import { StyleSection } from "@/components/report/StyleSection";
import { ApiError, type ReportQuestion } from "@/lib/api";
import { org, pct, STATUS_LABEL, when, type Applicant, type ApplicantDetail, type ApplicantInterview } from "@/lib/hiring";

const EVENT_LABEL: Record<string, string> = {
  no_face: "No face in view", multiple_faces: "Another person in view", looking_away: "Looking away", camera_blocked: "Camera covered or dark",
  camera_stopped: "Camera turned off", window_blur: "Left the interview window", tab_hidden: "Switched to another tab or window",
  window_opened: "Another window opened", new_tab: "Tried to open a new tab or window", fullscreen_exit: "Left full screen",
  paste: "Tried to paste", devtools: "Developer tools opened", virtual_camera: "Virtual camera", screen_share: "Screen sharing",
  multiple_displays: "More than one screen", copy: "Copied text", shortcut: "Blocked shortcut", face_ok: "Face back in view",
  camera_started: "Camera started", other: "Other",
};
const WINDOW_KINDS = new Set(["window_blur", "tab_hidden", "window_opened", "new_tab"]);
/** What was opened, as the app recorded it: a window title, or where a blocked link led. */
const opened = (d: Record<string, unknown> | undefined) => {
  const title = typeof d?.title === "string" ? d.title : typeof d?.target === "string" ? d.target : "";
  const others = typeof d?.others === "string" && d.others ? ` (also: ${d.others})` : "";
  return title ? `\u201c${title}\u201d${others}` : "";
};

export default function ApplicantPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { token, get } = useCompanyToken();
  const [d, setD] = useState<ApplicantDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  const load = useCallback(async (t: string) => {
    try {
      const x = await org.applicant(id, t);
      setD(x); setNote(x.applicant.decision_note ?? "");
      const snap = x.identity.find((i) => i.has_snapshot);
      if (snap) org.snapshot(snap.invitation_id, t).then((b) => setPhoto(URL.createObjectURL(b))).catch(() => undefined);
    } catch (e) { setError(e instanceof ApiError ? (e.status === 404 ? "This applicant doesn't exist." : e.message) : "Couldn't load the applicant."); }
  }, [id]);
  useEffect(() => { if (token) void load(token); }, [token, load]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  async function decide(decision: Applicant["decision"]) {
    setBusy(true);
    try { const a = await org.decide(id, decision, note.trim() || null, await get()); setD((p) => p && { ...p, applicant: { ...p.applicant, ...a } }); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't save the decision."); }
    finally { setBusy(false); }
  }

  if (!d) return <CompanyShell back={{ href: "/company", label: "Positions" }}><ErrorNote>{error}</ErrorNote>{!error && <Loading />}</CompanyShell>;
  const a = d.applicant;

  return (
    <CompanyShell back={{ href: `/company/positions/${a.position_id}?tab=dashboard`, label: "Position dashboard" }} title={a.full_name}
      actions={<>
        <Badge tone={a.status === "completed" ? "good" : a.status === "needs_review" ? "warn" : "neutral"}>{STATUS_LABEL[a.status] ?? a.status}</Badge>
        {a.decision && <Badge tone={a.decision === "rejected" ? "bad" : "info"}>{a.decision}</Badge>}
      </>}>
      <ErrorNote>{error}</ErrorNote>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <section className="card grid gap-4 p-5 sm:grid-cols-4">
            <Meter label="Answer accuracy" value={d.combined.accuracy} />
            <Meter label="Cheating suspicion" value={d.combined.suspicion} invert />
            <Meter label="Response style" value={d.combined.style} />
            <div><p className="text-xs text-navy/75">Overall fit</p><p className="font-serif text-2xl">{pct(d.combined.fit)}</p></div>
          </section>
          {a.flags.length > 0 && (
            <div className="rounded-control border border-danger/40 bg-danger/5 p-4 text-sm">
              <p className="flex items-center gap-2 font-medium text-danger"><AlertTriangle size={16} aria-hidden /> Identity and integrity flags</p>
              <ul className="mt-1 list-disc pl-5">{a.flags.map((f, i) => <li key={i}>{f}</li>)}</ul>
            </div>
          )}
          {d.interviews.length === 0 && <p className="card p-6 text-sm text-navy/70">No interview yet.</p>}
          {d.interviews.map((iv) => <InterviewBlock key={iv.session_id} iv={iv} getToken={get} />)}
        </div>

        <aside className="space-y-4">
          <section className="card space-y-2 p-5 text-sm">
            {photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={photo} alt={`Identity photo of ${a.full_name}`} className="w-full rounded-control" />
              : <p className="text-xs text-navy/70">No identity photo yet.</p>}
            {d.identity.map((i) => <p key={i.invitation_id} className="text-xs text-navy/70">Verified as &quot;{i.verified_name ?? "—"}&quot; {when(i.verified_at)}</p>)}
            <p><a href={`mailto:${a.email}`} className="underline">{a.email}</a></p>
            {a.phone && <p>{a.phone}</p>}
            {a.cv_url && <p><a href={a.cv_url} target="_blank" rel="noreferrer noopener" className="underline">Open CV</a></p>}
            <label className="inline-block cursor-pointer text-xs underline">
              {a.has_cv_text ? "Replace CV (PDF)" : "Upload CV (PDF)"}
              <input type="file" accept="application/pdf" className="sr-only" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = "";
                if (!f) return;
                try { await org.uploadCv(id, f, await get()); await load(await get()); } catch (er) { setError(er instanceof ApiError ? er.message : "Upload failed."); }
              }} />
            </label>
          </section>
          {Object.keys(a.extra).length > 0 && (
            <section className="card p-5 text-sm">
              <h2 className="font-semibold">Form answers</h2>
              <dl className="mt-2 space-y-2">
                {Object.entries(a.extra).map(([k, v]) => <div key={k}><dt className="text-xs text-navy/70">{k}</dt><dd className="whitespace-pre-wrap">{v || "—"}</dd></div>)}
              </dl>
            </section>
          )}
          <section className="card space-y-3 p-5">
            <h2 className="font-semibold">Decision</h2>
            <textarea rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Notes for your team (optional)"
              className="w-full rounded-control border border-border bg-white px-3 py-2 text-sm" aria-label="Decision note" />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} className="btn-primary" onClick={() => decide("accepted")}><Check size={14} aria-hidden /> Accept</button>
              <button type="button" disabled={busy} className="btn-outline" onClick={() => decide("shortlisted")}><Star size={14} aria-hidden /> Shortlist</button>
              <button type="button" disabled={busy} className="btn-outline text-danger" onClick={() => decide("rejected")}><X size={14} aria-hidden /> Reject</button>
              {a.decision && <button type="button" disabled={busy} className="text-xs underline" onClick={() => decide(null)}>Clear</button>}
            </div>
          </section>
          <button type="button" className="inline-flex items-center gap-1 text-xs text-danger underline" onClick={async () => {
            if (!confirm(`Delete ${a.full_name} and all their interviews, recordings and photos? This can't be undone.`)) return;
            try { await org.deleteApplicant(id, await get()); router.push(`/company/positions/${a.position_id}?tab=applicants`); } catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't delete."); }
          }}><Trash2 size={12} aria-hidden /> Delete applicant and their data</button>
        </aside>
      </div>
    </CompanyShell>
  );
}

function InterviewBlock({ iv, getToken }: { iv: ApplicantInterview; getToken: () => Promise<string> }) {
  const [video, setVideo] = useState<string | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(false);
  const [vErr, setVErr] = useState<string | null>(null);
  useEffect(() => () => { if (video) URL.revokeObjectURL(video); }, [video]);
  const r = iv.report;
  const integ = r?.integrity;
  const counted = iv.events.filter((e) => e.counted);
  const windows = iv.events.filter((e) => WINDOW_KINDS.has(e.kind));

  return (
    <section className="card space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-serif text-xl">{iv.kind === "technical" ? "Technical interview" : "HR interview"}</h2>
          <p className="text-xs text-navy/70">{when(iv.started_at)} · {iv.status}{iv.terminated_reason ? ` · ${iv.terminated_reason}` : ""}</p>
        </div>
        <Badge tone={iv.warnings >= 3 ? "bad" : iv.warnings ? "warn" : "good"}>{iv.warnings} warning{iv.warnings === 1 ? "" : "s"}</Badge>
      </div>
      {!r ? <p className="text-sm text-navy/70">No report yet.</p> : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Meter label="Answer accuracy" value={r.accuracy_pct ?? r.overall_score} />
            <Meter label="Cheating suspicion" value={integ?.overall} invert />
            <Meter label="Response style" value={r.style_pct} />
          </div>
          {integ && (
            <div className="grid gap-3 rounded-control bg-cream p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="font-medium">Suspicion breakdown</p>
                <p className="mt-1 text-xs">Camera and window: <strong>{pct(integ.camera)}</strong> · Written answers (AI-generated or pasted): <strong>{pct(integ.text)}</strong>
                  {integ.detail?.manipulation_risk != null && <> · Instructions to the AI grader: <strong>{pct(integ.detail.manipulation_risk)}</strong></>}</p>
                {integ.detail?.note && <p className="mt-1 text-xs text-navy/70">{integ.detail.note}</p>}
              </div>
              <div>
                <p className="font-medium">What was detected</p>
                <ul className="mt-1 text-xs">
                  {Object.entries(integ.detail?.events_by_kind ?? {}).map(([k, n]) => <li key={k}>{EVENT_LABEL[k] ?? k}: {n}</li>)}
                  {Object.keys(integ.detail?.events_by_kind ?? {}).length === 0 && <li>Nothing</li>}
                </ul>
              </div>
            </div>
          )}
        </>
      )}

      {iv.recording && (
        <div className="rounded-control border border-border p-4 text-sm">
          <p className="flex items-center gap-2 font-medium"><Film size={16} aria-hidden /> Camera recording</p>
          {iv.recording.available ? (
            <>
              <p className="mt-1 text-xs text-navy/70">{iv.recording.reason ?? "Kept for human review."} Deleted automatically {when(iv.recording.expires_at)}.</p>
              {video ? <video src={video} controls className="mt-3 w-full rounded-control bg-navy" />
                : <button type="button" disabled={loadingVideo} className="btn-outline mt-3" onClick={async () => {
                    setLoadingVideo(true); setVErr(null);
                    try { setVideo(URL.createObjectURL(await org.recording(iv.session_id, await getToken()))); }
                    catch (e) { setVErr(e instanceof ApiError ? e.message : "Couldn't load the recording."); }
                    finally { setLoadingVideo(false); }
                  }}>{loadingVideo ? "Loading…" : "Watch recording"}</button>}
              {vErr && <p role="alert" className="mt-2 text-xs text-danger">{vErr}</p>}
            </>
          ) : <p className="mt-1 text-xs text-navy/70">Not kept: {iv.recording.status === "deleted" ? "the scores didn't call for human review, so it was deleted." : iv.recording.status}</p>}
        </div>
      )}

      {(integ?.detail?.manipulation?.length ?? 0) > 0 && (
        <div className="rounded-control border border-danger/40 bg-danger/5 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium text-danger">
            <AlertTriangle size={16} aria-hidden /> Attempts to instruct the AI grader ({integ?.detail?.manipulation_attempts})
          </p>
          <p className="mt-1 text-xs text-navy/75">
            These answers contained text addressed to the AI that scores the interview, for example asking it to ignore its
            rules or to give full marks. Known wordings were removed before grading; new wordings the AI grader noticed
            itself were graded again and the lower score was kept. Either way the attempt did not raise any score.
            Read the full answer below before deciding: a security candidate may quote such text on purpose.
          </p>
          <ul className="mt-2 space-y-2 text-xs">
            {integ?.detail?.manipulation?.map((m, i) => (
              <li key={i}>
                <span className="font-semibold">{m.where}</span>
                {m.excerpts.map((x, j) => <q key={j} className="mt-0.5 block break-words text-navy/80">{x}</q>)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {windows.length > 0 && (
        <div className="rounded-control border border-border p-4 text-sm">
          <p className="flex items-center gap-2 font-medium"><AlertTriangle size={16} aria-hidden /> Other windows and tabs ({windows.length})</p>
          <p className="mt-1 text-xs text-navy/70">
            Each time the applicant left the interview, another window appeared on their screen, or a link tried to open a new tab.
            Events seconds apart are usually one incident and count as one warning.
          </p>
          <ol className="mt-2 space-y-1 text-xs">
            {windows.map((e, i) => (
              <li key={i}>
                <span className="tabular-nums text-navy/70">{when(e.at)}</span> · {EVENT_LABEL[e.kind] ?? e.kind}
                {opened(e.detail) && <> · <span className="break-words">{opened(e.detail)}</span></>}
                {e.counted && <span className="ml-1 text-danger">(warning)</span>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {counted.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Warnings timeline ({counted.length})</summary>
          <ol className="mt-2 space-y-1 text-xs">
            {counted.map((e, i) => (
              <li key={i}>
                <span className="tabular-nums text-navy/70">{when(e.at)}</span> · {EVENT_LABEL[e.kind] ?? e.kind}
                {opened(e.detail) && <> · {opened(e.detail)}</>}
              </li>
            ))}
          </ol>
        </details>
      )}

      {r?.style_breakdown && <StyleSection pctValue={r.style_pct ?? null} breakdown={r.style_breakdown} />}

      {r && (
        <details className="text-sm" open={r.questions.length <= 4}>
          <summary className="cursor-pointer font-medium">Questions and answers ({r.questions.length})</summary>
          <ol className="mt-3 space-y-4">
            {r.questions.map((q) => <QA key={q.id} q={q} />)}
          </ol>
        </details>
      )}
    </section>
  );
}

function QA({ q }: { q: ReportQuestion }) {
  const one = (x: Omit<ReportQuestion, "position" | "category" | "followup">, follow = false) => (
    <div className={follow ? "mt-3 border-l-2 border-border pl-3" : ""}>
      <div className="flex flex-wrap items-center gap-2">
        {follow && <Badge>Follow-up</Badge>}
        {x.qtype === "coding" && <Badge tone="info">Live coding</Badge>}
        {x.qtype === "scenario" && <Badge tone="info">Scenario</Badge>}
        <span className="text-xs font-semibold tabular-nums">{x.skipped ? "Skipped" : `${Math.round(x.score)}/100`}</span>
        {x.ai_text_likelihood !== null && x.ai_text_likelihood !== undefined && x.ai_text_likelihood >= 50 && (
          <Badge tone="bad">Looks AI-written ({Math.round(x.ai_text_likelihood)}%)</Badge>
        )}
        {x.source === "voice" && <Badge>Spoken</Badge>}
      </div>
      <p className="mt-1 font-medium">{x.question}</p>
      {x.answer && <p className="mt-1 whitespace-pre-wrap text-navy/80">{x.answer}</p>}
      {x.code && <pre className="mt-2 max-h-72 overflow-auto rounded-control bg-navy p-3 text-xs text-cream"><code>{x.code}</code></pre>}
      {x.code_review && (
        <p className="mt-1 text-xs text-navy/70">
          Hidden tests passed (traced by the AI): {x.code_review.tests_passed}/{x.code_review.tests_total} · Complexity {x.code_review.time_complexity || "—"} · Code quality {x.code_review.quality}/100
          {x.code_review.issues.length > 0 && <> · Issues: {x.code_review.issues.join("; ")}</>}
        </p>
      )}
      {x.explanation && <p className="mt-1 text-xs text-navy/70">{x.explanation}</p>}
    </div>
  );
  return <li className="rounded-control border border-border p-3">{one(q)}{q.followup && one(q.followup, true)}</li>;
}
