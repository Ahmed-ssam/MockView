"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, Circle, Flame, TrendingDown, TrendingUp } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Logo } from "@/components/Logo";
import { api, ApiError, type ProgressData, type ProgressGoal } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";

// Validated categorical slots 1–2 (see the data-viz palette); slot 2 needs relief, given by the legend and table view.
const SERIES = { score: "#257de0", style: "#f47230" };
// Sequential single-hue ramp for activity, light to dark; zero is the neutral surface tint.
const HEAT = ["#EFE9DC", "#a9c9f0", "#6fa6e8", "#3a82d9", "#1f5fae"];

export default function ProgressPage() {
  const router = useRouter();
  const [p, setP] = useState<ProgressData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [goal, setGoal] = useState<ProgressGoal | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const t = await getAccessToken();
      if (!t) return router.replace("/login?next=/progress");
      try { const d = await api.progress(t); setP(d); setGoal(d.goal); }
      catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load your progress."); }
    })();
  }, [router]);

  async function saveGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!goal) return;
    setSaving(true); setSaved(false);
    try {
      const t = await getAccessToken();
      if (!t) return;
      const g = await api.setGoal(goal, t);
      setP((x) => x && { ...x, goal: g }); setSaved(true);
    } catch (er) { setError(er instanceof ApiError ? er.message : "Couldn't save your goal."); }
    finally { setSaving(false); }
  }

  // Demo-mode scores are simulated, so (as on the history page) they never count toward scores or skills.
  const demoOnly = !!p && p.totals.interviews > 0 && p.totals.real_interviews === 0;

  return (
    <div className="min-h-screen">
      <header className="bg-navy text-cream">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <Link href="/dashboard"><Logo variant="compact" tone="dark" /></Link>
          <nav className="flex gap-5 text-sm" aria-label="Practice">
            <Link href="/dashboard" className="text-cream/85 hover:text-cream">Dashboard</Link>
            <Link href="/challenge" className="text-cream/85 hover:text-cream">Daily challenge</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-10">
        <h1 className="font-serif text-3xl">Your progress</h1>
        {error && <p role="alert" className="mt-4 rounded-control border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
        {!p && !error && <p className="mt-6 text-sm text-navy/70">Loading…</p>}
        {p && goal && (
          <div className="mt-6 space-y-8">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Tile label="Current streak" value={`${p.streak.current} day${p.streak.current === 1 ? "" : "s"}`}
                hint={p.streak.active_today ? "You practised today" : p.streak.current ? "Practise today to keep it" : `Best: ${p.streak.best}`} icon={<Flame size={18} aria-hidden />} />
              <Tile label="This week" value={`${p.week.interviews}/${p.goal.weekly_interviews}`} hint={`interviews · ${p.week.challenges}/${p.goal.weekly_challenges} challenges`} />
              <Tile label="Average score" value={p.totals.average === null ? "—" : Math.round(p.totals.average)} hint={`Best ${p.totals.best === null ? "—" : Math.round(p.totals.best)} · target ${p.goal.target_score}`} />
              <Tile label="Practised" value={p.totals.interviews} hint={`interviews · ${p.totals.challenges} daily challenges`} />
            </div>

            <section className="card p-5" aria-labelledby="act-h">
              <h2 id="act-h" className="font-serif text-xl">Last 12 weeks</h2>
              <Heatmap days={p.activity} />
            </section>

            <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
              <section className="card p-5" aria-labelledby="trend-h">
                <h2 id="trend-h" className="font-serif text-xl">Scores over time</h2>
                {p.score_trend.length < 2 ? <p className="mt-2 text-sm text-navy/70">{demoOnly ? DEMO_NOTE : "Finish two interviews to see your trend."}</p> : (
                  <>
                    <div className="mt-3 h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={p.score_trend.map((t, i) => ({ n: i + 1, score: t.score, style: t.style, field: t.specialization }))} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
                          <CartesianGrid stroke="#E3DCCB" strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="n" tick={{ fontSize: 12, fill: "#0B1F3B" }} stroke="#E3DCCB" />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#0B1F3B" }} stroke="#E3DCCB" />
                          <Tooltip labelFormatter={(n, rows) => `Interview ${n}${rows?.[0]?.payload?.field ? ` · ${rows[0].payload.field}` : ""}`}
                            formatter={(v: number, name: string) => [Math.round(v), name]} />
                          <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span style={{ color: "#0B1F3B" }}>{v}</span>} />
                          <Line name="Answer score" type="monotone" dataKey="score" stroke={SERIES.score} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                          <Line name="Response style" type="monotone" dataKey="style" stroke={SERIES.style} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer text-navy/75">Show as a table</summary>
                      <table className="mt-2 w-full text-left text-xs">
                        <thead><tr className="text-navy/60"><th className="py-1">#</th><th>Field</th><th>Answer score</th><th>Response style</th></tr></thead>
                        <tbody>{p.score_trend.map((t, i) => (
                          <tr key={t.id} className="border-t border-border"><td className="py-1">{i + 1}</td><td>{t.specialization}</td><td>{Math.round(t.score)}</td><td>{t.style === null ? "—" : Math.round(t.style)}</td></tr>
                        ))}</tbody>
                      </table>
                    </details>
                  </>
                )}
              </section>

              <form onSubmit={saveGoal} className="card space-y-3 p-5" aria-labelledby="goal-h">
                <h2 id="goal-h" className="font-serif text-xl">Weekly goal</h2>
                <Num id="gi" label="Interviews per week" value={goal.weekly_interviews} min={0} max={21} onChange={(v) => setGoal({ ...goal, weekly_interviews: v })} />
                <Num id="gc" label="Daily challenges per week" value={goal.weekly_challenges} min={0} max={7} onChange={(v) => setGoal({ ...goal, weekly_challenges: v })} />
                <Num id="gt" label="Target score" value={goal.target_score} min={40} max={100} onChange={(v) => setGoal({ ...goal, target_score: v })} />
                <button type="submit" disabled={saving} className="btn-primary disabled:opacity-60">{saving ? "Saving…" : "Save goal"}</button>
                {saved && <p role="status" className="text-xs text-success">Saved.</p>}
              </form>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="card p-5" aria-labelledby="skills-h">
                <h2 id="skills-h" className="font-serif text-xl">Skills to work on next</h2>
                <p className="mt-1 text-xs text-navy/65">Weakest first, from your latest interviews.</p>
                {p.skills.length === 0 ? <p className="mt-3 text-sm text-navy/70">{demoOnly ? DEMO_NOTE : "Finish an interview to see your skills."}</p> : (
                  <ul className="mt-3 space-y-3">
                    {p.skills.slice(0, 10).map((s) => (
                      <li key={s.skill}>
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span>{s.skill}</span>
                          <span className="flex items-center gap-2 tabular-nums">
                            {s.delta !== null && Math.round(s.delta) !== 0 && (
                              <span className={`inline-flex items-center gap-0.5 text-xs ${s.delta > 0 ? "text-success" : "text-danger"}`}>
                                {s.delta > 0 ? <TrendingUp size={12} aria-hidden /> : <TrendingDown size={12} aria-hidden />}{s.delta > 0 ? "+" : ""}{Math.round(s.delta)}
                              </span>
                            )}
                            <strong>{Math.round(s.latest)}</strong>
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-cream-200" role="meter" aria-label={s.skill} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.latest)}>
                          <div className="h-full rounded-full" style={{ width: `${s.latest}%`, background: SERIES.score }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="card p-5" aria-labelledby="ms-h">
                <h2 id="ms-h" className="font-serif text-xl">Milestones</h2>
                <ul className="mt-3 space-y-2 text-sm">
                  {p.milestones.map((m) => (
                    <li key={m.key} className="flex items-center gap-2">
                      {m.achieved ? <CheckCircle2 size={16} className="text-success" aria-hidden /> : <Circle size={16} className="text-navy/30" aria-hidden />}
                      <span className={m.achieved ? "" : "text-navy/70"}>{m.label}</span>
                      <span className="sr-only">{m.achieved ? "(achieved)" : "(not yet)"}</span>
                    </li>
                  ))}
                </ul>
                {p.fields.length > 0 && (
                  <>
                    <h3 className="mt-6 font-semibold">By field</h3>
                    <table className="mt-2 w-full text-left text-sm">
                      <thead className="text-xs text-navy/60"><tr><th className="py-1">Field</th><th>Interviews</th><th>Average</th><th>Best</th></tr></thead>
                      <tbody>{p.fields.map((f) => (
                        <tr key={f.specialization} className="border-t border-border"><td className="py-1.5">{f.specialization}</td><td>{f.interviews}</td><td>{Math.round(f.average)}</td><td>{Math.round(f.best)}</td></tr>
                      ))}</tbody>
                    </table>
                  </>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

const DEMO_NOTE = "Your interviews so far ran in demo mode, where scores are simulated, so they aren't charted here.";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Tile({ label, value, hint, icon }: { label: string; value: React.ReactNode; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="card p-4">
      <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-navy/60">{icon}{label}</p>
      <p className="mt-1 font-serif text-3xl">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-navy/65">{hint}</p>}
    </div>
  );
}

function Num({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <input id={id} type="number" min={min} max={max} value={value}
        onChange={(e) => onChange(Math.max(min, Math.min(max, Math.floor(Number(e.target.value) || 0))))}
        className="w-20 rounded-control border border-border bg-white px-2 py-1.5 text-right" />
    </label>
  );
}

/** 12 weeks × 7 days, one cell per day, darker = more practice. Each cell names its day and counts on hover. */
function Heatmap({ days }: { days: ProgressData["activity"] }) {
  const first = new Date(`${days[0].date}T00:00:00`);
  const pad = (first.getDay() + 6) % 7; // Monday-first columns
  const cells: (ProgressData["activity"][number] | null)[] = [...Array(pad).fill(null), ...days];
  const weeks = Math.ceil(cells.length / 7);
  const total = days.reduce((s, d) => s + d.interviews + d.challenges, 0);
  const active = days.filter((d) => d.interviews + d.challenges > 0).length;
  const level = (n: number) => (n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4);
  return (
    <div className="mt-3">
      <div role="img" aria-label={`${plural(total, "practice session")} on ${active} of the last ${days.length} days`}
        className="grid w-fit grid-flow-col gap-1" style={{ gridTemplateRows: "repeat(7, 14px)", gridTemplateColumns: `repeat(${weeks}, 14px)` }}>
        {cells.map((d, i) => d === null ? <span key={i} /> : (
          <span key={i} title={`${new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}: ${d.interviews} interview${d.interviews === 1 ? "" : "s"}, ${d.challenges} challenge${d.challenges === 1 ? "" : "s"}`}
            className="h-[14px] w-[14px] rounded-[3px]" style={{ background: HEAT[level(d.interviews + d.challenges)] }} />
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-xs text-navy/65" aria-hidden>
        Less {HEAT.map((c) => <span key={c} className="h-3 w-3 rounded-[3px]" style={{ background: c }} />)} More
      </div>
      <p className="mt-1 text-xs text-navy/65">{plural(total, "session")} on {plural(active, "day")}.</p>
    </div>
  );
}
