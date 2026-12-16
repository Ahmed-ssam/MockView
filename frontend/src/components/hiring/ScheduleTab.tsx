"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Mail, RotateCcw, ShieldOff } from "lucide-react";
import { Field, inputCls } from "@/components/AuthShell";
import { ApiError } from "@/lib/api";
import { KIND_LABEL, org, when, type Applicant, type Position, type SendResult } from "@/lib/hiring";
import { Badge, ErrorNote, Loading } from "./ui";

const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

export function ScheduleTab({ position, getToken, selected, setSelected }: {
  position: Position; getToken: () => Promise<string>; selected: Set<string>; setSelected: (s: Set<string>) => void;
}) {
  const [list, setList] = useState<Applicant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tech, setTech] = useState("");
  const [hr, setHr] = useState("");
  const [group, setGroup] = useState("");
  const [stagger, setStagger] = useState(0);
  const [early, setEarly] = useState(15);
  const [grace, setGrace] = useState(30);
  const [sent, setSent] = useState<SendResult | null>(null);

  const separate = position.interview_types === "both" && position.schedule_mode === "separate";
  const firstKind = position.interview_types === "hr" ? "hr" : "technical";

  const load = useCallback(async () => {
    try { setList(await org.applicants(position.id, await getToken())); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load applicants."); }
  }, [position.id, getToken]);
  useEffect(() => { void load(); }, [load]);

  async function run(fn: (t: string) => Promise<void>) {
    setBusy(true); setError(null); setNote(null);
    try { await fn(await getToken()); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  function schedule(e: React.FormEvent) {
    e.preventDefault();
    const first = firstKind === "hr" ? hr || tech : tech;
    if (!first) return setError("Choose the interview date and time.");
    if (separate && !hr) return setError("Choose a time for the HR interview too.");
    void run(async (t) => {
      const body = {
        applicant_ids: Array.from(selected), group_label: group.trim() || null, stagger_min: stagger,
        join_early_min: early, late_grace_min: grace,
        technical_at: firstKind === "technical" ? toIso(tech) : null,
        hr_at: firstKind === "hr" ? toIso(first) : separate ? toIso(hr) : null,
      };
      const r = await org.schedule(position.id, body, t);
      setNote(`${r.created} scheduled, ${r.updated} moved${r.locked ? `, ${r.locked} not changed because they already started` : ""}. Now send the invitations.`);
      setSelected(new Set());
    });
  }

  const invitations = (list ?? []).flatMap((a) => a.invitations.map((i) => ({ ...i, applicant: a })));
  const unsent = invitations.filter((i) => ["none", "failed"].includes(i.email_status) && !["revoked", "completed"].includes(i.status)).length;
  const codesCsv = sent?.manual.map((m) => `${m.applicant},${m.email},${m.code},${m.starts_at}`).join("\n") ?? "";

  return (
    <div className="space-y-6">
      <form onSubmit={schedule} className="card space-y-4 p-6">
        <h2 className="font-serif text-xl">Schedule interviews</h2>
        <p className="text-sm text-navy/75">
          {selected.size
            ? <>Scheduling <strong>{selected.size}</strong> selected applicant{selected.size > 1 ? "s" : ""}. Everyone gets the same time unless you stagger them.</>
            : <>Select applicants on the Applicants tab (one or a whole group), then choose a time here.</>}
          {" "}{KIND_LABEL[position.interview_types]}{position.interview_types === "both" && !separate ? " in one sitting: the HR interview starts as soon as the technical one ends." : "."}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {firstKind === "technical" && (
            <Field id="tech" label={position.interview_types === "both" ? "Technical interview starts" : "Interview starts"}>
              <input id="tech" type="datetime-local" className={inputCls} value={tech} onChange={(e) => setTech(e.target.value)} />
            </Field>
          )}
          {(separate || firstKind === "hr") && (
            <Field id="hr" label="HR interview starts">
              <input id="hr" type="datetime-local" className={inputCls} value={hr} onChange={(e) => setHr(e.target.value)} />
            </Field>
          )}
          <Field id="group" label="Group name (optional)">
            <input id="group" className={inputCls} value={group} maxLength={80} onChange={(e) => setGroup(e.target.value)} placeholder="e.g. Batch 1" />
          </Field>
          <Field id="stagger" label="Minutes between applicants (0 = all at once)">
            <input id="stagger" type="number" min={0} max={240} className={inputCls} value={stagger} onChange={(e) => setStagger(Math.max(0, Number(e.target.value) || 0))} />
          </Field>
          <Field id="early" label="Can join this many minutes early">
            <input id="early" type="number" min={0} max={120} className={inputCls} value={early} onChange={(e) => setEarly(Math.max(0, Number(e.target.value) || 0))} />
          </Field>
          <Field id="grace" label="Can start up to this many minutes late">
            <input id="grace" type="number" min={5} max={240} className={inputCls} value={grace} onChange={(e) => setGrace(Math.max(5, Number(e.target.value) || 5))} />
          </Field>
        </div>
        <p className="text-xs text-navy/60">Times are in your computer&apos;s time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
        <button type="submit" disabled={busy || selected.size === 0} className="btn-primary disabled:opacity-50">Schedule</button>
      </form>

      <section className="card space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-xl">Invitations</h2>
          <button type="button" disabled={busy || unsent === 0} className="btn-primary disabled:opacity-50"
            onClick={() => run(async (t) => { const r = await org.send(position.id, {}, t); setSent(r);
              setNote(r.smtp_configured ? `${r.queued} invitation email${r.queued === 1 ? "" : "s"} sent.` : `${r.manual.length} invitation code${r.manual.length === 1 ? "" : "s"} ready to share.`); })}>
            <Mail size={16} aria-hidden /> Send {unsent || ""} invitation{unsent === 1 ? "" : "s"}
          </button>
        </div>
        <p className="text-sm text-navy/75">
          Each email has the date and time, a personal invitation code and a link to download the MockView app. On the day,
          the applicant enters the code, confirms a one-time code sent to the same email, and the invitation is locked to
          that computer, so it can&apos;t be used twice or passed to someone else.
        </p>
        {note && <p role="status" className="rounded-control border border-success/40 bg-success/5 px-3 py-2 text-sm">{note}</p>}
        <ErrorNote>{error}</ErrorNote>
        {sent && !sent.smtp_configured && sent.manual.length > 0 && (
          <div className="rounded-control border border-sand-dark/60 bg-sand/30 p-4">
            <p className="text-sm font-medium">No mail server is set up, so share these codes yourself (shown once).</p>
            <button type="button" className="btn-outline mt-2" onClick={() => navigator.clipboard?.writeText(`name,email,code,starts_at\n${codesCsv}`)}>
              <Copy size={14} aria-hidden /> Copy all as CSV
            </button>
            <ul className="mt-3 space-y-2 text-sm">
              {sent.manual.map((m) => (
                <li key={m.invitation_id} className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-white p-2">
                  <span>{m.applicant} <span className="text-navy/60">· {m.email} · {when(m.starts_at)}</span></span>
                  <span className="flex items-center gap-2">
                    <code className="rounded bg-cream-200 px-2 py-0.5 font-mono text-xs">{m.code}</code>
                    <button type="button" className="text-xs underline" onClick={() => navigator.clipboard?.writeText(m.message)}>Copy message</button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!list ? <Loading /> : invitations.length === 0 ? <p className="text-sm text-navy/70">Nothing scheduled yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-navy/60">
                <tr><th className="p-2">Applicant</th><th className="p-2">When</th><th className="p-2">Group</th><th className="p-2">Status</th><th className="p-2">Actions</th></tr>
              </thead>
              <tbody>
                {invitations.map((i) => (
                  <tr key={i.id} className="border-b border-border/60 last:border-0">
                    <td className="p-2">{i.applicant.full_name}<p className="text-xs text-navy/60">{i.applicant.email}</p></td>
                    <td className="p-2 text-xs">{when(i.starts_at)} · {i.duration_min} min<br /><span className="text-navy/60">{KIND_LABEL[i.kinds]}</span></td>
                    <td className="p-2 text-xs">{i.group_label ?? "—"}</td>
                    <td className="p-2"><div className="flex flex-wrap gap-1">
                      <Badge tone={i.status === "completed" ? "good" : ["revoked", "terminated", "expired"].includes(i.status) ? "bad" : "neutral"}>{i.status}</Badge>
                      <Badge tone="info">email {i.email_status}</Badge>
                    </div></td>
                    <td className="p-2">
                      <div className="flex flex-wrap gap-2 text-xs">
                        <button type="button" className="inline-flex items-center gap-1 underline disabled:opacity-40" disabled={busy || ["completed", "revoked"].includes(i.status)}
                          onClick={() => run(async (t) => { const r = await org.send(position.id, { invitation_ids: [i.id], resend: true }, t); setSent(r); setNote("A new code was issued; the old one no longer works."); })}>
                          <RotateCcw size={12} aria-hidden /> Resend
                        </button>
                        <button type="button" className="inline-flex items-center gap-1 underline disabled:opacity-40" disabled={busy || !i.verified_at}
                          onClick={() => { if (confirm("Let this applicant verify again on a different computer?")) void run(async (t) => { await org.resetDevice(i.id, t); setNote("The applicant can now verify on another computer."); }); }}>
                          Reset device
                        </button>
                        <button type="button" className="inline-flex items-center gap-1 text-danger underline disabled:opacity-40" disabled={busy || ["completed", "revoked"].includes(i.status)}
                          onClick={() => { if (confirm("Revoke this invitation? Its code stops working immediately.")) void run(async (t) => { await org.revoke(i.id, t); }); }}>
                          <ShieldOff size={12} aria-hidden /> Revoke
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
