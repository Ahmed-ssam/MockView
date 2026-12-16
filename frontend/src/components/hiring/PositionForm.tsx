"use client";

import { useState } from "react";
import { Field, inputCls } from "@/components/AuthShell";
import type { Options, PositionInput } from "@/lib/hiring";
import { ErrorNote, selectCls } from "./ui";

export const DEFAULT_POSITION: PositionInput = {
  title: "", description: "", specialization_slug: "software-engineering", level: "mid", difficulty: "medium", language: "en",
  interview_types: "both", schedule_mode: "back_to_back", technical_duration_min: 45, hr_duration_min: 30,
  technical_questions: 8, hr_questions: 6, question_source: "ai", coding_count: 1, coding_category: "algorithms",
  coding_language: "python", coding_difficulty: "medium", scenario_count: 1, expected_applicants: null, accept_count: null,
  max_warnings: 5, require_camera: true, record_video: true, review_accuracy_threshold: 70, review_integrity_threshold: 50,
};

const LEVELS = ["intern", "junior", "mid", "senior", "lead"] as const;

/** Client-side checks that mirror the server's, so mistakes show next to the field before saving. */
export function positionProblems(v: PositionInput): string[] {
  const out: string[] = [];
  if (v.title.trim().length < 2) out.push("Add a job title.");
  const technical = v.interview_types !== "hr";
  if (technical && v.coding_count + v.scenario_count >= v.technical_questions) {
    out.push("Coding and scenario questions must leave at least one regular technical question.");
  }
  if (technical && v.coding_count > 0 && (!v.coding_category || !v.coding_language)) out.push("Choose a coding category and language.");
  if (v.expected_applicants && v.accept_count && v.accept_count > v.expected_applicants) {
    out.push("You can't accept more applicants than you expect.");
  }
  return out;
}

export function PositionForm({ initial, options, submitLabel, onSubmit, locked = false }: {
  initial?: PositionInput; options: Options; submitLabel: string; locked?: boolean;
  onSubmit: (v: PositionInput) => Promise<void>;
}) {
  const [v, setV] = useState<PositionInput>(initial ?? DEFAULT_POSITION);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof PositionInput>(k: K, value: PositionInput[K]) => setV((p) => ({ ...p, [k]: value }));
  const num = (s: string) => (s === "" ? null : Math.max(0, Math.floor(Number(s))));
  const technical = v.interview_types !== "hr";
  const hr = v.interview_types !== "technical";
  const problems = positionProblems(v);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problems.length) return setError(problems.join(" "));
    setError(null);
    setSaving(true);
    try {
      const body: PositionInput = technical ? v : { ...v, coding_count: 0, scenario_count: 0 };
      await onSubmit({ ...body, coding_category: body.coding_count ? body.coding_category : null,
        coding_language: body.coding_count ? body.coding_language : null,
        coding_difficulty: body.coding_count ? body.coding_difficulty : null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the position.");
    } finally { setSaving(false); }
  }

  const groups = Array.from(new Set(options.specializations.map((s) => s.category)));

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {locked && (
        <p className="rounded-control border border-sand-dark/60 bg-sand/40 p-3 text-sm">
          Interviews have started for this position, so the interview format is locked. You can still change the
          description, targets and review thresholds.
        </p>
      )}
      <section className="card space-y-4 p-6">
        <h2 className="font-serif text-xl">The role</h2>
        <Field id="title" label="Job title">
          <input id="title" className={inputCls} value={v.title} maxLength={160} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Backend Engineer (Payments)" />
        </Field>
        <Field id="description" label="Job description">
          <textarea id="description" rows={8} className={inputCls} value={v.description} maxLength={12000}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Paste the job description. The AI uses it to write questions, coding tasks and scenarios that fit this role." />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="spec" label="Field">
            <select id="spec" className={selectCls} value={v.specialization_slug} disabled={locked} onChange={(e) => set("specialization_slug", e.target.value)}>
              {groups.map((g) => (
                <optgroup key={g} label={g}>
                  {options.specializations.filter((s) => s.category === g).map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
                </optgroup>
              ))}
            </select>
          </Field>
          <Field id="level" label="Seniority">
            <select id="level" className={selectCls} value={v.level} disabled={locked} onChange={(e) => set("level", e.target.value as PositionInput["level"])}>
              {LEVELS.map((l) => <option key={l} value={l} className="capitalize">{l[0].toUpperCase() + l.slice(1)}</option>)}
            </select>
          </Field>
          <Field id="language" label="Interview language">
            <select id="language" className={selectCls} value={v.language} disabled={locked} onChange={(e) => set("language", e.target.value as "en" | "ar")}>
              <option value="en">English</option><option value="ar">Arabic</option>
            </select>
          </Field>
        </div>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-serif text-xl">Interviews</h2>
        <fieldset disabled={locked} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="types" label="Interview types">
              <select id="types" className={selectCls} value={v.interview_types} onChange={(e) => set("interview_types", e.target.value as PositionInput["interview_types"])}>
                <option value="both">Technical and HR</option>
                <option value="technical">Technical only</option>
                <option value="hr">HR only</option>
              </select>
            </Field>
            {v.interview_types === "both" && (
              <Field id="mode" label="Scheduling">
                <select id="mode" className={selectCls} value={v.schedule_mode} onChange={(e) => set("schedule_mode", e.target.value as PositionInput["schedule_mode"])}>
                  <option value="back_to_back">One sitting: HR starts right after the technical interview</option>
                  <option value="separate">Separate times for each interview</option>
                </select>
              </Field>
            )}
            <Field id="difficulty" label="Difficulty">
              <select id="difficulty" className={selectCls} value={v.difficulty} onChange={(e) => set("difficulty", e.target.value as PositionInput["difficulty"])}>
                <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option><option value="adaptive">Adaptive</option>
              </select>
            </Field>
            <Field id="source" label="Questions">
              <select id="source" className={selectCls} value={v.question_source} onChange={(e) => set("question_source", e.target.value as PositionInput["question_source"])}>
                <option value="ai">AI writes them from the job description</option>
                <option value="mixed">Our questions first, AI fills the rest</option>
                <option value="company">Only our questions</option>
              </select>
            </Field>
          </div>
          {technical && (
            <div className="grid gap-4 sm:grid-cols-4">
              <Field id="tq" label="Technical questions">
                <input id="tq" type="number" min={3} max={10} className={inputCls} value={v.technical_questions} onChange={(e) => set("technical_questions", num(e.target.value) ?? 3)} />
              </Field>
              <Field id="td" label="Technical minutes">
                <input id="td" type="number" min={10} max={180} className={inputCls} value={v.technical_duration_min} onChange={(e) => set("technical_duration_min", num(e.target.value) ?? 45)} />
              </Field>
              <Field id="sc" label="Scenario simulations">
                <input id="sc" type="number" min={0} max={3} className={inputCls} value={v.scenario_count} onChange={(e) => set("scenario_count", num(e.target.value) ?? 0)} />
              </Field>
              <Field id="cc" label="Live coding tasks">
                <input id="cc" type="number" min={0} max={3} className={inputCls} value={v.coding_count} onChange={(e) => set("coding_count", num(e.target.value) ?? 0)} />
              </Field>
            </div>
          )}
          {technical && v.coding_count > 0 && (
            <div className="grid gap-4 rounded-control border border-border bg-cream/50 p-4 sm:grid-cols-3">
              <Field id="ccat" label="Coding assessment type">
                <select id="ccat" className={selectCls} value={v.coding_category ?? ""} onChange={(e) => set("coding_category", e.target.value)}>
                  {options.coding_categories.map((c) => <option key={c.key} value={c.key} title={c.description}>{c.label}</option>)}
                </select>
              </Field>
              <Field id="clang" label="Language">
                <select id="clang" className={selectCls} value={v.coding_language ?? ""} onChange={(e) => set("coding_language", e.target.value)}>
                  {options.coding_languages.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </Field>
              <Field id="cdiff" label="Coding difficulty">
                <select id="cdiff" className={selectCls} value={v.coding_difficulty ?? "medium"} onChange={(e) => set("coding_difficulty", e.target.value as "easy" | "medium" | "hard")}>
                  <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
                </select>
              </Field>
              <p className="text-xs text-navy/70 sm:col-span-3">
                {options.coding_categories.find((c) => c.key === v.coding_category)?.description}
              </p>
            </div>
          )}
          {hr && (
            <div className="grid gap-4 sm:grid-cols-4">
              <Field id="hq" label="HR questions">
                <input id="hq" type="number" min={3} max={10} className={inputCls} value={v.hr_questions} onChange={(e) => set("hr_questions", num(e.target.value) ?? 3)} />
              </Field>
              <Field id="hd" label="HR minutes">
                <input id="hd" type="number" min={10} max={120} className={inputCls} value={v.hr_duration_min} onChange={(e) => set("hr_duration_min", num(e.target.value) ?? 30)} />
              </Field>
            </div>
          )}
        </fieldset>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-serif text-xl">Targets</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="expected" label="Expected applicants">
            <input id="expected" type="number" min={1} className={inputCls} value={v.expected_applicants ?? ""} onChange={(e) => set("expected_applicants", num(e.target.value))} />
          </Field>
          <Field id="accept" label="Applicants to accept (pass screening)">
            <input id="accept" type="number" min={1} className={inputCls} value={v.accept_count ?? ""} onChange={(e) => set("accept_count", num(e.target.value))} />
          </Field>
        </div>
        <p className="text-xs text-navy/70">The dashboard highlights this many top applicants.</p>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-serif text-xl">Integrity and review</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="warn" label="Warnings before the interview ends">
            <input id="warn" type="number" min={1} max={20} className={inputCls} value={v.max_warnings} disabled={locked} onChange={(e) => set("max_warnings", num(e.target.value) ?? 5)} />
          </Field>
          <Field id="acc" label="Review if accuracy is at least (%)">
            <input id="acc" type="number" min={0} max={100} className={inputCls} value={v.review_accuracy_threshold} onChange={(e) => set("review_accuracy_threshold", num(e.target.value) ?? 70)} />
          </Field>
          <Field id="sus" label="…and cheating suspicion at least (%)">
            <input id="sus" type="number" min={0} max={100} className={inputCls} value={v.review_integrity_threshold} onChange={(e) => set("review_integrity_threshold", num(e.target.value) ?? 50)} />
          </Field>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={v.require_camera} disabled={locked} onChange={(e) => setV((p) => ({ ...p, require_camera: e.target.checked, record_video: e.target.checked && p.record_video }))} />
          <span>
            Require the camera: warn when no face is visible, someone else appears, the applicant looks away or the camera is
            covered. Leaving the window, pasting and developer tools are always watched.
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={v.record_video} disabled={locked || !v.require_camera} onChange={(e) => set("record_video", e.target.checked)} />
          <span>
            Record the camera during interviews. A recording is kept only when an applicant scores at or above the
            accuracy threshold <em>and</em> reaches the suspicion threshold, so a person can review it; otherwise it is deleted.
          </span>
        </label>
      </section>

      <ErrorNote>{error}</ErrorNote>
      <button type="submit" disabled={saving} className="btn-primary disabled:opacity-60">{saving ? "Saving…" : submitLabel}</button>
    </form>
  );
}
