"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Field, inputCls } from "@/components/AuthShell";
import { CompanyShell, ErrorNote, Loading, useCompanyToken } from "@/components/hiring/ui";
import { ApiError } from "@/lib/api";
import { org, type Organization } from "@/lib/hiring";

export default function CompanySetup() {
  const router = useRouter();
  const { token, get } = useCompanyToken();
  const [existing, setExisting] = useState<Organization | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [tz, setTz] = useState("UTC");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!token) return;
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    org.me(token).then((m) => {
      setExisting(m.organization);
      if (m.organization) { setName(m.organization.name); setWebsite(m.organization.website ?? ""); setTz(m.organization.timezone); }
    }).catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load your company."));
  }, [token]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setError("Enter your company's name.");
    setSaving(true);
    setError(null);
    try {
      const t = await get();
      const body = { name: name.trim(), website: website.trim() || null, timezone: tz };
      if (existing) await org.update(body, t); else await org.create(body, t);
      router.push("/company");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save.");
      setSaving(false);
    }
  }

  return (
    <CompanyShell title={existing ? "Company settings" : "Set up your company"} back={existing ? { href: "/company", label: "Positions" } : undefined}>
      {existing === undefined && !error ? <Loading /> : (
        <form onSubmit={save} className="card max-w-xl space-y-4 p-6" noValidate>
          {!existing && <p className="text-sm text-navy/75">Your company owns its positions, applicants and reports. You can invite colleagues later.</p>}
          <Field id="name" label="Company name">
            <input id="name" className={inputCls} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field id="website" label="Website (optional)">
            <input id="website" type="url" className={inputCls} value={website} maxLength={200} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
          </Field>
          <Field id="tz" label="Time zone for interview times">
            <input id="tz" className={inputCls} value={tz} maxLength={64} onChange={(e) => setTz(e.target.value)} />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <button type="submit" disabled={saving} className="btn-primary disabled:opacity-60">{saving ? "Saving…" : existing ? "Save" : "Create company"}</button>
        </form>
      )}
    </CompanyShell>
  );
}
