"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ApplicantsTab } from "@/components/hiring/ApplicantsTab";
import { DashboardTab } from "@/components/hiring/DashboardTab";
import { DEFAULT_POSITION, PositionForm } from "@/components/hiring/PositionForm";
import { QuestionsTab } from "@/components/hiring/QuestionsTab";
import { ScheduleTab } from "@/components/hiring/ScheduleTab";
import { Badge, CompanyShell, ErrorNote, Loading, Tabs, useCompanyToken } from "@/components/hiring/ui";
import { ApiError } from "@/lib/api";
import { KIND_LABEL, org, type Options, type Position, type PositionInput } from "@/lib/hiring";

type Tab = "dashboard" | "applicants" | "questions" | "schedule" | "settings";
const TABS: { key: Tab; label: string }[] = [
  { key: "dashboard", label: "Dashboard" }, { key: "applicants", label: "Applicants" }, { key: "questions", label: "Questions" },
  { key: "schedule", label: "Schedule & invite" }, { key: "settings", label: "Settings" },
];

function PositionPage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { token, get } = useCompanyToken();
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "dashboard");
  const [pos, setPos] = useState<Position | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (t: string) => {
    try {
      const [p, o] = await Promise.all([org.position(id, t), org.options(t)]);
      setPos(p); setOptions(o);
    } catch (e) { setError(e instanceof ApiError ? (e.status === 404 ? "This position doesn't exist." : e.message) : "Couldn't load the position."); }
  }, [id]);
  useEffect(() => { if (token) void load(token); }, [token, load]);

  function go(t: Tab) {
    setTab(t);
    router.replace(`/company/positions/${id}?tab=${t}`, { scroll: false });
  }

  async function status(s: "draft" | "open" | "closed") {
    setBusy(true);
    try { setPos(await org.setStatus(id, s, await get())); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't change the status."); }
    finally { setBusy(false); }
  }

  const locked = !!pos && Object.entries(pos.applicant_status).some(([k, n]) => n > 0 && ["in_progress", "completed", "needs_review", "disqualified"].includes(k));

  return (
    <CompanyShell back={{ href: "/company", label: "Positions" }} title={pos?.title ?? "Position"}
      actions={pos && (
        <>
          <Badge tone={pos.status === "open" ? "good" : pos.status === "closed" ? "neutral" : "warn"}>{pos.status}</Badge>
          {pos.status !== "open" && <button type="button" disabled={busy} className="btn-outline" onClick={() => status("open")}>Open position</button>}
          {pos.status === "open" && <button type="button" disabled={busy} className="btn-outline" onClick={() => { if (confirm("Close this position? Applicants can no longer start interviews.")) void status("closed"); }}>Close position</button>}
        </>
      )}>
      <ErrorNote>{error}</ErrorNote>
      {!pos && !error && <Loading />}
      {pos && options && (
        <>
          <p className="-mt-3 mb-5 text-sm text-navy/70">
            {pos.specialization_name} · {pos.level} · {KIND_LABEL[pos.interview_types]}
            {pos.interview_types === "both" ? (pos.schedule_mode === "back_to_back" ? " back to back" : " at separate times") : ""}
            {pos.coding_count ? ` · ${pos.coding_count} live coding` : ""}{pos.scenario_count ? ` · ${pos.scenario_count} scenario` : ""}
          </p>
          <Tabs tabs={TABS} value={tab} onChange={go} />
          <div className="mt-6">
            {tab === "dashboard" && <DashboardTab positionId={id} getToken={get} />}
            {tab === "applicants" && <ApplicantsTab positionId={id} getToken={get} selected={selected} setSelected={setSelected} onSchedule={() => go("schedule")} />}
            {tab === "questions" && <QuestionsTab position={pos} options={options} getToken={get} />}
            {tab === "schedule" && <ScheduleTab position={pos} getToken={get} selected={selected} setSelected={setSelected} />}
            {tab === "settings" && (
              <PositionForm key={pos.updated_at} options={options} initial={pick(pos)} locked={locked} submitLabel="Save changes"
                onSubmit={async (v) => {
                  try { setPos(await org.updatePosition(id, v, await get())); }
                  catch (e) { throw new Error(e instanceof ApiError ? e.message : "Couldn't save."); }
                }} />
            )}
          </div>
        </>
      )}
    </CompanyShell>
  );
}

function pick(p: Position): PositionInput {
  const out = { ...DEFAULT_POSITION };
  for (const k of Object.keys(DEFAULT_POSITION) as (keyof PositionInput)[]) (out as Record<string, unknown>)[k] = p[k];
  return out;
}

export default function Page() {
  return <Suspense fallback={<Loading />}><PositionPage /></Suspense>;
}
