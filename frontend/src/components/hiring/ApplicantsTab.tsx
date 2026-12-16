"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CalendarClock, FileSpreadsheet, Link2, UserPlus } from "lucide-react";
import { inputCls } from "@/components/AuthShell";
import { ApiError } from "@/lib/api";
import { org, STATUS_LABEL, when, type Applicant, type ImportResult } from "@/lib/hiring";
import { Badge, ErrorNote, Loading } from "./ui";

export function ApplicantsTab({ positionId, getToken, selected, setSelected, onSchedule }: {
  positionId: string; getToken: () => Promise<string>;
  selected: Set<string>; setSelected: (s: Set<string>) => void; onSchedule: () => void;
}) {
  const [list, setList] = useState<Applicant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState("");
  const [one, setOne] = useState({ full_name: "", email: "", phone: "", cv_url: "" });
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    try { setList(await org.applicants(positionId, await getToken())); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load applicants."); }
  }, [positionId, getToken]);
  useEffect(() => { void load(); }, [load]);

  async function run(fn: (t: string) => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(await getToken()); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  const shown = (list ?? []).filter((a) => !q || `${a.full_name} ${a.email}`.toLowerCase().includes(q.toLowerCase()));
  const allChecked = shown.length > 0 && shown.every((a) => selected.has(a.id));
  const toggle = (id: string) => { const n = new Set(selected); if (n.has(id)) n.delete(id); else n.add(id); setSelected(n); };

  return (
    <div className="space-y-6">
      <section className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5">
          <h3 className="flex items-center gap-2 font-semibold"><FileSpreadsheet size={18} aria-hidden /> Import a file</h3>
          <p className="mt-1 text-xs text-navy/70">
            In Google Forms open <em>Responses → Link to Sheets</em>, then <em>File → Download → CSV</em>. Name, email, phone
            and CV columns are found automatically (English or Arabic headers); every other column is kept too.
          </p>
          <label className="btn-outline mt-3 cursor-pointer">
            Choose CSV file
            <input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" className="sr-only" disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(async (t) => setResult(await org.importFile(positionId, f, t))); }} />
          </label>
        </div>
        <form className="card p-5" onSubmit={(e) => { e.preventDefault(); if (sheet.trim()) void run(async (t) => { setResult(await org.importSheet(positionId, sheet.trim(), t)); setSheet(""); }); }}>
          <h3 className="flex items-center gap-2 font-semibold"><Link2 size={18} aria-hidden /> Import from a Google Sheet</h3>
          <p className="mt-1 text-xs text-navy/70">Paste the link of the form&apos;s response sheet. Share it as &quot;Anyone with the link can view&quot; first.</p>
          <input className={`${inputCls} mt-3`} value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" aria-label="Google Sheet link" />
          <button type="submit" disabled={busy || !sheet.trim()} className="btn-outline mt-3 disabled:opacity-50">Import</button>
        </form>
        <form className="card p-5" onSubmit={(e) => {
          e.preventDefault();
          void run(async (t) => { await org.addApplicant(positionId, { full_name: one.full_name, email: one.email, phone: one.phone || null, cv_url: one.cv_url || null }, t); setOne({ full_name: "", email: "", phone: "", cv_url: "" }); });
        }}>
          <h3 className="flex items-center gap-2 font-semibold"><UserPlus size={18} aria-hidden /> Add one applicant</h3>
          <div className="mt-3 space-y-2">
            <input className={inputCls} required value={one.full_name} onChange={(e) => setOne({ ...one, full_name: e.target.value })} placeholder="Full name" aria-label="Full name" />
            <input className={inputCls} required type="email" value={one.email} onChange={(e) => setOne({ ...one, email: e.target.value })} placeholder="Email" aria-label="Email" />
            <input className={inputCls} value={one.cv_url} onChange={(e) => setOne({ ...one, cv_url: e.target.value })} placeholder="CV link (optional)" aria-label="CV link" />
          </div>
          <button type="submit" disabled={busy} className="btn-outline mt-3 disabled:opacity-50">Add</button>
        </form>
      </section>

      {result && (
        <div role="status" className="rounded-control border border-success/40 bg-success/5 p-4 text-sm">
          <p><strong>{result.created}</strong> added, {result.skipped} skipped, from {result.total_rows} rows.</p>
          {Object.keys(result.columns).length > 0 && (
            <p className="mt-1 text-xs text-navy/75">Columns used: {Object.entries(result.columns).map(([k, v]) => `${k} ← "${v}"`).join(", ")}</p>
          )}
          {result.errors.length > 0 && (
            <details className="mt-2"><summary className="cursor-pointer text-xs">Why rows were skipped</summary>
              <ul className="mt-1 list-disc pl-5 text-xs">{result.errors.slice(0, 30).map((er, i) => <li key={i}>{er}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search applicants" aria-label="Search applicants"
            className="w-64 rounded-control border border-border bg-white px-3 py-2 text-sm" />
          <button type="button" disabled={selected.size === 0} onClick={onSchedule} className="btn-primary disabled:opacity-50">
            <CalendarClock size={16} aria-hidden /> Schedule {selected.size || ""} selected
          </button>
        </div>
        {!list ? <Loading /> : (
          <div className="card mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-navy/60">
                <tr>
                  <th className="p-3"><input type="checkbox" aria-label="Select all shown" checked={allChecked}
                    onChange={() => { const n = new Set(selected); shown.forEach((a) => allChecked ? n.delete(a.id) : n.add(a.id)); setSelected(n); }} /></th>
                  <th className="p-3">Applicant</th><th className="p-3">CV</th><th className="p-3">Interview</th><th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((a) => {
                  const inv = a.invitations[0];
                  return (
                    <tr key={a.id} className="border-b border-border/60 last:border-0">
                      <td className="p-3"><input type="checkbox" aria-label={`Select ${a.full_name}`} checked={selected.has(a.id)} onChange={() => toggle(a.id)} /></td>
                      <td className="p-3">
                        <Link href={`/company/applicants/${a.id}`} className="font-medium hover:underline">{a.full_name}</Link>
                        <p className="text-xs text-navy/60">{a.email}{a.phone ? ` · ${a.phone}` : ""}</p>
                      </td>
                      <td className="p-3 text-xs">
                        {a.cv_url ? <a href={a.cv_url} target="_blank" rel="noreferrer noopener" className="underline">Open</a> : a.has_cv_text ? "Uploaded" : "—"}
                      </td>
                      <td className="p-3 text-xs">{inv ? <>{when(inv.starts_at)}<br /><span className="text-navy/60">{inv.status} · email {inv.email_status}</span></> : "Not scheduled"}</td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={a.status === "completed" ? "good" : a.status === "needs_review" ? "warn" : "neutral"}>{STATUS_LABEL[a.status] ?? a.status}</Badge>
                          {a.flags.length > 0 && <Badge tone="bad" >{a.flags.length} flag{a.flags.length > 1 ? "s" : ""}</Badge>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {shown.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-navy/70">No applicants yet. Import your form responses above.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
