"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Award, Video } from "lucide-react";
import { ApiError } from "@/lib/api";
import { org, pct, STATUS_LABEL, type Dashboard, type DashboardRow } from "@/lib/hiring";
import { Badge, ErrorNote, Loading, Meter, Stat } from "./ui";

export function DashboardTab({ positionId, getToken }: { positionId: string; getToken: () => Promise<string> }) {
  const [d, setD] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "complete" | "review" | "flagged">("all");

  useEffect(() => {
    (async () => {
      try { setD(await org.dashboard(positionId, await getToken())); }
      catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load the dashboard."); }
    })();
  }, [positionId, getToken]);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!d) return <Loading />;
  const s = d.stats;
  const rows = d.applicants.filter((a) => filter === "all" ? true : filter === "complete" ? a.complete
    : filter === "review" ? a.review_required : a.flags.length > 0);
  const maxBucket = Math.max(1, ...s.fit_distribution.map((b) => b.count));

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Applicants" value={s.applicants} hint={d.position.expected_applicants ? `${d.position.expected_applicants} expected` : undefined} />
        <Stat label="Interviewed" value={s.scored} hint={`${s.invited} invited`} />
        <Stat label="Average accuracy" value={pct(s.avg_accuracy)} hint={`Response style ${pct(s.avg_style)}`} />
        <Stat label="Needs human review" value={s.needs_review} hint={`${s.flagged} with identity or integrity flags`} />
      </div>

      <section>
        <h2 className="flex items-center gap-2 font-serif text-xl"><Award size={20} aria-hidden /> Best applicants</h2>
        <p className="mt-1 text-sm text-navy/70">
          Top {d.position.accept_count ?? 3} by fit (75% answer accuracy, 25% response style), among applicants who finished
          every interview, aren't rejected and stayed under the suspicion threshold.
        </p>
        {d.best.length === 0 ? <p className="mt-3 text-sm text-navy/70">No applicant qualifies yet.</p> : (
          <ul className="mt-3 grid gap-4 md:grid-cols-3">
            {d.best.map((a) => <BestCard key={a.id} a={a} />)}
          </ul>
        )}
      </section>

      {d.review_queue.length > 0 && (
        <section className="rounded-card border border-sand-dark/60 bg-sand/30 p-5">
          <h2 className="flex items-center gap-2 font-serif text-xl"><Video size={20} aria-hidden /> Human review</h2>
          <p className="mt-1 text-sm text-navy/75">
            These applicants scored at least {d.position.review_accuracy_threshold}% but reached {d.position.review_integrity_threshold}%
            cheating suspicion. Their camera recordings are kept so you can watch them and decide.
          </p>
          <ul className="mt-3 divide-y divide-sand-dark/40">
            {d.review_queue.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{a.full_name}</p>
                  <p className="text-xs text-navy/70">Accuracy {pct(a.accuracy)} · Suspicion {pct(a.suspicion)}{a.recording_retained ? " · recording kept" : ""}</p>
                </div>
                <Link href={`/company/applicants/${a.id}`} className="btn-outline">Review</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-serif text-xl">All applicants</h2>
          <label className="text-sm">
            <span className="mr-2 text-navy/70">Show</span>
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="rounded-control border border-border bg-white px-2 py-1.5">
              <option value="all">Everyone</option><option value="complete">Finished all interviews</option>
              <option value="review">Needs review</option><option value="flagged">Flagged</option>
            </select>
          </label>
        </div>
        <div className="card mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-navy/60">
              <tr><th className="p-3">#</th><th className="p-3">Applicant</th><th className="p-3">Accuracy</th><th className="p-3">Cheating suspicion</th><th className="p-3">Response style</th><th className="p-3">Fit</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className={`border-b border-border/60 last:border-0 ${a.highlight ? "bg-success/5" : ""}`}>
                  <td className="p-3 tabular-nums text-navy/70">{a.rank ?? "—"}</td>
                  <td className="p-3">
                    <Link href={`/company/applicants/${a.id}`} className="font-medium underline-offset-2 hover:underline">{a.full_name}</Link>
                    <p className="text-xs text-navy/60">{a.email}</p>
                  </td>
                  <td className="p-3"><Meter label="Accuracy" value={a.accuracy} compact /></td>
                  <td className="p-3"><Meter label="Suspicion" value={a.suspicion} invert compact /></td>
                  <td className="p-3"><Meter label="Style" value={a.style} compact /></td>
                  <td className="p-3 font-semibold tabular-nums">{pct(a.fit)}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={a.status === "needs_review" ? "warn" : a.status === "completed" ? "good" : "neutral"}>{STATUS_LABEL[a.status] ?? a.status}</Badge>
                      {a.highlight && <Badge tone="good">Top pick</Badge>}
                      {a.decision && <Badge tone={a.decision === "rejected" ? "bad" : "info"}>{a.decision}</Badge>}
                      {a.flags.length > 0 && <Badge tone="bad"><AlertTriangle size={12} className="mr-1" aria-hidden />{a.flags.length} flag{a.flags.length > 1 ? "s" : ""}</Badge>}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-navy/70">Nobody matches this filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {s.scored > 0 && (
        <section>
          <h2 className="font-serif text-xl">Fit distribution</h2>
          <div className="card mt-3 flex h-40 items-end gap-2 p-4" role="img" aria-label="Number of applicants in each fit range">
            {s.fit_distribution.map((b) => (
              <div key={b.range} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs tabular-nums text-navy/70">{b.count || ""}</span>
                <div className="w-full rounded-t bg-slate-blue" style={{ height: `${(b.count / maxBucket) * 90}px` }} />
                <span className="text-[10px] text-navy/60">{b.range}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function BestCard({ a }: { a: DashboardRow }) {
  return (
    <li className="card p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs text-navy/60">#{a.rank}</p>
          <p className="font-semibold">{a.full_name}</p>
        </div>
        <span className="font-serif text-2xl">{pct(a.fit)}</span>
      </div>
      <div className="mt-4 space-y-2">
        <Meter label="Answer accuracy" value={a.accuracy} />
        <Meter label="Cheating suspicion" value={a.suspicion} invert />
        <Meter label="Response style" value={a.style} />
      </div>
      <Link href={`/company/applicants/${a.id}`} className="btn-outline mt-4 w-full justify-center">Open report</Link>
    </li>
  );
}
