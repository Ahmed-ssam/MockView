"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Plus, Users } from "lucide-react";
import { Badge, CompanyShell, ErrorNote, Loading, Stat, useCompanyToken } from "@/components/hiring/ui";
import { ApiError } from "@/lib/api";
import { KIND_LABEL, org, when, type OrgMe, type Position } from "@/lib/hiring";

export default function CompanyHome() {
  const router = useRouter();
  const { token } = useCompanyToken();
  const [me, setMe] = useState<OrgMe | null>(null);
  const [positions, setPositions] = useState<Position[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const m = await org.me(token);
        if (!m.organization) return router.replace("/company/setup");
        setMe(m);
        setPositions(await org.positions(token));
      } catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load your company."); }
    })();
  }, [token, router]);

  const o = me?.organization;
  return (
    <CompanyShell title={o ? o.name : "Company workspace"}
      actions={o && <Link href="/company/positions/new" className="btn-primary"><Plus size={16} aria-hidden /> New position</Link>}>
      <ErrorNote>{error}</ErrorNote>
      {!positions && !error && <Loading />}
      {o && positions && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Open positions" value={positions.filter((p) => p.status === "open").length} hint={`${positions.length} in total`} />
            <Stat label="Applicants" value={o.applicants} />
            <Stat label="Invitation email" value={me?.email_configured ? "Ready" : "Manual codes"}
              hint={me?.email_configured ? "Invitations are emailed automatically" : "No mail server is set up; you share codes yourself"} />
          </div>
          <h2 className="mt-8 font-serif text-xl">Positions</h2>
          {positions.length === 0 ? (
            <div className="card mt-3 p-8 text-center">
              <p className="text-sm text-navy/75">Create your first position: add the job title and description, choose the interviews, then import applicants.</p>
              <Link href="/company/positions/new" className="btn-primary mt-4">Create a position</Link>
            </div>
          ) : (
            <ul className="mt-3 grid gap-4 md:grid-cols-2">
              {positions.map((p) => (
                <li key={p.id}>
                  <Link href={`/company/positions/${p.id}`} className="card block p-5 transition hover:border-slate-blue">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold">{p.title}</p>
                        <p className="mt-0.5 text-xs text-navy/70">{p.specialization_name} · {p.level} · {KIND_LABEL[p.interview_types]}</p>
                      </div>
                      <Badge tone={p.status === "open" ? "good" : p.status === "closed" ? "neutral" : "warn"}>{p.status}</Badge>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-4 text-xs text-navy/75">
                      <span className="inline-flex items-center gap-1"><Users size={14} aria-hidden /> {p.applicants} applicants{p.expected_applicants ? ` of ${p.expected_applicants} expected` : ""}</span>
                      {p.accept_count && <span>Accepting {p.accept_count}</span>}
                      <span>{p.applicant_status.completed ?? 0} completed</span>
                      <span>Updated {when(p.updated_at)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </CompanyShell>
  );
}
