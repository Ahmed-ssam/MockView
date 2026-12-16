"use client";

/**
 * Company hiring client.
 *  - Company pages call the hiring API with the signed-in account's token.
 *  - Applicants call it with the device-bound token they get after verifying their invitation; every applicant
 *    request also carries the device id, and the server refuses the token from any other device.
 * The hiring API is the hosted MockView server. The desktop app's own local server never runs it, so desktop builds
 * point at the hosted one with NEXT_PUBLIC_HIRING_API_URL.
 */
import { ApiError, errorMessage, request, type AnswerBody, type AnswerResult, type InterviewView, type Report } from "./api";
import { desktop } from "./desktop";

export const HIRING_BASE = process.env.NEXT_PUBLIC_HIRING_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
/** Applicants take interviews in the desktop app unless this build allows a normal browser (useful in development). */
export const BROWSER_ALLOWED = process.env.NEXT_PUBLIC_HIRING_ALLOW_BROWSER === "1";
/** Where the company workspace lives when this build is the desktop app (company pages need an account). */
export const WEB_URL = process.env.NEXT_PUBLIC_WEB_URL ?? null;

/* ------------------------------------------------------------------ types */
export type Organization = { id: string; name: string; slug: string; website: string | null; timezone: string; role: string; positions: number; applicants: number };
export type OrgMe = { organization: Organization | null; email_configured: boolean };
export type InterviewTypes = "technical" | "hr" | "both";
export type PositionInput = {
  title: string; description: string; specialization_slug: string;
  level: "intern" | "junior" | "mid" | "senior" | "lead"; difficulty: "easy" | "medium" | "hard" | "adaptive";
  language: "en" | "ar"; interview_types: InterviewTypes; schedule_mode: "back_to_back" | "separate";
  technical_duration_min: number; hr_duration_min: number; technical_questions: number; hr_questions: number;
  question_source: "ai" | "company" | "mixed"; coding_count: number; coding_category: string | null;
  coding_language: string | null; coding_difficulty: "easy" | "medium" | "hard" | null; scenario_count: number;
  expected_applicants: number | null; accept_count: number | null; max_warnings: number; require_camera: boolean;
  record_video: boolean; review_accuracy_threshold: number; review_integrity_threshold: number;
};
export type Position = PositionInput & {
  id: string; org_id: string; status: "draft" | "open" | "closed"; created_at: string; updated_at: string;
  specialization_name: string; applicants: number; applicant_status: Record<string, number>; invitations: number;
};
export type Options = {
  specializations: { slug: string; name: string; category: string }[];
  coding_categories: { key: string; label: string; description: string }[];
  coding_languages: string[]; levels: string[]; difficulties: string[];
};
export type QuestionReview = {
  valid: boolean; issues: string[]; suggestion: string; improved_text: string | null;
  estimated_difficulty: string; reference_elements: string[];
};
export type PositionQuestion = {
  id: string; interview_kind: "technical" | "hr"; qtype: "verbal" | "coding" | "scenario"; text: string;
  expected_answer: string | null; payload: Record<string, unknown> | null; sort_order: number;
  review_status: "pending" | "valid" | "needs_revision" | "approved"; review: QuestionReview | null; usable: boolean;
};
export type QuestionInput = { interview_kind: "technical" | "hr"; qtype: "verbal" | "coding" | "scenario"; text: string; expected_answer?: string | null; payload?: Record<string, unknown> | null };
export type InvitationRow = {
  id: string; kinds: InterviewTypes; starts_at: string; duration_min: number; status: string; email_status: string;
  group_label: string | null; code_hint: string | null; verified_at: string | null;
};
export type Applicant = {
  id: string; position_id: string; full_name: string; email: string; phone: string | null; cv_url: string | null; has_cv_text: boolean;
  extra: Record<string, string>; source: string; status: string; flags: string[]; review_required: boolean;
  decision: "accepted" | "rejected" | "shortlisted" | null; decision_note: string | null; created_at: string;
  invitations: InvitationRow[];
};
export type ImportResult = { import_id: string; total_rows: number; created: number; skipped: number; errors: string[]; columns: Record<string, string> };
export type ScheduleInput = {
  applicant_ids: string[]; technical_at?: string | null; hr_at?: string | null; group_label?: string | null;
  stagger_min?: number; join_early_min?: number; late_grace_min?: number;
};
export type ManualCode = { invitation_id: string; applicant: string; email: string; code: string; starts_at: string; message: string };
export type SendResult = { queued: number; smtp_configured: boolean; manual: ManualCode[] };
export type InterviewScore = { session_id: string; status: string; warnings: number; terminated: boolean; accuracy: number | null; style: number | null; suspicion: number | null };
export type DashboardRow = {
  id: string; full_name: string; email: string; status: string; decision: Applicant["decision"]; flags: string[];
  review_required: boolean; recording_retained: boolean; complete: boolean; accuracy: number | null; style: number | null;
  suspicion: number | null; fit: number | null; interviews: Partial<Record<"technical" | "hr", InterviewScore>>;
  rank: number | null; highlight: boolean;
};
export type Dashboard = {
  position: { id: string; title: string; status: string; interview_types: InterviewTypes; expected_applicants: number | null;
    accept_count: number | null; review_accuracy_threshold: number; review_integrity_threshold: number };
  stats: { applicants: number; statuses: Record<string, number>; scored: number; invited: number; avg_accuracy: number | null;
    avg_style: number | null; avg_suspicion: number | null; needs_review: number; flagged: number;
    fit_distribution: { range: string; count: number }[] };
  best: DashboardRow[]; review_queue: DashboardRow[]; applicants: DashboardRow[];
};
export type ApplicantInterview = {
  session_id: string; kind: "technical" | "hr"; status: string; started_at: string; completed_at: string | null;
  warnings: number; terminated_reason: string | null; report: Report | null;
  recording: { status: string; bytes: number; mime: string; reason: string | null; expires_at: string | null; available: boolean } | null;
  events: { kind: string; severity: string; counted: boolean; at: string; detail: Record<string, unknown> }[];
};
export type ApplicantDetail = {
  applicant: Applicant; combined: { accuracy: number | null; style: number | null; suspicion: number | null; fit: number | null };
  identity: { invitation_id: string; verified_at: string | null; verified_name: string | null; has_snapshot: boolean }[];
  interviews: ApplicantInterview[];
};
export type InvitationInfo = {
  company: string; position: string; kinds: InterviewTypes; starts_at: string; duration_min: number; opens_at: string;
  closes_at: string; can_start_now: boolean; status: string; email_hint: string; language: "en" | "ar";
  require_camera: boolean; record_video: boolean; completed_kinds: ("technical" | "hr")[];
};
export type ProctorState = {
  warning_count: number; max_warnings: number; remaining: number; terminated: boolean; reason: string | null; status: string;
  messages: { kind: string; message: string; number: number; of: number }[];
};
export type FinishResult = { status: "submitted"; next_kind: "technical" | "hr" | null; message: string };

/* ------------------------------------------------------------------ company (signed-in account) */
const co = <T,>(path: string, token: string, init?: RequestInit) => request<T>(path, { ...init, token, base: HIRING_BASE });
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const pid = encodeURIComponent;

async function fetchBlob(path: string, token: string): Promise<Blob> {
  let res: Response;
  try { res = await fetch(`${HIRING_BASE}/api/v1${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }); }
  catch { throw new ApiError(0, "Cannot reach the MockView server. Please try again."); }
  if (!res.ok) throw new ApiError(res.status, errorMessage(await res.json().catch(() => null), `Download failed (${res.status})`));
  return res.blob();
}

export const org = {
  me: (t: string) => co<OrgMe>("/org/me", t),
  create: (body: { name: string; website?: string | null; timezone: string }, t: string) => co<Organization>("/org", t, json("POST", body)),
  update: (body: { name: string; website?: string | null; timezone: string }, t: string) => co<Organization>("/org", t, json("PUT", body)),
  options: (t: string) => co<Options>("/org/options", t),
  positions: (t: string) => co<Position[]>("/org/positions", t),
  createPosition: (body: PositionInput, t: string) => co<Position>("/org/positions", t, json("POST", body)),
  position: (id: string, t: string) => co<Position>(`/org/positions/${pid(id)}`, t),
  updatePosition: (id: string, body: PositionInput, t: string) => co<Position>(`/org/positions/${pid(id)}`, t, json("PUT", body)),
  setStatus: (id: string, status: "draft" | "open" | "closed", t: string) =>
    co<Position>(`/org/positions/${pid(id)}/status/${status}`, t, { method: "POST" }),
  dashboard: (id: string, t: string) => co<Dashboard>(`/org/positions/${pid(id)}/dashboard`, t),
  questions: (id: string, t: string) => co<PositionQuestion[]>(`/org/positions/${pid(id)}/questions`, t),
  addQuestion: (id: string, body: QuestionInput, t: string) => co<PositionQuestion>(`/org/positions/${pid(id)}/questions`, t, json("POST", body)),
  updateQuestion: (id: string, qid: string, body: QuestionInput, t: string) =>
    co<PositionQuestion>(`/org/positions/${pid(id)}/questions/${pid(qid)}`, t, json("PUT", body)),
  acceptSuggestion: (id: string, qid: string, t: string) =>
    co<PositionQuestion>(`/org/positions/${pid(id)}/questions/${pid(qid)}/accept-suggestion`, t, { method: "POST" }),
  approveQuestion: (id: string, qid: string, t: string) =>
    co<PositionQuestion>(`/org/positions/${pid(id)}/questions/${pid(qid)}/approve`, t, { method: "POST" }),
  deleteQuestion: (id: string, qid: string, t: string) => co<void>(`/org/positions/${pid(id)}/questions/${pid(qid)}`, t, { method: "DELETE" }),
  applicants: (id: string, t: string) => co<Applicant[]>(`/org/positions/${pid(id)}/applicants`, t),
  addApplicant: (id: string, body: { full_name: string; email: string; phone?: string | null; cv_url?: string | null }, t: string) =>
    co<Applicant>(`/org/positions/${pid(id)}/applicants`, t, json("POST", body)),
  importFile: (id: string, file: File, t: string) => {
    const form = new FormData();
    form.append("file", file);
    return co<ImportResult>(`/org/positions/${pid(id)}/applicants/import`, t, { method: "POST", body: form });
  },
  importSheet: (id: string, url: string, t: string) => co<ImportResult>(`/org/positions/${pid(id)}/applicants/import-sheet`, t, json("POST", { url })),
  applicant: (aid: string, t: string) => co<ApplicantDetail>(`/org/applicants/${pid(aid)}`, t),
  uploadCv: (aid: string, file: File, t: string) => {
    const form = new FormData();
    form.append("file", file);
    return co<Applicant>(`/org/applicants/${pid(aid)}/cv`, t, { method: "POST", body: form });
  },
  decide: (aid: string, decision: Applicant["decision"], note: string | null, t: string) =>
    co<Applicant>(`/org/applicants/${pid(aid)}/decision`, t, json("POST", { decision, note })),
  deleteApplicant: (aid: string, t: string) => co<void>(`/org/applicants/${pid(aid)}`, t, { method: "DELETE" }),
  schedule: (id: string, body: ScheduleInput, t: string) =>
    co<{ created: number; updated: number; locked: number }>(`/org/positions/${pid(id)}/schedule`, t, json("POST", body)),
  send: (id: string, body: { invitation_ids?: string[] | null; resend?: boolean }, t: string) =>
    co<SendResult>(`/org/positions/${pid(id)}/invitations/send`, t, json("POST", body)),
  revoke: (iid: string, t: string) => co<{ id: string; status: string }>(`/org/invitations/${pid(iid)}/revoke`, t, { method: "POST" }),
  resetDevice: (iid: string, t: string) => co<{ id: string }>(`/org/invitations/${pid(iid)}/reset-device`, t, { method: "POST" }),
  snapshot: (iid: string, t: string) => fetchBlob(`/org/invitations/${pid(iid)}/snapshot`, t),
  recording: (sid: string, t: string) => fetchBlob(`/org/sessions/${pid(sid)}/recording`, t),
  flushEmail: (t: string) => co<{ sent: number; failed: number; configured: boolean }>("/org/email/flush", t, { method: "POST" }),
};

/* ------------------------------------------------------------------ applicant (device-bound token) */
const DEVICE_KEY = "mv_device_id";
const SESSION_KEY = "mv_applicant";

export async function deviceId(): Promise<string> {
  const d = desktop();
  if (d) return d.deviceId();
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/-/g, "") + "web";
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export type ApplicantSession = { token: string; device: string; invitation: InvitationInfo; applicant_name: string; saved_at: number };

export function loadApplicant(): ApplicantSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as ApplicantSession | null;
    if (!s?.token) return null;
    if (Date.now() - s.saved_at > 12 * 3600 * 1000) { localStorage.removeItem(SESSION_KEY); return null; } // tokens are short-lived
    return s;
  } catch { return null; }
}
export function saveApplicant(s: Omit<ApplicantSession, "saved_at">) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ ...s, saved_at: Date.now() }));
}
export function clearApplicant() { localStorage.removeItem(SESSION_KEY); }
/** Replace the saved invitation details with fresh ones from the server, keeping the session's age. */
export function refreshApplicant(s: ApplicantSession, invitation: InvitationInfo): ApplicantSession {
  const next = { ...s, invitation };
  localStorage.setItem(SESSION_KEY, JSON.stringify(next));
  return next;
}

function as<T>(path: string, s: ApplicantSession, init?: RequestInit) {
  return request<T>(path, { ...init, token: s.token, base: HIRING_BASE, extraHeaders: { "X-Device-Id": s.device } });
}

export const applicant = {
  lookup: (code: string) => request<InvitationInfo>("/hiring/lookup", { ...json("POST", { code }), base: HIRING_BASE }),
  startVerification: (code: string) =>
    request<{ sent: boolean; email_hint: string; dev_otp?: string }>("/hiring/verify/start", { ...json("POST", { code }), base: HIRING_BASE }),
  completeVerification: (body: { code: string; otp: string; device_id: string; full_name: string; consent: boolean }) =>
    request<{ token: string; invitation: InvitationInfo; applicant_name: string }>("/hiring/verify/complete", { ...json("POST", body), base: HIRING_BASE }),
  info: (s: ApplicantSession) => as<InvitationInfo>("/hiring/session", s),
  start: (s: ApplicantSession, kind?: "technical" | "hr") => as<InterviewView>("/hiring/session/start", s, json("POST", { kind: kind ?? null })),
  interview: (s: ApplicantSession, id: string) => as<InterviewView>(`/interviews/${pid(id)}`, s),
  answer: (s: ApplicantSession, id: string, body: AnswerBody) => as<AnswerResult>(`/interviews/${pid(id)}/answers`, s, json("POST", body)),
  finish: (s: ApplicantSession, id: string) => as<FinishResult>(`/interviews/${pid(id)}/finish`, s, { method: "POST" }),
  leave: (s: ApplicantSession, id: string) => as<unknown>(`/hiring/session/${pid(id)}/leave`, s, { method: "POST" }),
  events: (s: ApplicantSession, id: string, events: { kind: string; detail?: Record<string, unknown>; ts?: number }[]) =>
    as<ProctorState>(`/hiring/session/${pid(id)}/events`, s, json("POST", { events })),
  proctoring: (s: ApplicantSession, id: string) => as<ProctorState>(`/hiring/session/${pid(id)}/proctoring`, s),
  identity: (s: ApplicantSession, id: string, photo: Blob) => {
    const form = new FormData();
    form.append("file", photo, "identity.jpg");
    return as<{ stored: boolean }>(`/hiring/session/${pid(id)}/identity`, s, { method: "POST", body: form });
  },
  chunk: (s: ApplicantSession, id: string, seq: number, part: Blob) => {
    const form = new FormData();
    form.append("seq", String(seq));
    form.append("file", part, `part-${seq}.webm`);
    return as<{ accepted: boolean; chunks: number }>(`/hiring/session/${pid(id)}/recording`, s, { method: "POST", body: form });
  },
  transcribe: async (s: ApplicantSession, audio: Blob, language: string): Promise<string> => {
    const form = new FormData();
    form.append("file", audio, "answer.webm");
    form.append("language", language);
    return (await as<{ text: string }>("/transcribe", s, { method: "POST", body: form })).text;
  },
};

/* ------------------------------------------------------------------ small display helpers */
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v)}%`);
export function when(ts: string | null | undefined): string {
  if (!ts) return "—";
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(ts) ? ts : `${ts}Z`);
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
export const KIND_LABEL: Record<string, string> = { technical: "Technical", hr: "HR", both: "Technical + HR" };
export const STATUS_LABEL: Record<string, string> = {
  imported: "Imported", invited: "Invited", verified: "Verified", in_progress: "In interview", completed: "Completed",
  needs_review: "Needs review", disqualified: "Disqualified",
};
