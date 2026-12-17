"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Eye, EyeOff, FlaskConical, Info, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { api, ApiError, type LocalSettings } from "@/lib/api";
import { useLocalMode } from "@/lib/localMode";
import { ApiKeyArt } from "@/components/art";
import { PageHeader } from "@/components/shell/PageHeader";

type Msg = { ok: boolean; text: string } | null;
const PREFERRED = "gemini-2.5-flash";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sand text-xs font-bold text-navy">{n}</span>
      <div className="min-w-0 flex-1">
        <h3 className="font-sans text-sm font-semibold">{title}</h3>
        <div className="mt-1 text-[13px] leading-relaxed text-navy/75">{children}</div>
      </div>
    </li>
  );
}

const Label = ({ htmlFor, title, hint }: { htmlFor: string; title: string; hint: string }) => (
  <div className="mb-2">
    <label htmlFor={htmlFor} className="block font-sans text-[15px] font-semibold text-navy">{title}</label>
    <p className="mt-0.5 text-xs text-navy/70">{hint}</p>
  </div>
);

export default function SettingsPage() {
  const local = useLocalMode();
  const [s, setS] = useState<LocalSettings | null>(null);
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState<"models" | "test" | "save" | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [showKey, setShowKey] = useState(false);

  const loadModels = useCallback(async (typed: string, current: string) => {
    setBusy("models"); setMsg(null);
    try {
      const r = await api.listModels({ api_key: typed || undefined });
      if (!r.ok) { setModels([]); setMsg({ ok: false, text: r.message }); return; }
      setModels(r.models);
      setModel(r.models.includes(current) ? current : r.models.includes(PREFERRED) ? PREFERRED : r.models[0]);
      setMsg({ ok: true, text: `${r.message} Pick one below.` });
    } catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Could not load the model list." }); }
    finally { setBusy(null); }
  }, []);

  useEffect(() => {
    if (!local) return;
    api.settings().then((v) => {
      setS(v); setModel(v.model);
      if (v.key_set) void loadModels("", v.model);
    }).catch((e) => setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Could not load settings." }));
  }, [local, loadModels]);

  async function run(kind: "test" | "save", fn: () => Promise<void>) {
    setBusy(kind); setMsg(null);
    try { await fn(); } catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Something went wrong." }); }
    setBusy(null);
  }
  const test = () => run("test", async () => { const r = await api.testKey({ api_key: key || undefined, model }); setMsg({ ok: r.ok, text: r.message }); });
  const save = () => run("save", async () => {
    const v = await api.saveSettings({ ...(key ? { api_key: key } : {}), model });
    setS(v); setKey(""); setMsg({ ok: true, text: "Saved on this computer. You're ready to start an interview." });
  });
  const remove = () => run("save", async () => { setS(await api.removeKey()); setModels([]); setMsg({ ok: true, text: "Key removed. MockView is back in demo mode." }); });

  const haveKey = !!key || !!s?.key_set;
  const canSave = !!model && (!!key || model !== s?.model) && (models.length === 0 || models.includes(model));
  const tone = msg ? (msg.ok ? "ok" : "bad") : "idle";

  return (
    <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <div className="relative">
        <PageHeader crumbs={[{ href: "/settings", label: "Settings" }, { label: "API Key" }]} title="API Key"
          subtitle="Connect your AI provider to run interviews and evaluations." />
        <ApiKeyArt className="pointer-events-none absolute -top-4 right-0 hidden h-40 w-auto md:block" />
      </div>
      <hr className="mt-8 border-border" />

      {local === false && (
        <p className="card mt-8 p-5 text-sm text-navy/80">Settings are only available when MockView runs on your own computer (local mode). This server uses its own configuration.</p>
      )}
      {local && (
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section aria-label="Connect your AI provider" className="space-y-7">
            <p className="chip w-fit border-border bg-cream-50 text-navy" aria-live="polite">
              <span aria-hidden className={`h-2 w-2 rounded-full ${s?.key_set ? "bg-success" : "bg-sand-dark"}`} />
              {s === null ? "Checking…" : s.key_set ? <>Real AI on · key {s.key_hint} · {s.model}</> : <>Demo mode · no key yet</>}
            </p>
            <div>
              <Label htmlFor="provider" title="AI Provider" hint="Choose the AI provider you want to use." />
              <div className="relative">
                <Sparkles size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-blue" aria-hidden />
                <select id="provider" className="field appearance-none pl-10 font-medium" value="gemini" disabled aria-describedby="provider-note">
                  <option value="gemini">Google Gemini</option>
                </select>
              </div>
              <p id="provider-note" className="mt-1.5 text-xs text-navy/70">MockView works with Google Gemini. Your own key, your own quota.</p>
            </div>

            <div>
              <Label htmlFor="key" title="API Key" hint="Enter your API key to connect your account." />
              <div className="relative">
                <input id="key" type={showKey ? "text" : "password"} autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)}
                  placeholder={s?.key_set ? `Saved key ${s.key_hint}. Paste a new one to replace it` : "Paste your API key here"}
                  className="field pr-11 font-mono tracking-wide" />
                <button type="button" onClick={() => setShowKey((v) => !v)} aria-pressed={showKey} aria-label={showKey ? "Hide key" : "Show key"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-navy/70 hover:bg-cream-200 hover:text-navy">
                  {showKey ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
                </button>
              </div>
              {key.trim().length > 0 && key.trim().length < 35 && (
                <p role="note" className="mt-2 rounded-control border border-sand-dark/60 bg-sand-50 px-3 py-2 text-xs text-navy">
                  This looks too short for a full key (yours is {key.trim().length} characters; a full key is about 53). Use <em>Copy key</em> in the
                  key&apos;s details page, not the shortened text in the list.
                </p>
              )}
              <button type="button" onClick={() => loadModels(key, model)} disabled={busy !== null || !haveKey} className="btn-outline mt-3 py-2 disabled:opacity-60">
                {busy === "models" ? "Checking your key…" : "Check key & load my models"}
              </button>
            </div>

            <div>
              <Label htmlFor="model" title="Model" hint="Only models your key can actually use are listed." />
              <select id="model" value={model} onChange={(e) => setModel(e.target.value)} disabled={models.length === 0} className="field">
                {models.length === 0 && <option value="">{haveKey ? "Press “Check key & load my models” first" : "Add a key first"}</option>}
                {models.map((m) => <option key={m} value={m}>{m}{m === PREFERRED ? " (recommended)" : ""}</option>)}
              </select>
              <p className="mt-1.5 text-xs text-navy/70">Faster “flash” models are cheaper; “pro” models reason more deeply.</p>
            </div>

            <div aria-live="polite" className={`flex flex-wrap items-center justify-between gap-4 rounded-card border px-5 py-4 ${
              tone === "ok" ? "border-success/25 bg-success-50" : tone === "bad" ? "border-danger/30 bg-danger/5" : "border-border bg-cream-50"}`}>
              <div className="flex min-w-0 items-start gap-3">
                {tone === "ok" ? <CircleCheck size={22} className="mt-0.5 shrink-0 text-success" aria-hidden />
                  : tone === "bad" ? <CircleAlert size={22} className="mt-0.5 shrink-0 text-danger" aria-hidden />
                  : <Info size={22} className="mt-0.5 shrink-0 text-slate-blue" aria-hidden />}
                <div className="min-w-0" role={tone === "bad" ? "alert" : "status"}>
                  <p className={`text-sm font-semibold ${tone === "ok" ? "text-success" : tone === "bad" ? "text-danger" : "text-navy"}`}>
                    {tone === "ok" ? "Connected successfully" : tone === "bad" ? "That didn't work"
                      : s === null ? "Checking…" : s.key_set ? "Key saved on this computer" : "No key connected yet"}
                  </p>
                  <p className="mt-0.5 text-[13px] text-navy/75">
                    {msg ? msg.text : s?.key_set ? `Model: ${s.model}. Test it any time.` : "Add a key to get real questions and real feedback."}
                  </p>
                </div>
              </div>
              <button type="button" onClick={test} disabled={busy !== null || !haveKey || !model} className="btn-outline shrink-0 py-2 disabled:opacity-60">
                <FlaskConical size={16} aria-hidden /> {busy === "test" ? "Testing…" : "Test Connection"}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button type="button" onClick={save} disabled={busy !== null || !canSave} className="btn-primary px-7 py-3 disabled:opacity-60">
                {busy === "save" ? "Saving…" : "Save Changes"}
              </button>
              {s?.key_set && <button type="button" onClick={remove} disabled={busy !== null} className="text-sm text-navy/70 underline hover:text-danger disabled:opacity-60">Remove key</button>}
            </div>
          </section>

          <aside className="space-y-4" aria-label="How it works">
            <div className="rounded-card border border-sand/60 bg-sand-50 p-5">
              <h2 className="flex items-center gap-2 font-sans text-base font-semibold"><Info size={18} className="text-navy" aria-hidden /> How It Works</h2>
              <ol className="mt-4 space-y-4">
                <Step n={1} title="Get a free key">
                  Open <a className="font-medium underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a>,
                  sign in, press <em>Create API key</em>, then open the key and press <em>Copy key</em>. Keys start with <strong>AQ.</strong> (older
                  ones with AIza); both work. Copy the <em>whole</em> key (about 53 characters).
                </Step>
                <Step n={2} title="Add your API key">Paste it here and press <em>Check key &amp; load my models</em>, then pick a model.</Step>
                <Step n={3} title="Save and start using MockView">Test the connection, save, and start an interview.</Step>
              </ol>
            </div>
            <div className="card p-4 text-[13px] text-navy/75">
              <p className="flex items-center gap-2 text-sm font-semibold text-navy"><Lock size={16} aria-hidden /> Stored only on this computer</p>
              <p className="mt-1">MockView calls Gemini directly with your key; there is no MockView server in between. The key is never shown in full again, only its last 4 characters.</p>
            </div>
            <div className="card p-4 text-[13px] text-navy/75">
              <p className="flex items-center gap-2 text-sm font-semibold text-navy"><ShieldCheck size={16} aria-hidden /> Free tier limits apply</p>
              <p className="mt-1">Google sets the usage limits for your key. If you reach them, wait a while or try another model from the list.</p>
            </div>
          </aside>
        </div>
      )}
      <p className="mt-10 text-sm"><Link href="/dashboard" className="text-navy/70 underline hover:text-navy">Back to dashboard</Link></p>
    </main>
  );
}
