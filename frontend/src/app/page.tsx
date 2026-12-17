import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, BarChart3, BarChart4, Briefcase, Check, Code2, FileText, Layers, Mic, Play, ShieldCheck, SlidersHorizontal, Smile, Target, Users, Zap,
} from "lucide-react";
import { SiteNav } from "@/components/SiteNav";
import { Footer } from "@/components/Footer";
import { DeskScene, PapersArt } from "@/components/art";
import { CATEGORIES } from "@/lib/categories";

const steps = [
  { icon: Layers, title: "Choose your field", text: "Pick one of 64 technical specializations and your experience level." },
  { icon: SlidersHorizontal, title: "Customize your interviewer", text: "Select a personality, experience level, difficulty and language." },
  { icon: Play, title: "Take the interview", text: "Introduce yourself, then answer 10 questions in a spoken conversation, with follow-ups when your answer needs depth." },
  { icon: BarChart3, title: "Review your report", text: "See scores per question and skill, a radar chart, strengths, gaps and a study plan." },
];

const strip = [
  { icon: Layers, title: "64+ Tech Fields", text: "Across all major tech domains" },
  { icon: Users, title: "4 Interviewer Personalities", text: "Find your ideal interview style" },
  { icon: BarChart4, title: "Detailed Analytics", text: "Track and improve your progress" },
  { icon: Zap, title: "Personalized Learning", text: "Actionable recommendations" },
];

const interviewers = [
  { avatar: "dana", icon: Smile, name: "Friendly", text: "Welcoming, encouraging, and patient." },
  { avatar: "alex", icon: Briefcase, name: "Professional", text: "Neutral, structured, and business-oriented." },
  { avatar: "noor", icon: ShieldCheck, name: "Strict", text: "Challenging, direct, and detail-focused." },
  { avatar: "sam", icon: Code2, name: "Senior Technical", text: "In-depth, experience-driven, and technically rigorous." },
];

const types = [
  { icon: Target, title: "Technical Interview", text: "Assess your core technical knowledge and problem-solving in any of 64 fields." },
  { icon: Users, title: "Company Interviews", text: "Technical and HR interviews set by companies hiring with MockView." },
  { icon: Layers, title: "Custom Interview", text: "Shape the questions with a target role, a job description and your own instructions." },
];

const faqs = [
  { q: "Is MockView free?", a: "Yes. To keep it free, each account has a daily interview limit. The limit is shown before you start." },
  { q: "Does it use real AI?", a: "When an AI provider is configured, yes. If it is not, MockView runs in a clearly labeled demo mode with simulated responses, which should not be treated as real feedback." },
  { q: "Will my score predict if I get hired?", a: "No. The score summarizes how you performed in one practice session. It is a study aid, not a hiring prediction." },
  { q: "Do I have to upload my resume?", a: "No. Resume and job description are optional. If you add them they shape your questions, and you can delete them at any time." },
  { q: "How does the voice interview work, and is my audio stored?", a: "The interviewer speaks using your browser's built-in voice, and your answers are turned into text by your browser's speech service (Google in Chrome, Apple in Safari, Microsoft in Edge). MockView never records or stores audio, only the text of your answers. Voice works best in Chrome, Edge or Safari; otherwise you can type." },
  { q: "Which languages are supported?", a: "English and Arabic. Technical terms stay in English where that is how practitioners say them." },
];

function Heading({ children, text }: { children: React.ReactNode; text: string }) {
  return (
    <div>
      <h2 className="font-serif text-3xl font-bold leading-tight sm:text-[2.1rem]">{children}</h2>
      <p className="mt-3 max-w-xs text-[15px] leading-relaxed text-navy/75">{text}</p>
    </div>
  );
}

/** A decorative, clearly sample view of the progress page (not anyone's real data). */
function ProgressPreview() {
  const pts = [[20, 92], [70, 74], [120, 70], [170, 44], [220, 36]];
  return (
    <div aria-hidden className="overflow-hidden rounded-card border border-border bg-cream-50 shadow-lift">
      <div className="grid grid-cols-[150px_1fr]">
        <div className="bg-navy px-4 py-5 text-cream">
          <p className="font-serif text-sm font-semibold">MockView</p>
          {["Dashboard", "Interviews", "Reports", "Progress", "Settings"].map((l, i) => (
            <p key={l} className={`mt-2.5 rounded-lg px-2.5 py-1.5 text-xs ${i === 0 ? "bg-navy-400/60" : "text-cream/75"}`}>{l}</p>
          ))}
        </div>
        <div className="p-5">
          <div className="flex items-center justify-between">
            <p className="font-serif text-lg font-bold">Your Progress</p>
            <span className="rounded-full bg-cream-200 px-2 py-0.5 text-[10px] font-semibold text-navy/70">Sample</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1.3fr_1fr]">
            <div className="rounded-control border border-border bg-white p-3">
              <div className="flex items-center justify-between text-xs font-semibold"><span>Overall Score</span><span className="rounded-full bg-success-50 px-2 py-0.5 text-success">↑ +22%</span></div>
              <svg viewBox="0 0 240 110" className="mt-2 w-full">
                {[20, 45, 70, 95].map((y) => <line key={y} x1="10" x2="232" y1={y} y2={y} stroke="#EFE9DC" />)}
                <path d={`M${pts.map(([x, y]) => `${x} ${y}`).join(" L")} L220 100 L20 100 Z`} fill="#8FB6D9" opacity=".25" />
                <path d={`M${pts.map(([x, y]) => `${x} ${y}`).join(" L")}`} stroke="#3D78B4" strokeWidth="2.5" fill="none" />
                {pts.map(([x, y]) => <circle key={x} cx={x} cy={y} r="4" fill="#3D78B4" stroke="#fff" strokeWidth="1.5" />)}
              </svg>
            </div>
            <div className="rounded-control border border-border bg-white p-3">
              <p className="text-xs font-semibold">Skill Overview</p>
              <svg viewBox="0 0 120 110" className="mt-1 w-full">
                {[40, 28, 16].map((r) => <polygon key={r} points={[0, 1, 2, 3, 4, 5].map((i) => `${60 + r * Math.sin((i * Math.PI) / 3)},${56 - r * Math.cos((i * Math.PI) / 3)}`).join(" ")} stroke="#E6DECF" fill="none" />)}
                <polygon points={[36, 30, 34, 26, 30, 33].map((r, i) => `${60 + r * Math.sin((i * Math.PI) / 3)},${56 - r * Math.cos((i * Math.PI) / 3)}`).join(" ")} fill="#8FB6D9" fillOpacity=".55" stroke="#3D78B4" strokeWidth="1.5" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Home({ searchParams }: { searchParams?: { deleted?: string } }) {
  const deleted = searchParams?.deleted;
  return (
    <>
      <SiteNav />
      {deleted && (
        <p role="status" className="bg-sand px-5 py-3 text-center text-sm text-navy">
          {deleted === "account" ? "Your data and sign-in account were deleted." : "Your data was deleted. Your sign-in account still exists; ask the site operator to remove it if you want that too."}
        </p>
      )}
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden bg-navy text-cream">
          <div className="mx-auto grid max-w-6xl items-center gap-8 px-5 pb-10 pt-12 md:grid-cols-[1.05fr_1fr] md:pb-0 md:pt-16">
            <div className="md:pb-16">
              <span className="eyebrow">AI mock interviews</span>
              <h1 className="mt-5 font-serif text-4xl font-bold leading-[1.1] text-cream sm:text-5xl lg:text-[3.4rem]">
                Practice Real Interviews. Build Real Confidence.
              </h1>
              <p className="mt-5 max-w-lg text-base leading-relaxed text-cream/85 md:text-lg">
                A complete set of AI-powered tools to help you practice, evaluate and improve your interview skills across 64 technology fields.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/interview/new" className="btn-cta px-7 py-3 text-[15px]">Start Free Interview <ArrowRight size={17} aria-hidden /></Link>
                <Link href="#how-it-works" className="inline-flex items-center justify-center rounded-full border border-cream/80 px-7 py-3 text-[15px] font-semibold text-cream transition hover:bg-cream hover:text-navy">
                  See How It Works
                </Link>
              </div>
            </div>
            <DeskScene className="mx-auto w-full max-w-lg self-end" />
          </div>
        </section>

        {/* Highlights */}
        <section aria-label="Highlights" className="border-b border-border bg-cream-50">
          <ul className="mx-auto grid max-w-6xl gap-6 px-5 py-7 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-border">
            {strip.map((f) => (
              <li key={f.title} className="flex items-center gap-4 lg:px-5 lg:first:pl-0">
                <f.icon size={30} strokeWidth={1.6} className="shrink-0 text-navy" aria-hidden />
                <div><p className="font-semibold">{f.title}</p><p className="text-sm text-navy/70">{f.text}</p></div>
              </li>
            ))}
          </ul>
        </section>

        {/* Interviewers */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-4 px-5 py-16">
          <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
            <Heading text="Practice with a virtual interviewer that matches your preferred style, from friendly and supportive to highly technical and challenging.">
              Choose Your AI Interviewer
            </Heading>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {interviewers.map((p) => (
                <li key={p.name} className="card overflow-hidden">
                  <div className="flex h-40 items-end justify-center bg-gradient-to-b from-cream-200 to-cream">
                    <Image src={`/avatars/${p.avatar}.webp`} alt="" width={150} height={150} className="h-36 w-36 object-contain" />
                  </div>
                  <div className="p-4">
                    <p className="flex items-center gap-2 font-semibold"><p.icon size={18} className="text-sand-dark" aria-hidden /> {p.name}</p>
                    <p className="mt-1.5 text-sm text-navy/75">{p.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-8 grid gap-5 lg:grid-cols-2">
            <div className="card flex items-center gap-5 p-6">
              <Mic size={30} strokeWidth={1.6} className="shrink-0 self-start text-slate-blue" aria-hidden />
              <div className="flex-1">
                <h3 className="font-serif text-2xl font-bold">Voice &amp; Text Interviews</h3>
                <p className="mt-2 text-sm leading-relaxed text-navy/75">Practice the way you prefer: talk it through out loud, type, or both. Your spoken answers become text you can review before sending.</p>
              </div>
              <div aria-hidden className="hidden items-center gap-1 sm:flex">
                {[10, 18, 26, 14].map((h, i) => <span key={i} className="w-1 rounded-full bg-soft-blue" style={{ height: h }} />)}
                <span className="mx-1.5 flex h-16 w-16 items-center justify-center rounded-full bg-slate-blue text-white shadow-lift"><Mic size={26} /></span>
                {[14, 26, 18, 10].map((h, i) => <span key={i} className="w-1 rounded-full bg-soft-blue" style={{ height: h }} />)}
              </div>
            </div>
            <div className="card flex items-center gap-5 overflow-hidden p-6">
              <FileText size={30} strokeWidth={1.6} className="shrink-0 self-start text-slate-blue" aria-hidden />
              <div className="flex-1">
                <h3 className="font-serif text-2xl font-bold">Resume &amp; Job Description</h3>
                <p className="mt-2 text-sm leading-relaxed text-navy/75">Get a more personalized interview by uploading your resume or pasting a job description. Both are optional and can be deleted any time.</p>
              </div>
              <PapersArt className="hidden h-28 w-auto shrink-0 sm:block" />
            </div>
          </div>
        </section>

        {/* Interview types */}
        <section className="border-y border-border/70 bg-cream-50/60">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 lg:grid-cols-[260px_1fr]">
            <Heading text="Prepare for any interview scenario with flexible and targeted options.">Multiple Interview Types</Heading>
            <ul className="grid gap-4 md:grid-cols-3">
              {types.map((t) => (
                <li key={t.title} className="card p-6">
                  <t.icon size={28} strokeWidth={1.7} className="text-slate-blue" aria-hidden />
                  <h3 className="mt-3 font-serif text-xl font-bold">{t.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-navy/75">{t.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Progress */}
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-16 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <h2 className="font-serif text-3xl font-bold leading-tight sm:text-[2.1rem]">Track Your Progress &amp; Improve Over Time</h2>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-navy/75">Get clear insights into your performance, identify your strengths and weaknesses, and watch your skills grow with every interview.</p>
            <ul className="mt-6 space-y-3">
              {["Detailed performance reports", "Skills radar chart analysis", "Interview history & comparison", "Personalized learning roadmap", "Daily challenge and streaks"].map((x) => (
                <li key={x} className="flex items-center gap-3 text-[15px]">
                  <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-sand-100 text-navy"><Check size={14} strokeWidth={3} /></span>{x}
                </li>
              ))}
            </ul>
          </div>
          <ProgressPreview />
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-4 bg-navy py-16 text-cream">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="font-serif text-3xl font-bold text-cream sm:text-[2.1rem]">How MockView Works</h2>
            <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((st, i) => (
                <li key={st.title} className="rounded-card border border-white/10 bg-white/5 p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sand text-sm font-bold text-navy">{i + 1}</span>
                    <st.icon size={20} className="text-soft-blue" aria-hidden />
                  </div>
                  <h3 className="mt-4 font-sans text-base font-semibold text-cream">{st.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-cream/75">{st.text}</p>
                </li>
              ))}
            </ol>
            <Link href="/interview/new" className="btn-cta mt-10">Start Free Interview <ArrowRight size={16} aria-hidden /></Link>
          </div>
        </section>

        {/* Fields */}
        <section id="fields" className="mx-auto max-w-6xl scroll-mt-4 px-5 py-16">
          <h2 className="font-serif text-3xl font-bold sm:text-[2.1rem]">64 Supported Technical Fields</h2>
          <p className="mt-3 max-w-2xl text-[15px] text-navy/75">
            Each field has its own competencies, question styles and radar dimensions. A cybersecurity interview is not scored like a UX design interview.
          </p>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CATEGORIES.map((c) => (
              <li key={c.name} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-sans text-base font-semibold">{c.name}</h3>
                  <span className="chip shrink-0">{c.count}</span>
                </div>
                <p className="mt-2 text-sm text-navy/70">{c.examples.join(" · ")}</p>
              </li>
            ))}
          </ul>
          <Link href="/interview/new" className="btn-primary mt-8">Browse all fields <ArrowRight size={16} aria-hidden /></Link>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-4 border-t border-border/70 bg-cream-50/60">
          <div className="mx-auto max-w-3xl px-5 py-16">
            <h2 className="font-serif text-3xl font-bold sm:text-[2.1rem]">Frequently Asked Questions</h2>
            <div className="mt-6 divide-y divide-border overflow-hidden rounded-card border border-border bg-white shadow-card">
              {faqs.map((f) => (
                <details key={f.q} className="group p-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold marker:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-blue">
                    {f.q}<span aria-hidden className="text-xl leading-none text-navy/70 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-navy/80">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
