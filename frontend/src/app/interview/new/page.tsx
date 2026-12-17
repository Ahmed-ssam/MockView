"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyBanner } from "@/components/KeyBanner";
import { SpecializationStep } from "@/components/interview/SpecializationStep";
import { ConfigStep } from "@/components/interview/ConfigStep";
import { InterviewerStep } from "@/components/interview/InterviewerStep";
import { DEFAULT_CONFIG, interviewConfigSchema, type InterviewConfig } from "@/lib/interviewConfig";
import { voiceSupport } from "@/lib/voice";
import { Faces } from "@/components/panels";
import { PageHeader } from "@/components/shell/PageHeader";

type Draft = Partial<InterviewConfig>;
type Persisted = { step: 1 | 2 | 3; draft: Draft; specializationName?: string };
const KEY = "mockview:new-interview";

function load(): Persisted | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Persisted) : null;
  } catch {
    return null; // storage can be unavailable; the wizard works without it
  }
}

export default function NewInterviewPage() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<Draft>({ ...DEFAULT_CONFIG });
  const [specName, setSpecName] = useState<string | undefined>();
  const [errors, setErrors] = useState<Partial<Record<keyof InterviewConfig, string>>>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = load();
    if (saved) {
      setStep(saved.step);
      setDraft({ ...DEFAULT_CONFIG, ...saved.draft });
      setSpecName(saved.specializationName);
    } else {
      // A spoken interview is the default whenever this browser can both speak and listen.
      const v = voiceSupport();
      if (v.stt && v.tts) setDraft((d) => ({ ...d, mode: "voice" }));
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ step, draft, specializationName: specName } satisfies Persisted));
    } catch { /* ignore */ }
  }, [ready, step, draft, specName]);

  const set = useCallback((patch: Draft) => {
    setDraft((d) => ({ ...d, ...patch }));
    // Clear a field's validation message as soon as the user changes that field.
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch) as (keyof InterviewConfig)[]) delete next[k];
      return next;
    });
  }, []);

  function goToInterviewer() {
    const parsed = interviewConfigSchema.safeParse(draft);
    if (!parsed.success) {
      const e: Partial<Record<keyof InterviewConfig, string>> = {};
      for (const issue of parsed.error.issues) e[issue.path[0] as keyof InterviewConfig] ??= issue.message;
      setErrors(e);
      return;
    }
    setErrors({});
    setStep(3);
    window.scrollTo({ top: 0 });
  }

  if (!ready) return null;

  return (
    <div>
      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <PageHeader crumbs={[{ href: "/dashboard", label: "Dashboard" }, { label: "New Interview" }]}
          title={step === 1 ? "What are you interviewing for?" : step === 2 ? "Set the scene" : "Meet your interviewer"}
          subtitle={step === 1 ? "Pick the specialization your questions will come from." : step === 2 ? "Level, difficulty and an optional resume or job description shape the questions." : "Each interviewer has a different style and voice."}
          actions={<Faces size={40} />} />
        <nav aria-label="Steps" className="mt-6">
          <ol className="grid grid-cols-3 gap-2 sm:gap-3">
            {["Field", "Configuration", "Interviewer"].map((label, i) => {
              const n = i + 1, done = step > n, on = step === n;
              return (
                <li key={label} aria-current={on ? "step" : undefined}
                  className={`flex items-center gap-2.5 rounded-full border px-3 py-2 text-xs font-medium sm:text-sm ${
                    on ? "border-navy bg-navy text-cream" : done ? "border-ocean/30 bg-ocean-50 text-navy" : "border-border bg-cream-50 text-navy/70"}`}>
                  <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    on ? "bg-sand text-navy" : done ? "bg-ocean text-white" : "bg-cream-200 text-navy/70"}`}>{done ? "✓" : n}</span>
                  <span className="truncate">{label}</span>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="mb-6 mt-4"><KeyBanner /></div>
        {step === 1 && (
          <SpecializationStep
            selectedSlug={draft.specialization_slug}
            onSelect={(s) => { set({ specialization_slug: s.slug }); setSpecName(s.name); }}
            onNext={() => { setStep(2); window.scrollTo({ top: 0 }); }}
          />
        )}
        {step === 2 && (
          <ConfigStep draft={draft} set={set} errors={errors}
            onBack={() => setStep(1)} onNext={goToInterviewer} />
        )}
        {step === 3 && (
          <InterviewerStep draft={draft} set={set} specializationName={specName} onBack={() => setStep(2)} />
        )}
      </main>
    </div>
  );
}
