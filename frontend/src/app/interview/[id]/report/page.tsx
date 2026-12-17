"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from "recharts";
import {
  Award, BarChart3, BookOpen, CalendarDays, CircleAlert, CircleCheck, CircleX, Download, Layers, LayoutList, Lightbulb, ListChecks, Mic, Printer, Scale, SlidersHorizontal,
} from "lucide-react";
import { api, ApiError, type Report } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import { PageHeader } from "@/components/shell/PageHeader";
import { StyleSection } from "@/components/report/StyleSection";

type Tab = "overview" | "questions" | "strengths" | "recommendations" | "plan";
const TABS: { key: Tab; label: string; icon: typeof Layers }[] = [
  { key: "overview", label: "Overview", icon: LayoutList },
  { key: "questions", label: "Question Analysis", icon: ListChecks },
  { key: "strengths", label: "Strengths & Weaknesses", icon: Scale },
  { key: "recommendations", label: "Recommendations", icon: Lightbulb },
  { key: "plan", label: "Learning Plan", icon: BookOpen },
];
const PRIORITY: Record<string, string> = { high: "bg-danger/10 text-danger", medium: "bg-sand-100 text-navy", recommended: "bg-ocean-100 text-navy" };

/** Colour of a 0-100 score: green when strong, gold in the middle, red when weak. */
const tone = (n: number) => (n >= 70 ? "text-success" : n >= 50 ? "text-sand-ink" : "text-danger");
const ScoreIcon = ({ n, size = 18 }: { n: number; size?: number }) =>
  n >= 70 ? <CircleCheck size={size} className="text-success" aria-hidden /> : n >= 50 ? <CircleAlert size={size} className="text-sand-dark" aria-hidden /> : <CircleX size={size} className="text-danger" aria-hidden />;

const List = ({ items, icon }: { items: string[]; icon?: React.ReactNode }) => items.length ? (
  <ul className="space-y-1.5 text-sm text-navy/85">{items.map((x, i) => (
    <li key={i} className="flex gap-2">{icon ?? <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-navy/50" />}<span>{x}</span></li>
  ))}</ul>
) : null;

/** Radar axis label, wrapped onto short lines so long skill names stay inside the chart. */
function RadarTick({ x, y, cy, payload, textAnchor }: { x?: number; y?: number; cy?: number; payload?: { value: string }; textAnchor?: "start" | "middle" | "end" }) {
  const words = String(payload?.value ?? "").split(" ");
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last && (last + " " + w).length <= 14) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w);
  }
  const lift = (y ?? 0) < (cy ?? 0) ? -(lines.length - 1) * 13 : 0;
  return (
    <text x={x} y={(y ?? 0) + lift} textAnchor={textAnchor} fontSize={11} fontWeight={600} fill="#0B1F3B">
      {lines.map((l, i) => <tspan key={i} x={x} dy={i === 0 ? 0 : 13}>{l}</tspan>)}
    </text>
  );
}

function Card({ title, children, className = "" }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card p-5 sm:p-6 print:break-inside-avoid ${className}`}>
      {title && <h2 className="mb-4 font-sans text-lg font-bold text-navy">{title}</h2>}
      {children}
    </section>
  );
}

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [practiceBusy, setPracticeBusy] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [qIndex, setQIndex] = useState(0);

  useEffect(() => {
    (async () => {
      const token = await getAccessToken();
      if (!token) return router.replace(`/login?next=/interview/${id}/report`);
      try { setReport(await api.report(id, token)); }
      catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong."); }
    })();
  }, [id, router]);

  async function practice() {
    setPracticeError(null); setPracticeBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) return router.replace(`/login?next=/interview/${id}/report`);
      const v = await api.practiceWeakAreas(id, token);
      router.push(`/interview/${v.id}`);
    } catch (e) { setPracticeError(e instanceof ApiError ? e.message : "Could not start the practice interview."); setPracticeBusy(false); }
  }

  async function downloadPdf() {
    setPdfError(null); setPdfBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) return router.replace(`/login?next=/interview/${id}/report`);
      const url = URL.createObjectURL(await api.reportPdf(id, token));
      const a = document.createElement("a");
      a.href = url; a.download = `mockview-report-${id.slice(0, 8)}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setPdfError(e instanceof ApiError ? e.message : "Could not create the PDF."); }
    finally { setPdfBusy(false); }
  }

  if (error) return <main className="mx-auto max-w-3xl px-5 py-10 sm:px-8"><p role="alert" className="card p-5 text-danger">{error}</p><Link href="/dashboard" className="btn-outline mt-4">Back to dashboard</Link></main>;
  if (!report) return <main className="mx-auto max-w-3xl px-5 py-10 text-sm text-navy/70 sm:px-8">Loading your report…</main>;

  const radar = Object.entries(report.radar).map(([skill, v]) => ({ skill, score: v ?? 0, assessed: v !== null }));
  const notAssessed = radar.filter((r) => !r.assessed).map((r) => r.skill);
  const scored = report.skills.filter((k) => k.score !== null);
  const score = report.overall_score;
  const q = report.questions[Math.min(qIndex, report.questions.length - 1)];
  const date = report.completed_at ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(report.completed_at) ? report.completed_at : `${report.completed_at}Z`) : null;
  const meta: [typeof Layers, string, string][] = [
    [Layers, report.specialization, "Specialization"],
    [BarChart3, report.level, "Professional Level"],
    [SlidersHorizontal, report.difficulty, "Difficulty"],
    [CalendarDays, date ? date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—", "Interview Date"],
    [Mic, report.mode === "both" ? "Voice & text" : report.mode, "Mode"],
  ];

  const questionDetail = (x: typeof q) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full bg-ocean-100 px-3 py-1 text-xs font-semibold text-slate-blue">Question {x.position}</span>
        <span className={`rounded-full bg-sand-100 px-3 py-1 text-xs font-bold ${tone(x.score)}`}>Score: {x.score.toFixed(0)}/100 · {x.verdict.replace("_", " ")}</span>
      </div>
      <p className="rounded-control bg-ocean-50 px-4 py-3 text-[15px] font-semibold leading-relaxed text-navy">{x.question}</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-control border border-success/20 bg-success-50/60 p-4">
          <h3 className="flex items-center gap-2 font-sans text-sm font-bold text-success"><CircleCheck size={17} aria-hidden /> What You Did Well</h3>
          <div className="mt-2">{x.did_well.length ? <List items={x.did_well} icon={<CircleCheck size={15} className="mt-0.5 shrink-0 text-success" aria-hidden />} /> : <p className="text-sm text-navy/70">Nothing stood out yet.</p>}</div>
        </div>
        <div className="rounded-control border border-sand/60 bg-sand-50 p-4">
          <h3 className="flex items-center gap-2 font-sans text-sm font-bold text-navy"><CircleAlert size={17} className="text-sand-dark" aria-hidden /> Areas for Improvement</h3>
          <div className="mt-2">{x.missing.length || x.incorrect_statements.length
            ? <List items={[...x.missing, ...x.incorrect_statements.map((t) => `Incorrect: ${t}`)]} icon={<CircleAlert size={15} className="mt-0.5 shrink-0 text-sand-dark" aria-hidden />} />
            : <p className="text-sm text-navy/70">Nothing important was missing.</p>}</div>
        </div>
      </div>
      {x.improved_answer && (
        <div className="rounded-control border border-border bg-white p-4">
          <h3 className="flex items-center gap-2 font-sans text-sm font-bold"><BookOpen size={17} aria-hidden /> Expected Answer (Summary)</h3>
          <p className="mt-2 text-sm leading-relaxed text-navy/80">{x.improved_answer}</p>
        </div>
      )}
      <div className="rounded-control border border-border bg-white p-4 text-sm">
        <h3 className="font-sans text-sm font-bold">Your answer</h3>
        <p className="mt-2 whitespace-pre-wrap text-navy/80">{x.skipped ? "(Skipped)" : x.answer}</p>
        {x.explanation && <p className="mt-3 text-navy/80">{x.explanation}</p>}
        {x.tip && <p className="mt-3"><strong>Tip:</strong> {x.tip}</p>}
      </div>
      {x.followup && (
        <div className="rounded-control bg-cream-200/70 p-4 text-sm">
          <p className="font-semibold">Follow-up: {x.followup.question}</p>
          <p className="mt-1 text-navy/80">{x.followup.skipped ? "(Skipped)" : x.followup.answer}</p>
          <p className="mt-1 text-xs text-navy/70">{x.followup.score.toFixed(0)}/100 · counts for 30% of this question</p>
        </div>
      )}
    </div>
  );

  const panel = (key: Tab) => `${tab === key ? "" : "hidden"} print:block`;

  return (
    <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 print:max-w-none print:px-0">
      <PageHeader crumbs={[{ href: "/dashboard", label: "Dashboard" }, { label: "Interview Report" }]} title="Interview Report"
        subtitle="A detailed analysis of your performance, with insights and recommendations."
        actions={<>
          <button type="button" onClick={downloadPdf} disabled={pdfBusy} className="btn-outline py-2 disabled:cursor-wait disabled:opacity-60">
            <Download size={16} aria-hidden /> {pdfBusy ? "Preparing PDF…" : "Download PDF"}</button>
          <button type="button" onClick={() => window.print()} className="btn-outline py-2"><Printer size={16} aria-hidden /> Print</button>
        </>} />
      {pdfError && <p role="alert" className="mt-4 rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger print:hidden">{pdfError}</p>}
      {report.retry_of_id && <p role="note" className="mt-4 rounded-control bg-ocean-50 px-4 py-2.5 text-sm print:hidden">This was a practice interview on the weak areas of an earlier one. <Link className="font-medium underline" href={`/compare?base=${report.retry_of_id}&other=${report.id}`}>Compare with that attempt</Link></p>}
      {report.demo_mode && <p role="note" className="mt-4 rounded-control border border-sand-dark/50 bg-sand-50 px-4 py-2.5 text-sm"><strong>Demo mode.</strong> This report was produced without a real AI provider; the feedback is simulated and should not be treated as real.</p>}

      <ul aria-label="Interview details" className="card mt-6 grid grid-cols-2 gap-x-4 gap-y-4 px-5 py-4 sm:grid-cols-3 lg:grid-cols-5">
        {meta.map(([Icon, v, k]) => (
          <li key={k} className="flex min-w-0 items-center gap-3">
            <Icon size={22} className="shrink-0 text-navy" aria-hidden />
            <p className="min-w-0"><span className="block text-sm font-semibold capitalize leading-snug">{v}</span><span className="block text-xs text-navy/70">{k}</span></p>
          </li>
        ))}
      </ul>

      <div className="mt-5 grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card title="Overall Performance">
          <div className="flex items-center justify-between gap-3">
            <p className="font-serif text-6xl font-bold leading-none text-navy">{score.toFixed(0)}<span className="ml-1 font-sans text-xl font-medium text-navy/70">/100</span></p>
            <Award size={52} strokeWidth={1.5} className="shrink-0 text-sand-dark" aria-hidden />
          </div>
          <p className={`mt-4 inline-flex rounded-full px-4 py-1.5 text-sm font-bold ${score >= 70 ? "bg-success-50 text-success" : score >= 50 ? "bg-sand-100 text-navy" : "bg-danger/10 text-danger"}`}>{report.performance_level}</p>
          <p className="mt-4 line-clamp-6 text-sm leading-relaxed text-navy/80">{report.coach_summary}</p>
          <p className="mt-4 text-xs text-navy/70">{report.questions.length} main questions + {report.questions.filter((x) => x.followup).length} follow-ups. A practice summary, not a hiring prediction (scoring v{report.scoring_version}).</p>
        </Card>

        <Card title="Skills Assessment">
          <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div className="h-72" role="img" aria-label={"Radar chart: " + radar.map((r) => `${r.skill} ${r.assessed ? r.score : "not assessed"}`).join(", ")}>
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radar} outerRadius="58%" margin={{ top: 16, right: 64, bottom: 16, left: 64 }}>
                  <PolarGrid stroke="#E6DECF" />
                  <PolarAngleAxis dataKey="skill" tick={(props: object) => <RadarTick {...props} />} />
                  <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                  <Radar dataKey="score" stroke="#3D78B4" strokeWidth={2} fill="#8FB6D9" fillOpacity={0.5} dot={{ r: 3, fill: "#3D78B4" }} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <div>
              <h3 className="font-sans text-sm font-bold">Score Breakdown</h3>
              <ul className="mt-3 space-y-3.5">
                {scored.map((k) => (
                  <li key={k.skill}>
                    <div className="flex items-baseline justify-between gap-3 text-xs font-medium"><span className="truncate">{k.skill}</span><span className="font-bold tabular-nums">{k.score!.toFixed(0)}</span></div>
                    <div className="bar mt-1.5"><span style={{ width: `${k.score}%` }} /></div>
                  </li>
                ))}
              </ul>
              {notAssessed.length > 0 && <p className="mt-3 text-xs text-navy/70">Not assessed in this interview: {notAssessed.join(", ")}.</p>}
            </div>
          </div>
        </Card>
      </div>

      <div role="tablist" aria-label="Report sections" className="mt-6 flex gap-2 overflow-x-auto pb-1 print:hidden">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-selected={tab === t.key} aria-controls={`panel-${t.key}`} onClick={() => setTab(t.key)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-control border px-4 py-2 text-sm font-semibold transition ${
              tab === t.key ? "border-navy bg-navy text-cream" : "border-border bg-cream-50 text-navy hover:border-navy/40"}`}>
            <t.icon size={16} aria-hidden /> {t.label}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-5">
        <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" className={`${panel("overview")} space-y-5`}>
          {report.style_breakdown && <Card><StyleSection pctValue={report.style_pct ?? null} breakdown={report.style_breakdown} title="Response style (how you answered)" /></Card>}
          <Card title="Skill evaluations">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Skill evaluations table"><table className="w-full text-left text-sm">
              <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-navy/70"><th className="py-2 pr-3">Skill</th><th className="pr-3">Score</th><th className="pr-3">Level</th><th>Evidence</th></tr></thead>
              <tbody>{report.skills.map((k) => (
                <tr key={k.skill} className="border-b border-border/60 align-top"><td className="py-2.5 pr-3 font-medium">{k.skill}</td><td className={`pr-3 font-semibold ${k.score === null ? "" : tone(k.score)}`}>{k.score === null ? "—" : k.score.toFixed(0)}</td><td className="pr-3">{k.level ?? "Not assessed"}</td><td className="text-navy/75">{k.evidence.join(" · ")}</td></tr>
              ))}</tbody>
            </table></div>
          </Card>
        </div>

        <div role="tabpanel" id="panel-questions" aria-labelledby="tab-questions" className={panel("questions")}>
          <div className="mb-4 flex items-end justify-between gap-3">
            <div><h2 className="font-serif text-2xl font-bold">Question Analysis</h2><p className="mt-1 text-sm text-navy/70">Each question, with your answer, score and what would make it stronger.</p></div>
            <span className="chip shrink-0">{report.questions.length} Questions</span>
          </div>
          <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)] print:hidden">
            <ul className="card h-fit space-y-1 p-2" aria-label="Questions">
              {report.questions.map((x, i) => (
                <li key={x.id}>
                  <button type="button" onClick={() => setQIndex(i)} aria-current={i === qIndex ? "true" : undefined}
                    className={`flex w-full items-center gap-3 rounded-control px-3 py-2.5 text-sm font-semibold transition ${i === qIndex ? "bg-navy text-cream" : "hover:bg-cream-200"}`}>
                    <ScoreIcon n={x.score} size={17} /> Q{x.position}
                    <span className={`ml-auto tabular-nums ${i === qIndex ? "text-cream" : "text-navy/80"}`}>{x.score.toFixed(0)}/100</span>
                  </button>
                </li>
              ))}
            </ul>
            {q && <Card>{questionDetail(q)}</Card>}
          </div>
          <div className="hidden space-y-5 print:block">{report.questions.map((x) => <Card key={x.id}>{questionDetail(x)}</Card>)}</div>
        </div>

        <div role="tabpanel" id="panel-strengths" aria-labelledby="tab-strengths" className={`${panel("strengths")} grid gap-5 md:grid-cols-2`}>
          <Card title="Strengths">
            {report.strengths.length === 0 ? <p className="text-sm text-navy/70">No skill reached the strong threshold (70) this time.</p> :
              <ul className="space-y-4">{report.strengths.map((x) => <li key={x.skill}><p className="flex items-center gap-2 font-semibold"><CircleCheck size={17} className="text-success" aria-hidden /> {x.skill} <span className="text-sm font-normal text-navy/70">({x.score.toFixed(0)})</span></p><div className="mt-1.5 pl-6"><List items={x.evidence} /></div></li>)}</ul>}
          </Card>
          <Card title="Areas to improve">
            {report.weaknesses.length === 0 ? <p className="text-sm text-navy/70">No skill fell below the strong threshold.</p> :
              <ul className="space-y-4">{report.weaknesses.map((x) => <li key={x.skill}><p className="flex items-center gap-2 font-semibold"><CircleAlert size={17} className="text-sand-dark" aria-hidden /> {x.skill} <span className="text-sm font-normal text-navy/70">({x.score.toFixed(0)})</span></p><div className="mt-1.5 pl-6"><List items={x.evidence} /></div></li>)}</ul>}
          </Card>
        </div>

        <div role="tabpanel" id="panel-recommendations" aria-labelledby="tab-recommendations" className={panel("recommendations")}>
          <Card title="Recommendations">
            {report.recommendations.length === 0 ? <p className="text-sm text-navy/70">No weak questions. Try a harder difficulty next.</p> :
              <ul className="grid gap-4 md:grid-cols-2">{report.recommendations.map((r, i) => (
                <li key={i} className="rounded-control border border-border bg-white p-4">
                  <span className={`chip border-transparent capitalize ${PRIORITY[r.priority]}`}>{r.priority}</span>
                  <p className="mt-2 font-semibold">{r.topic}</p>
                  <p className="mt-1 text-sm text-navy/80">{r.explanation}</p>
                  <p className="mt-2 text-sm"><strong>Why it matters:</strong> {r.why_it_matters}</p>
                  <p className="mt-1 text-sm"><strong>Do this:</strong> {r.activity}</p>
                  <p className="mt-1 text-sm"><strong>Expected result:</strong> {r.expected_improvement}</p>
                </li>))}</ul>}
          </Card>
        </div>

        <div role="tabpanel" id="panel-plan" aria-labelledby="tab-plan" className={panel("plan")}>
          <Card title="Learning Plan">
            {report.roadmap.length === 0 ? <p className="text-sm text-navy/70">Nothing urgent to plan.</p> :
              <ol className="relative space-y-5 border-l-2 border-ocean-100 pl-6">{report.roadmap.map((r) => (
                <li key={r.step} className="relative">
                  <span aria-hidden className="absolute -left-[35px] flex h-6 w-6 items-center justify-center rounded-full bg-navy text-xs font-bold text-cream">{r.step}</span>
                  <p className="font-semibold">{r.focus} <span className="ml-1 text-xs font-medium capitalize text-navy/70">· {r.priority}</span></p>
                  <p className="mt-1 text-sm text-navy/80">{r.activity}</p>
                </li>))}</ol>}
          </Card>
        </div>
      </div>

      {practiceError && <p role="alert" className="mt-6 rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger print:hidden">{practiceError}</p>}
      <div className="mt-8 flex flex-wrap gap-3 print:hidden">
        {report.can_practice && <button type="button" onClick={practice} disabled={practiceBusy} className="btn-cta disabled:cursor-wait disabled:opacity-60">{practiceBusy ? "Preparing questions…" : "Practice my weak areas"}</button>}
        <Link href="/interview/new" className={report.can_practice ? "btn-outline" : "btn-cta"}>New interview</Link>
        <Link href="/dashboard" className="btn-outline">Dashboard</Link>
      </div>
    </main>
  );
}
