"""SQLAlchemy models. Portable types (JSON, String uuid) so tests run on SQLite
and production runs on PostgreSQL.

The schema has three areas:
  * Practice: interview sessions, questions, answers, evaluations, reports, progress goals and daily challenges.
  * Hiring: organizations (companies), job positions, applicants, invitations, proctoring events and recordings.
  * Operations: AI usage, usage events, the audit log and the outgoing e-mail queue.

A hiring interview reuses the same session/question/answer/report tables as a practice interview, so scoring stays
in one place; `InterviewSession.context` says which area a session belongs to.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import false as sa_false
from sqlalchemy import text as sa_text
from sqlalchemy import (
    JSON, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class UserProfile(Base):
    __tablename__ = "user_profiles"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)  # = Supabase auth uid
    display_name: Mapped[str | None] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(10), default="user")
    # candidate = practice user, company = member of an organization, applicant = invited job applicant
    account_type: Mapped[str] = mapped_column(String(12), default="candidate", server_default="candidate")
    email: Mapped[str | None] = mapped_column(String(254))
    preferred_language: Mapped[str] = mapped_column(String(5), default="en")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (
        CheckConstraint("role IN ('user','admin')", name="ck_profile_role"),
        CheckConstraint("account_type IN ('candidate','company','applicant')", name="ck_profile_account_type"),
    )


class Specialization(Base):
    __tablename__ = "specializations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    slug: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(150))
    category: Mapped[str] = mapped_column(String(100), index=True)
    description: Mapped[str] = mapped_column(Text)
    config: Mapped[dict] = mapped_column(JSON)
    competencies: Mapped[list[SpecializationCompetency]] = relationship(cascade="all, delete-orphan")


class SpecializationCompetency(Base):
    __tablename__ = "specialization_competencies"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    specialization_id: Mapped[str] = mapped_column(ForeignKey("specializations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(150))
    weight: Mapped[float] = mapped_column(Float, default=1.0)
    radar_dimension: Mapped[str] = mapped_column(String(100))


class InterviewerPersonality(Base):
    __tablename__ = "interviewer_personalities"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    key: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    system_prompt_fragment: Mapped[str] = mapped_column(Text)
    behavior_params: Mapped[dict] = mapped_column(JSON, default=dict)


class InterviewerAvatar(Base):
    __tablename__ = "interviewer_avatars"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(80))
    role_title: Mapped[str] = mapped_column(String(120))
    asset_url: Mapped[str] = mapped_column(String(300))


class UploadedResume(Base):
    __tablename__ = "uploaded_resumes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="CASCADE"), index=True)
    storage_path: Mapped[str] = mapped_column(String(300))
    parsed: Mapped[dict | None] = mapped_column(JSON)
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # required: no consent, no row
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class JobDescription(Base):
    __tablename__ = "job_descriptions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str | None] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    parsed: Mapped[dict | None] = mapped_column(JSON)


class InterviewSession(Base):
    __tablename__ = "interview_sessions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="CASCADE"))
    specialization_id: Mapped[str] = mapped_column(ForeignKey("specializations.id"), index=True)
    level: Mapped[str] = mapped_column(String(20))
    difficulty: Mapped[str] = mapped_column(String(20))
    language: Mapped[str] = mapped_column(String(5), default="en")
    mode: Mapped[str] = mapped_column(String(10), default="text")
    duration_min: Mapped[int | None] = mapped_column(Integer)
    personality_id: Mapped[str | None] = mapped_column(ForeignKey("interviewer_personalities.id"))
    avatar_id: Mapped[str | None] = mapped_column(ForeignKey("interviewer_avatars.id"))
    interviewer_experience: Mapped[str] = mapped_column(String(20), default="experienced")
    resume_id: Mapped[str | None] = mapped_column(ForeignKey("uploaded_resumes.id", ondelete="SET NULL"))
    job_description_id: Mapped[str | None] = mapped_column(ForeignKey("job_descriptions.id", ondelete="SET NULL"))
    custom_instructions: Mapped[str | None] = mapped_column(Text)
    # Set when this interview was started from "practice my weak areas" of an earlier one.
    retry_of_id: Mapped[str | None] = mapped_column(ForeignKey("interview_sessions.id", ondelete="SET NULL"))
    # Warm-up "introduce yourself" phase. Context only: never scored, never one of the 10 main questions.
    intro_done: Mapped[bool] = mapped_column(Boolean, default=False, server_default=sa_false())
    candidate_intro: Mapped[str | None] = mapped_column(Text)  # NULL when skipped
    intro_reply: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="in_progress")
    demo_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # ---- where the session belongs: practice (default), hiring (a company interview) or challenge
    context: Mapped[str] = mapped_column(String(12), default="practice", server_default="practice")
    org_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"))
    position_id: Mapped[str | None] = mapped_column(ForeignKey("job_positions.id", ondelete="CASCADE"), index=True)
    applicant_id: Mapped[str | None] = mapped_column(ForeignKey("applicants.id", ondelete="CASCADE"), index=True)
    invitation_id: Mapped[str | None] = mapped_column(ForeignKey("invitations.id", ondelete="SET NULL"))
    interview_kind: Mapped[str | None] = mapped_column(String(10))  # technical | hr (hiring only)
    # Practice interviews always have 10 main questions; a company can choose 3-10 for its own interviews.
    total_main: Mapped[int] = mapped_column(Integer, default=10, server_default="10")
    warning_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    terminated_reason: Mapped[str | None] = mapped_column(String(200))  # set when proctoring ended it early
    questions: Mapped[list[InterviewQuestion]] = relationship(cascade="all, delete-orphan", order_by="InterviewQuestion.id")
    __table_args__ = (
        CheckConstraint("status IN ('in_progress','completed','abandoned')", name="ck_session_status"),
        CheckConstraint("level IN ('intern','junior','mid','senior','lead')", name="ck_session_level"),
        CheckConstraint("difficulty IN ('easy','medium','hard','adaptive')", name="ck_session_difficulty"),
        CheckConstraint("context IN ('practice','hiring','challenge')", name="ck_session_context"),
        CheckConstraint("total_main BETWEEN 1 AND 10", name="ck_session_total_main"),
        Index("ix_sessions_user_started", "user_id", started_at.desc()),
        # One interview of each kind per invitation: the database itself refuses a second attempt.
        Index("uq_session_invitation_kind", "invitation_id", "interview_kind", unique=True),
        Index("ix_sessions_context_status", "context", "status"),
    )


class InterviewQuestion(Base):
    __tablename__ = "interview_questions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("interview_sessions.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer)
    parent_question_id: Mapped[str | None] = mapped_column(ForeignKey("interview_questions.id", ondelete="CASCADE"))
    is_followup: Mapped[bool] = mapped_column(Boolean, default=False)
    category: Mapped[str] = mapped_column(String(30))
    text: Mapped[str] = mapped_column(Text)
    reference_elements: Mapped[list | None] = mapped_column(JSON)  # hidden from clients
    # verbal = spoken/typed answer, coding = live coding task, scenario = real-world scenario simulation
    qtype: Mapped[str] = mapped_column(String(10), default="verbal", server_default="verbal")
    # coding: language, starter code, examples, hidden tests and reference solution; scenario: role, situation,
    # artifacts. Hidden keys are stripped before anything reaches a client (see interview_engine.public_payload).
    payload: Mapped[dict | None] = mapped_column(JSON)
    source: Mapped[str] = mapped_column(String(10), default="ai", server_default="ai")  # ai | company | template
    __table_args__ = (
        CheckConstraint("qtype IN ('verbal','coding','scenario')", name="ck_question_qtype"),
        Index("ix_questions_session_position", "session_id", "position"),
        CheckConstraint("position BETWEEN 1 AND 10", name="ck_question_position"),
        CheckConstraint("(NOT is_followup) OR (parent_question_id IS NOT NULL)", name="ck_followup_has_parent"),
        # exactly one MAIN question per (session, position); follow-ups share their parent's position
        Index("uq_main_question_position", "session_id", "position", unique=True,
              sqlite_where=sa_text("NOT is_followup"), postgresql_where=sa_text("NOT is_followup")),
    )


class InterviewAnswer(Base):
    __tablename__ = "interview_answers"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    question_id: Mapped[str] = mapped_column(ForeignKey("interview_questions.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text)
    transcript_source: Mapped[str] = mapped_column(String(10), default="text")
    reply: Mapped[str | None] = mapped_column(Text)  # interviewer's reply, kept for the saved transcript
    skipped: Mapped[bool] = mapped_column(Boolean, default=False, server_default=sa_false())
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    code: Mapped[str | None] = mapped_column(Text)  # live-coding answers
    code_language: Mapped[str | None] = mapped_column(String(20))
    # How the answer was produced: speaking time, pauses, filler words, typing and paste activity. Numbers only.
    metrics: Mapped[dict | None] = mapped_column(JSON)


class QuestionEvaluation(Base):
    __tablename__ = "question_evaluations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    question_id: Mapped[str] = mapped_column(ForeignKey("interview_questions.id", ondelete="CASCADE"), unique=True)
    correctness: Mapped[float] = mapped_column(Float)
    completeness: Mapped[float] = mapped_column(Float)
    depth: Mapped[float] = mapped_column(Float)
    relevance: Mapped[float] = mapped_column(Float)
    clarity: Mapped[float] = mapped_column(Float)
    verdict: Mapped[str] = mapped_column(String(20))
    score: Mapped[float] = mapped_column(Float)
    did_well: Mapped[list] = mapped_column(JSON, default=list)
    missing: Mapped[list] = mapped_column(JSON, default=list)
    incorrect_statements: Mapped[list] = mapped_column(JSON, default=list)
    explanation: Mapped[str] = mapped_column(Text, default="")
    expected_elements: Mapped[list] = mapped_column(JSON, default=list)
    improved_answer: Mapped[str] = mapped_column(Text, default="")
    tip: Mapped[str] = mapped_column(Text, default="")
    # Response style: verbosity, hesitation, terminology, organization (0-100, higher is better) and feedback.
    style: Mapped[dict | None] = mapped_column(JSON)
    ai_text_likelihood: Mapped[float | None] = mapped_column(Float)  # 0-100, typed hiring answers only
    code_review: Mapped[dict | None] = mapped_column(JSON)
    # Attempts to influence the AI grader: {"signals": [...scanner pattern names], "model": bool, "regraded": bool}
    flags: Mapped[dict | None] = mapped_column(JSON)
    __table_args__ = (
        CheckConstraint("verdict IN ('correct','partial','incomplete','incorrect','unsupported','no_answer')", name="ck_eval_verdict"),
        CheckConstraint("score BETWEEN 0 AND 100", name="ck_eval_score"),
    )


class SkillEvaluation(Base):
    __tablename__ = "skill_evaluations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("interview_sessions.id", ondelete="CASCADE"), index=True)
    skill: Mapped[str] = mapped_column(String(150))
    dimension_key: Mapped[str] = mapped_column(String(100))
    score: Mapped[float | None] = mapped_column(Float)  # NULL = not assessed
    level: Mapped[str | None] = mapped_column(String(30))
    supporting_question_ids: Mapped[list] = mapped_column(JSON, default=list)
    evidence: Mapped[list] = mapped_column(JSON, default=list)
    strengths: Mapped[list] = mapped_column(JSON, default=list)
    improvements: Mapped[list] = mapped_column(JSON, default=list)


class InterviewReport(Base):
    __tablename__ = "interview_reports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("interview_sessions.id", ondelete="CASCADE"), unique=True)
    overall_score: Mapped[float] = mapped_column(Float)
    level: Mapped[str] = mapped_column(String(30))
    radar: Mapped[dict] = mapped_column(JSON)
    strengths: Mapped[list] = mapped_column(JSON, default=list)
    weaknesses: Mapped[list] = mapped_column(JSON, default=list)
    coach_summary: Mapped[str] = mapped_column(Text, default="")
    scoring_version: Mapped[str] = mapped_column(String(10))
    demo_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    pdf_path: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # The three headline percentages: answer accuracy, cheating suspicion (camera + writing) and response style.
    accuracy_pct: Mapped[float | None] = mapped_column(Float)
    integrity_risk_pct: Mapped[float | None] = mapped_column(Float)
    camera_risk_pct: Mapped[float | None] = mapped_column(Float)
    text_ai_risk_pct: Mapped[float | None] = mapped_column(Float)
    style_pct: Mapped[float | None] = mapped_column(Float)
    style_breakdown: Mapped[dict | None] = mapped_column(JSON)
    integrity_detail: Mapped[dict | None] = mapped_column(JSON)
    __table_args__ = (Index("ix_reports_created", "created_at"),)


class Recommendation(Base):
    __tablename__ = "recommendations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    report_id: Mapped[str] = mapped_column(ForeignKey("interview_reports.id", ondelete="CASCADE"), index=True)
    priority: Mapped[str] = mapped_column(String(16))
    topic: Mapped[str] = mapped_column(String(200))
    explanation: Mapped[str] = mapped_column(Text)
    why_it_matters: Mapped[str] = mapped_column(Text)
    related_question_id: Mapped[str | None] = mapped_column(ForeignKey("interview_questions.id", ondelete="SET NULL"))
    activity: Mapped[str] = mapped_column(Text)
    expected_improvement: Mapped[str] = mapped_column(Text)
    __table_args__ = (CheckConstraint("priority IN ('high','medium','recommended')", name="ck_rec_priority"),)


class LearningRoadmap(Base):
    __tablename__ = "learning_roadmaps"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    report_id: Mapped[str] = mapped_column(ForeignKey("interview_reports.id", ondelete="CASCADE"), unique=True)
    plan: Mapped[list] = mapped_column(JSON)


class InterviewComparison(Base):
    __tablename__ = "interview_comparisons"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="CASCADE"), index=True)
    base_session_id: Mapped[str] = mapped_column(ForeignKey("interview_sessions.id", ondelete="CASCADE"))
    compare_session_id: Mapped[str] = mapped_column(ForeignKey("interview_sessions.id", ondelete="CASCADE"))
    deltas: Mapped[dict] = mapped_column(JSON)


class AIUsageLog(Base):
    __tablename__ = "ai_usage_log"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("user_profiles.id", ondelete="SET NULL"), index=True)
    provider: Mapped[str] = mapped_column(String(40))
    purpose: Mapped[str] = mapped_column(String(40))
    tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class UsageEvent(Base):
    """One row per interview started. Daily limits count THESE (not sessions), so deleting an interview
    can't be used to dodge the per-user limit or the global AI spending cap."""
    __tablename__ = "usage_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), index=True)  # deliberately not a FK
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class AdminAuditLog(Base):
    """Who did what to whom. No candidate content is ever stored here."""
    __tablename__ = "admin_audit_log"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    actor_id: Mapped[str] = mapped_column(String(36), index=True)
    action: Mapped[str] = mapped_column(String(60))
    target_id: Mapped[str | None] = mapped_column(String(36))
    detail: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


# ===================================================================================== hiring (companies)
class Organization(Base):
    """A company that runs hiring interviews through MockView."""
    __tablename__ = "organizations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(160))
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="RESTRICT"), index=True)
    website: Mapped[str | None] = mapped_column(String(200))
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    settings: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class OrganizationMember(Base):
    __tablename__ = "organization_members"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(12), default="recruiter")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (
        UniqueConstraint("org_id", "user_id", name="uq_member_org_user"),
        CheckConstraint("role IN ('owner','admin','recruiter','viewer')", name="ck_member_role"),
    )


class JobPosition(Base):
    """One opening and how its interviews are run: topic, interview types, question mix, schedule and proctoring."""
    __tablename__ = "job_positions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    specialization_slug: Mapped[str] = mapped_column(String(100))  # closest of the 64 fields: skills radar + topics
    level: Mapped[str] = mapped_column(String(20), default="mid")
    difficulty: Mapped[str] = mapped_column(String(20), default="medium")
    language: Mapped[str] = mapped_column(String(5), default="en")
    interview_types: Mapped[str] = mapped_column(String(10), default="both")      # technical | hr | both
    schedule_mode: Mapped[str] = mapped_column(String(14), default="back_to_back")  # back_to_back | separate
    technical_duration_min: Mapped[int] = mapped_column(Integer, default=45)
    hr_duration_min: Mapped[int] = mapped_column(Integer, default=30)
    technical_questions: Mapped[int] = mapped_column(Integer, default=8)
    hr_questions: Mapped[int] = mapped_column(Integer, default=6)
    question_source: Mapped[str] = mapped_column(String(10), default="ai")        # ai | company | mixed
    coding_count: Mapped[int] = mapped_column(Integer, default=0)
    coding_category: Mapped[str | None] = mapped_column(String(40))
    coding_language: Mapped[str | None] = mapped_column(String(20))
    coding_difficulty: Mapped[str | None] = mapped_column(String(10))
    scenario_count: Mapped[int] = mapped_column(Integer, default=0)
    expected_applicants: Mapped[int | None] = mapped_column(Integer)
    accept_count: Mapped[int | None] = mapped_column(Integer)                     # how many pass the screening
    max_warnings: Mapped[int] = mapped_column(Integer, default=5)
    require_camera: Mapped[bool] = mapped_column(Boolean, default=True)
    record_video: Mapped[bool] = mapped_column(Boolean, default=True)
    # A recording is kept for human review only when BOTH thresholds are met; otherwise it is deleted.
    review_accuracy_threshold: Mapped[float] = mapped_column(Float, default=70.0)
    review_integrity_threshold: Mapped[float] = mapped_column(Float, default=50.0)
    status: Mapped[str] = mapped_column(String(10), default="draft")
    created_by: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
    __table_args__ = (
        CheckConstraint("interview_types IN ('technical','hr','both')", name="ck_position_types"),
        CheckConstraint("schedule_mode IN ('back_to_back','separate')", name="ck_position_schedule"),
        CheckConstraint("question_source IN ('ai','company','mixed')", name="ck_position_source"),
        CheckConstraint("status IN ('draft','open','closed')", name="ck_position_status"),
        CheckConstraint("technical_questions BETWEEN 3 AND 10 AND hr_questions BETWEEN 3 AND 10", name="ck_position_counts"),
        CheckConstraint("max_warnings BETWEEN 1 AND 20", name="ck_position_warnings"),
    )


class PositionQuestion(Base):
    """A question a company wrote itself. The AI reviews it before it can be used."""
    __tablename__ = "position_questions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    position_id: Mapped[str] = mapped_column(ForeignKey("job_positions.id", ondelete="CASCADE"), index=True)
    interview_kind: Mapped[str] = mapped_column(String(10), default="technical")
    qtype: Mapped[str] = mapped_column(String(10), default="verbal")
    text: Mapped[str] = mapped_column(Text)
    expected_answer: Mapped[str | None] = mapped_column(Text)
    payload: Mapped[dict | None] = mapped_column(JSON)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    review_status: Mapped[str] = mapped_column(String(16), default="pending")
    review: Mapped[dict | None] = mapped_column(JSON)  # issues, suggestion, improved text, difficulty estimate
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (
        CheckConstraint("interview_kind IN ('technical','hr')", name="ck_pq_kind"),
        CheckConstraint("qtype IN ('verbal','coding','scenario')", name="ck_pq_qtype"),
        CheckConstraint("review_status IN ('pending','valid','needs_revision','approved')", name="ck_pq_review"),
    )


class ApplicantImport(Base):
    __tablename__ = "applicant_imports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    position_id: Mapped[str] = mapped_column(ForeignKey("job_positions.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(20))  # csv | google_sheet | manual
    filename: Mapped[str | None] = mapped_column(String(200))
    total_rows: Mapped[int] = mapped_column(Integer, default=0)
    created_count: Mapped[int] = mapped_column(Integer, default=0)
    skipped_count: Mapped[int] = mapped_column(Integer, default=0)
    column_map: Mapped[dict] = mapped_column(JSON, default=dict)
    errors: Mapped[list] = mapped_column(JSON, default=list)
    created_by: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Applicant(Base):
    """A person who applied to a position. Everything from the form is kept in `extra`."""
    __tablename__ = "applicants"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    position_id: Mapped[str] = mapped_column(ForeignKey("job_positions.id", ondelete="CASCADE"), index=True)
    import_id: Mapped[str | None] = mapped_column(ForeignKey("applicant_imports.id", ondelete="SET NULL"))
    full_name: Mapped[str] = mapped_column(String(160))
    email: Mapped[str] = mapped_column(String(254))
    email_normalized: Mapped[str] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(40))
    cv_url: Mapped[str | None] = mapped_column(String(500))
    cv_text: Mapped[str | None] = mapped_column(Text)
    extra: Mapped[dict] = mapped_column(JSON, default=dict)
    source: Mapped[str] = mapped_column(String(20), default="manual")
    status: Mapped[str] = mapped_column(String(16), default="imported")
    flags: Mapped[list] = mapped_column(JSON, default=list)  # e.g. duplicate phone, shared device
    review_required: Mapped[bool] = mapped_column(Boolean, default=False)
    decision: Mapped[str | None] = mapped_column(String(12))  # accepted | rejected | shortlisted
    decision_note: Mapped[str | None] = mapped_column(Text)
    decided_by: Mapped[str | None] = mapped_column(String(36))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (
        # One application per person per position, by normalized e-mail.
        UniqueConstraint("position_id", "email_normalized", name="uq_applicant_position_email"),
        CheckConstraint("status IN ('imported','invited','verified','in_progress','completed','needs_review',"
                        "'disqualified')", name="ck_applicant_status"),
        CheckConstraint("decision IS NULL OR decision IN ('accepted','rejected','shortlisted')", name="ck_applicant_decision"),
    )


class Invitation(Base):
    """A scheduled interview for one applicant. The code that unlocks it is e-mailed once and stored only as a hash."""
    __tablename__ = "invitations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    position_id: Mapped[str] = mapped_column(ForeignKey("job_positions.id", ondelete="CASCADE"), index=True)
    applicant_id: Mapped[str] = mapped_column(ForeignKey("applicants.id", ondelete="CASCADE"), index=True)
    kinds: Mapped[str] = mapped_column(String(10))  # technical | hr | both (both = back to back in one sitting)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    duration_min: Mapped[int] = mapped_column(Integer)
    join_early_min: Mapped[int] = mapped_column(Integer, default=15)
    late_grace_min: Mapped[int] = mapped_column(Integer, default=30)
    group_label: Mapped[str | None] = mapped_column(String(80))
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    code_hint: Mapped[str | None] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(12), default="scheduled")
    email_status: Mapped[str] = mapped_column(String(10), default="none")  # none | queued | sent | failed | manual
    email_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    otp_hash: Mapped[str | None] = mapped_column(String(64))
    otp_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    otp_attempts: Mapped[int] = mapped_column(Integer, default=0)
    otp_sends: Mapped[int] = mapped_column(Integer, default=0)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verified_name: Mapped[str | None] = mapped_column(String(160))
    device_hash: Mapped[str | None] = mapped_column(String(64), index=True)
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    identity_snapshot_path: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (
        UniqueConstraint("applicant_id", "kinds", name="uq_invitation_applicant_kinds"),
        CheckConstraint("kinds IN ('technical','hr','both')", name="ck_invitation_kinds"),
        CheckConstraint("status IN ('scheduled','sent','verified','in_progress','completed','expired','revoked',"
                        "'terminated')", name="ck_invitation_status"),
    )


class ProctoringEvent(Base):
    """Something the camera or the desktop app noticed during a hiring interview."""
    __tablename__ = "proctoring_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("interview_sessions.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    severity: Mapped[str] = mapped_column(String(8), default="info")  # info | warning | critical
    counted: Mapped[bool] = mapped_column(Boolean, default=False)       # counted as one of the N warnings
    detail: Mapped[dict | None] = mapped_column(JSON)
    client_ts: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (CheckConstraint("severity IN ('info','warning','critical')", name="ck_proctor_severity"),)


class InterviewRecording(Base):
    """Camera recording of a hiring interview. Deleted after scoring unless kept for human review."""
    __tablename__ = "interview_recordings"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("interview_sessions.id", ondelete="CASCADE"), unique=True)
    storage_dir: Mapped[str] = mapped_column(String(300))
    mime: Mapped[str] = mapped_column(String(60), default="video/webm")
    chunks: Mapped[int] = mapped_column(Integer, default=0)
    bytes: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(10), default="recording")
    retained_reason: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (CheckConstraint("status IN ('recording','stored','retained','deleted')", name="ck_recording_status"),)


class EmailOutbox(Base):
    """Outgoing e-mail queue: rows are written in the same transaction as the change that needs them, then sent."""
    __tablename__ = "email_outbox"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    to_email: Mapped[str] = mapped_column(String(254))
    subject: Mapped[str] = mapped_column(String(250))
    body_text: Mapped[str] = mapped_column(Text)
    body_html: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(String(20))  # invitation | otp | reminder
    status: Mapped[str] = mapped_column(String(10), default="queued")
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text)
    invitation_id: Mapped[str | None] = mapped_column(ForeignKey("invitations.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint("status IN ('queued','sent','failed')", name="ck_outbox_status"),
        Index("ix_outbox_status_created", "status", "created_at"),
    )


# ===================================================================================== practice extras
class DailyChallenge(Base):
    """One question per field per day, the same for everyone who practices that field that day."""
    __tablename__ = "daily_challenges"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    day: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD (UTC)
    specialization_slug: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(30))
    qtype: Mapped[str] = mapped_column(String(10), default="verbal")
    text: Mapped[str] = mapped_column(Text)
    reference_elements: Mapped[list] = mapped_column(JSON, default=list)
    payload: Mapped[dict | None] = mapped_column(JSON)
    demo_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (UniqueConstraint("day", "specialization_slug", name="uq_challenge_day_field"),)


class ChallengeAttempt(Base):
    __tablename__ = "challenge_attempts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    challenge_id: Mapped[str] = mapped_column(ForeignKey("daily_challenges.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="CASCADE"), index=True)
    day: Mapped[str] = mapped_column(String(10), index=True)
    answer: Mapped[str] = mapped_column(Text)
    code: Mapped[str | None] = mapped_column(Text)
    score: Mapped[float] = mapped_column(Float)
    verdict: Mapped[str] = mapped_column(String(20))
    feedback: Mapped[dict] = mapped_column(JSON, default=dict)
    demo_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    __table_args__ = (UniqueConstraint("challenge_id", "user_id", name="uq_attempt_challenge_user"),)


class PracticeGoal(Base):
    """A person's own weekly target, shown on the progress page."""
    __tablename__ = "practice_goals"
    user_id: Mapped[str] = mapped_column(ForeignKey("user_profiles.id", ondelete="CASCADE"), primary_key=True)
    weekly_interviews: Mapped[int] = mapped_column(Integer, default=2)
    weekly_challenges: Mapped[int] = mapped_column(Integer, default=5)
    target_score: Mapped[int] = mapped_column(Integer, default=75)
    focus_slug: Mapped[str | None] = mapped_column(String(100))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
