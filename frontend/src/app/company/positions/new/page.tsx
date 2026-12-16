"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PositionForm } from "@/components/hiring/PositionForm";
import { CompanyShell, ErrorNote, Loading, useCompanyToken } from "@/components/hiring/ui";
import { ApiError } from "@/lib/api";
import { org, type Options } from "@/lib/hiring";

export default function NewPosition() {
  const router = useRouter();
  const { token, get } = useCompanyToken();
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    org.options(token).then(setOptions).catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load the form."));
  }, [token]);

  return (
    <CompanyShell title="New position" back={{ href: "/company", label: "Positions" }}>
      <ErrorNote>{error}</ErrorNote>
      {!options && !error && <Loading />}
      {options && (
        <PositionForm options={options} submitLabel="Create position" onSubmit={async (v) => {
          try {
            const p = await org.createPosition(v, await get());
            router.push(`/company/positions/${p.id}?tab=questions`);
          } catch (e) { throw new Error(e instanceof ApiError ? e.message : "Couldn't create the position."); }
        }} />
      )}
    </CompanyShell>
  );
}
