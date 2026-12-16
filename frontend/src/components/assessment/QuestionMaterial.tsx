import { Code2, Compass } from "lucide-react";
import type { CodingPayload, QuestionOut, ScenarioPayload } from "@/lib/api";

/** The written material of a live coding task or a real-world scenario. Hidden tests never reach this page. */
export function QuestionMaterial({ q }: { q: QuestionOut }) {
  if (q.qtype === "coding" && q.payload) {
    const p = q.payload as CodingPayload;
    return (
      <article className="card space-y-3 p-5 text-sm" aria-label="Coding task">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-blue"><Code2 size={14} aria-hidden /> Live coding · {p.language}</p>
        <h2 className="font-serif text-xl">{p.title}</h2>
        <p className="whitespace-pre-wrap">{p.statement}</p>
        {p.examples?.length > 0 && (
          <div className="space-y-2">
            <p className="font-medium">Examples</p>
            {p.examples.map((ex, i) => (
              <div key={i} className="rounded-control bg-cream p-3 font-mono text-xs">
                <div><span className="text-navy/60">Input: </span>{ex.input}</div>
                <div><span className="text-navy/60">Output: </span>{ex.output}</div>
                {ex.explanation && <div className="mt-1 font-sans text-navy/70">{ex.explanation}</div>}
              </div>
            ))}
          </div>
        )}
        {p.constraints && p.constraints.length > 0 && (
          <div><p className="font-medium">Constraints</p><ul className="mt-1 list-disc pl-5 text-xs">{p.constraints.map((c, i) => <li key={i}>{c}</li>)}</ul></div>
        )}
        <p className="text-xs text-navy/65">Write a working solution, then briefly explain your approach and its complexity. Your code is checked against hidden tests.</p>
      </article>
    );
  }
  if (q.qtype === "scenario" && q.payload) {
    const p = q.payload as ScenarioPayload;
    return (
      <article className="card space-y-3 p-5 text-sm" aria-label="Scenario">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-blue"><Compass size={14} aria-hidden /> Real-world scenario</p>
        <h2 className="font-serif text-xl">{p.title}</h2>
        {p.role && <p className="rounded-control bg-soft-blue/30 px-3 py-2 text-sm"><strong>Your role:</strong> {p.role}</p>}
        <p className="whitespace-pre-wrap">{p.situation}</p>
        {p.artifacts?.map((a, i) => (
          <figure key={i} className="rounded-control border border-border">
            <figcaption className="border-b border-border bg-cream px-3 py-1.5 text-xs font-medium">{a.label}</figcaption>
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs">{a.content}</pre>
          </figure>
        ))}
        <p className="rounded-control border-l-4 border-sand-dark bg-sand/30 px-3 py-2"><strong>Your task:</strong> {p.task}</p>
      </article>
    );
  }
  return null;
}
