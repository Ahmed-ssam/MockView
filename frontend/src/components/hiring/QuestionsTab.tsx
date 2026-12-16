"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Pencil, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { Field, inputCls } from "@/components/AuthShell";
import { ApiError } from "@/lib/api";
import { org, type Options, type Position, type PositionQuestion, type QuestionInput } from "@/lib/hiring";
import { Badge, ErrorNote, Loading, selectCls } from "./ui";

type Draft = {
  id?: string; interview_kind: "technical" | "hr"; qtype: "verbal" | "coding" | "scenario"; text: string; expected: string;
  language: string; starter: string; examples: string; tests: string; solution: string;
  title: string; role: string; situation: string; artifactLabel: string; artifact: string; task: string;
};
const EMPTY: Draft = {
  interview_kind: "technical", qtype: "verbal", text: "", expected: "", language: "python", starter: "", examples: "",
  tests: "", solution: "", title: "", role: "", situation: "", artifactLabel: "", artifact: "", task: "",
};

/** "input => output" lines, one per example or test. */
function pairs(text: string, right: "output" | "expected") {
  return text.split("\n").map((l) => l.split("=>")).filter((p) => p.length === 2 && p[0].trim())
    .map(([a, b]) => ({ input: a.trim(), [right]: b.trim() }));
}
const unpairs = (items: unknown, right: string) =>
  Array.isArray(items) ? items.map((x: Record<string, string>) => `${x.input} => ${x[right]}`).join("\n") : "";

function toInput(d: Draft): QuestionInput {
  if (d.qtype === "coding") {
    return { interview_kind: "technical", qtype: "coding", text: d.text, expected_answer: d.expected || null, payload: {
      language: d.language, starter_code: d.starter, examples: pairs(d.examples, "output"),
      hidden_tests: pairs(d.tests, "expected"), reference_solution: d.solution || undefined } };
  }
  if (d.qtype === "scenario") {
    return { interview_kind: d.interview_kind, qtype: "scenario", text: d.task || d.text, expected_answer: d.expected || null, payload: {
      title: d.title || "Scenario", role: d.role, situation: d.situation || d.text, task: d.task || d.text,
      artifacts: d.artifact.trim() ? [{ label: d.artifactLabel || "Material", content: d.artifact }] : [] } };
  }
  return { interview_kind: d.interview_kind, qtype: "verbal", text: d.text, expected_answer: d.expected || null };
}

function fromQuestion(q: PositionQuestion): Draft {
  const p = (q.payload ?? {}) as Record<string, unknown>;
  const art = Array.isArray(p.artifacts) && p.artifacts[0] ? p.artifacts[0] as { label: string; content: string } : null;
  return {
    ...EMPTY, id: q.id, interview_kind: q.interview_kind, qtype: q.qtype, text: q.text, expected: q.expected_answer ?? "",
    language: String(p.language ?? "python"), starter: String(p.starter_code ?? ""), examples: unpairs(p.examples, "output"),
    tests: unpairs(p.hidden_tests, "expected"), solution: String(p.reference_solution ?? ""), title: String(p.title ?? ""),
    role: String(p.role ?? ""), situation: String(p.situation ?? ""), artifactLabel: art?.label ?? "", artifact: art?.content ?? "",
    task: String(p.task ?? ""),
  };
}

export function QuestionsTab({ position, options, getToken }: { position: Position; options: Options; getToken: () => Promise<string> }) {
  const [list, setList] = useState<PositionQuestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [d, setD] = useState<Draft>({ ...EMPTY, interview_kind: position.interview_types === "hr" ? "hr" : "technical" });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    try { setList(await org.questions(position.id, await getToken())); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load questions."); }
  }, [position.id, getToken]);
  useEffect(() => { void load(); }, [load]);

  async function run(fn: (t: string) => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(await getToken()); await load(); return true; }
    catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong."); return false; }
    finally { setBusy(false); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (d.text.trim().length < 10) return setError("Write the question (at least 10 characters).");
    if (d.qtype === "coding" && pairs(d.tests, "expected").length < 1) return setError("Add at least one hidden test (input => expected output).");
    const body = toInput(d);
    const ok = await run((t) => d.id ? org.updateQuestion(position.id, d.id, body, t) : org.addQuestion(position.id, body, t));
    if (ok) setD({ ...EMPTY, interview_kind: d.interview_kind });
  }

  const kinds = position.interview_types === "both" ? (["technical", "hr"] as const) : [position.interview_types as "technical" | "hr"];
  const sourceNote = {
    ai: "This position uses AI-written questions only. Change \"Questions\" in Settings to use your own.",
    mixed: "Your usable questions are asked first; the AI writes the rest from the job description.",
    company: "Only your questions are asked. Add at least as many as each interview needs.",
  }[position.question_source];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <section className="space-y-4">
        <p className="rounded-control border border-border bg-white p-3 text-sm text-navy/80">{sourceNote}</p>
        <ErrorNote>{error}</ErrorNote>
        {!list ? <Loading /> : kinds.map((k) => {
          const qs = list.filter((q) => q.interview_kind === k);
          const need = k === "technical" ? position.technical_questions : position.hr_questions;
          return (
            <div key={k}>
              <h3 className="font-serif text-lg">{k === "technical" ? "Technical interview" : "HR interview"}
                <span className="ml-2 text-sm font-normal text-navy/60">{qs.filter((q) => q.usable).length} usable · {need} asked</span></h3>
              {qs.length === 0 && <p className="mt-2 text-sm text-navy/60">No questions of your own yet.</p>}
              <ul className="mt-2 space-y-3">
                {qs.map((q) => (
                  <li key={q.id} className="card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone="info">{q.qtype === "coding" ? "Live coding" : q.qtype === "scenario" ? "Scenario" : "Question"}</Badge>
                        {q.review_status === "valid" && <Badge tone="good"><CheckCircle2 size={12} className="mr-1" aria-hidden />AI review passed</Badge>}
                        {q.review_status === "approved" && <Badge tone="warn">Approved by an admin</Badge>}
                        {q.review_status === "needs_revision" && <Badge tone="bad"><TriangleAlert size={12} className="mr-1" aria-hidden />Needs revision</Badge>}
                        {q.review_status === "pending" && <Badge>Review pending</Badge>}
                      </div>
                      <div className="flex gap-2">
                        <button type="button" aria-label="Edit question" className="text-navy/70 hover:text-navy" onClick={() => setD(fromQuestion(q))}><Pencil size={16} /></button>
                        <button type="button" aria-label="Delete question" className="text-danger/80 hover:text-danger"
                          onClick={() => { if (confirm("Delete this question?")) void run((t) => org.deleteQuestion(position.id, q.id, t)); }}><Trash2 size={16} /></button>
                      </div>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm">{q.text}</p>
                    {q.review && (q.review.issues.length > 0 || q.review.suggestion) && (
                      <div className="mt-3 rounded-control bg-cream p-3 text-xs">
                        {q.review.issues.length > 0 && <ul className="list-disc pl-4 text-danger">{q.review.issues.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                        {q.review.suggestion && <p className="mt-1 text-navy/80">{q.review.suggestion}</p>}
                        {q.review.improved_text && (
                          <div className="mt-2">
                            <p className="font-medium">Suggested wording</p>
                            <p className="mt-0.5 whitespace-pre-wrap">{q.review.improved_text}</p>
                          </div>
                        )}
                        <div className="mt-2 flex flex-wrap gap-3">
                          {q.review.improved_text && q.review_status === "needs_revision" && (
                            <button type="button" className="inline-flex items-center gap-1 underline" disabled={busy}
                              onClick={() => run((t) => org.acceptSuggestion(position.id, q.id, t))}><Sparkles size={12} aria-hidden /> Use the suggestion</button>
                          )}
                          {q.review_status === "needs_revision" && (
                            <button type="button" className="underline" disabled={busy}
                              onClick={() => { if (confirm("Use this question even though the AI review flagged it? This is recorded in the audit log.")) void run((t) => org.approveQuestion(position.id, q.id, t)); }}>
                              Approve anyway (admins)
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <form onSubmit={save} className="card h-fit space-y-3 p-5 lg:sticky lg:top-4">
        <h3 className="font-serif text-lg">{d.id ? "Edit question" : "Add your own question"}</h3>
        <p className="text-xs text-navy/70">The AI checks every question for clarity, fairness and whether it can be answered in an interview, before it can be used.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field id="qkind" label="Interview">
            <select id="qkind" className={selectCls} value={d.interview_kind} onChange={(e) => { const k = e.target.value as Draft["interview_kind"]; setD((p) => ({ ...p, interview_kind: k, qtype: k === "hr" && p.qtype === "coding" ? "verbal" : p.qtype })); }}>
              {kinds.map((k) => <option key={k} value={k}>{k === "technical" ? "Technical" : "HR"}</option>)}
            </select>
          </Field>
          <Field id="qtype" label="Type">
            <select id="qtype" className={selectCls} value={d.qtype} onChange={(e) => set("qtype", e.target.value as Draft["qtype"])}>
              <option value="verbal">Question</option>
              {d.interview_kind === "technical" && <option value="coding">Live coding</option>}
              <option value="scenario">Real-world scenario</option>
            </select>
          </Field>
        </div>
        {d.qtype === "scenario" && (
          <>
            <Field id="stitle" label="Scenario title"><input id="stitle" className={inputCls} value={d.title} onChange={(e) => set("title", e.target.value)} placeholder="Checkout errors after a release" /></Field>
            <Field id="srole" label="The applicant's role"><input id="srole" className={inputCls} value={d.role} onChange={(e) => set("role", e.target.value)} placeholder="You are the on-call backend engineer" /></Field>
            <Field id="ssit" label="Situation"><textarea id="ssit" rows={4} className={inputCls} value={d.situation} onChange={(e) => set("situation", e.target.value)} /></Field>
            <div className="grid grid-cols-[120px_1fr] gap-2">
              <input className={inputCls} value={d.artifactLabel} onChange={(e) => set("artifactLabel", e.target.value)} placeholder="Error log" aria-label="Material label" />
              <textarea rows={3} className={`${inputCls} font-mono text-xs`} value={d.artifact} onChange={(e) => set("artifact", e.target.value)} placeholder="Material the applicant sees (optional)" aria-label="Material content" />
            </div>
          </>
        )}
        <Field id="qtext" label={d.qtype === "coding" ? "Problem statement (first line is the title)" : d.qtype === "scenario" ? "What must the applicant do?" : "Question"}>
          <textarea id="qtext" rows={d.qtype === "coding" ? 6 : 4} className={inputCls} value={d.qtype === "scenario" ? d.task || d.text : d.text}
            onChange={(e) => d.qtype === "scenario" ? setD((p) => ({ ...p, task: e.target.value, text: e.target.value })) : set("text", e.target.value)} />
        </Field>
        {d.qtype === "coding" && (
          <>
            <Field id="clang" label="Language">
              <select id="clang" className={selectCls} value={d.language} onChange={(e) => set("language", e.target.value)}>
                {options.coding_languages.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </Field>
            <Field id="cstart" label="Starter code (optional)"><textarea id="cstart" rows={3} className={`${inputCls} font-mono text-xs`} value={d.starter} onChange={(e) => set("starter", e.target.value)} /></Field>
            <Field id="cex" label="Examples shown to the applicant (input => output, one per line)"><textarea id="cex" rows={2} className={`${inputCls} font-mono text-xs`} value={d.examples} onChange={(e) => set("examples", e.target.value)} /></Field>
            <Field id="ctests" label="Hidden tests (input => expected, one per line)"><textarea id="ctests" rows={3} className={`${inputCls} font-mono text-xs`} value={d.tests} onChange={(e) => set("tests", e.target.value)} /></Field>
            <Field id="csol" label="Reference solution (never shown to applicants)"><textarea id="csol" rows={3} className={`${inputCls} font-mono text-xs`} value={d.solution} onChange={(e) => set("solution", e.target.value)} /></Field>
          </>
        )}
        <Field id="qexp" label="What a good answer includes (optional, one point per line)">
          <textarea id="qexp" rows={3} className={inputCls} value={d.expected} onChange={(e) => set("expected", e.target.value)} />
        </Field>
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className="btn-primary disabled:opacity-60">{busy ? "Reviewing…" : d.id ? "Save and re-review" : "Add and review"}</button>
          {d.id && <button type="button" className="btn-outline" onClick={() => setD({ ...EMPTY, interview_kind: d.interview_kind })}>Cancel</button>}
        </div>
      </form>
    </div>
  );
}
