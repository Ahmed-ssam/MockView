"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Flame, LineChart, Target } from "lucide-react";
import { api, type ProgressData } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";

/** Dashboard shortcuts to the daily challenge and progress tracking, with this week's numbers. */
export function PracticeStrip() {
  const [p, setP] = useState<ProgressData | null>(null);
  useEffect(() => { void getAccessToken().then((t) => { if (t) api.progress(t).then(setP).catch(() => undefined); }); }, []);
  const g = p?.goal, w = p?.week;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Link href="/challenge" className="card flex items-center gap-4 p-5 transition hover:border-slate-blue">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sand/60"><Flame size={22} aria-hidden /></span>
        <span className="min-w-0">
          <span className="block font-semibold">Daily interview challenge</span>
          <span className="block text-sm text-navy/70">
            {p ? (p.streak.active_today ? `Done today · ${p.streak.current}-day streak` : p.streak.current ? `Keep your ${p.streak.current}-day streak going` : "One question, five minutes, a new one every day")
              : "One question, five minutes, a new one every day"}
          </span>
        </span>
      </Link>
      <Link href="/progress" className="card flex items-center gap-4 p-5 transition hover:border-slate-blue">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-blue/50"><LineChart size={22} aria-hidden /></span>
        <span className="min-w-0">
          <span className="block font-semibold">Progress tracking</span>
          <span className="flex flex-wrap items-center gap-x-3 text-sm text-navy/70">
            {g && w ? (<>
              <span className="inline-flex items-center gap-1"><Target size={13} aria-hidden /> {w.interviews}/{g.weekly_interviews} interviews</span>
              <span>{w.challenges}/{g.weekly_challenges} challenges this week</span>
            </>) : "Streaks, weekly goals and how each skill is improving"}
          </span>
        </span>
      </Link>
    </div>
  );
}
