import type { StyleBreakdown } from "@/lib/api";

const AXES: { key: "verbosity" | "hesitation" | "terminology" | "organization"; label: string; help: string }[] = [
  { key: "verbosity", label: "Concise (no unnecessary words)", help: "Says enough to answer fully, without padding or repeating." },
  { key: "hesitation", label: "Fluent (little hesitation)", help: "Few fillers such as \"um\", \"uh\", \"like\", few restarts and long pauses." },
  { key: "terminology", label: "Technical terminology", help: "Uses the right terms of the field accurately and naturally." },
  { key: "organization", label: "Organized ideas", help: "A clear structure: main point first, then reasons, examples and a conclusion." },
];

/** Response style: how the answers were delivered (spoken or written), separate from whether they were correct. */
export function StyleSection({ pctValue, breakdown, title = "Response style" }: {
  pctValue: number | null; breakdown: StyleBreakdown; title?: string;
}) {
  const m = breakdown.measured;
  return (
    <section className="rounded-control border border-border bg-white p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        <span className="font-serif text-2xl">{pctValue === null ? "—" : `${Math.round(pctValue)}%`}</span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {AXES.map((a) => {
          const v = Math.round(breakdown[a.key]);
          return (
            <div key={a.key} title={a.help}>
              <div className="flex justify-between text-xs"><span>{a.label}</span><span className="font-semibold tabular-nums">{v}%</span></div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-cream-200" role="meter" aria-label={a.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}>
                <div className={`h-full ${v >= 70 ? "bg-success" : v < 45 ? "bg-danger" : "bg-slate-blue"}`} style={{ width: `${v}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      {m && (
        <p className="mt-3 text-xs text-navy/70">
          Measured over {m.answers} answer{m.answers === 1 ? "" : "s"}: about {Math.round(m.avg_words)} words each, {m.filler_per_100} filler words per 100
          {m.avg_wpm ? `, ${Math.round(m.avg_wpm)} words per minute when speaking` : ""}{m.long_pauses ? `, ${m.long_pauses} long pauses` : ""}.
        </p>
      )}
      {breakdown.feedback.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">{breakdown.feedback.map((f, i) => <li key={i}>{f}</li>)}</ul>
      )}
    </section>
  );
}
