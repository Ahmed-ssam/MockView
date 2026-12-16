"""API response models. Hidden grading data (reference_elements, scores) is deliberately absent."""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


METRIC_KEYS = ("duration_s", "long_pauses", "pause_count", "pasted_chars", "typed_chars", "paste_events",
               "keystrokes", "edits", "focus_losses")


class AnswerIn(BaseModel):
    text: str = Field("", max_length=6000)
    skipped: bool = False
    source: Literal["text", "voice"] = "text"
    code: str | None = Field(None, max_length=20000)          # live-coding answers
    code_language: str | None = Field(None, max_length=20)
    # Delivery numbers measured by the app (speaking time, pauses, typing/paste counts). Unknown keys are dropped.
    metrics: dict[str, float] | None = None

    @field_validator("metrics")
    @classmethod
    def _only_known(cls, v: dict | None) -> dict | None:
        if not v:
            return None
        return {k: float(x) for k, x in v.items() if k in METRIC_KEYS and isinstance(x, (int, float)) and 0 <= x <= 1e6}


class QuestionOut(BaseModel):
    id: str  # "intro" for the warm-up introduction
    position: int  # 0 for the introduction, 1..10 for main questions (follow-ups share their parent's)
    text: str
    is_followup: bool
    kind: Literal["intro", "main", "followup"] = "main"
    qtype: Literal["verbal", "coding", "scenario"] = "verbal"
    payload: dict | None = None  # coding: statement, starter code, examples; scenario: role, situation, artifacts


class MessageOut(BaseModel):
    role: Literal["interviewer", "candidate"]
    text: str
    question_id: str | None = None


class Progress(BaseModel):
    answered_main: int
    total_main: int = 10
    current_position: int | None


class InterviewerOut(BaseModel):
    role_title: str
    avatar_url: str
    personality: str
    voice_gender: str = "male"


class HiringInfo(BaseModel):
    company: str
    position_title: str
    interview_kind: Literal["technical", "hr"]
    max_warnings: int
    warning_count: int
    require_camera: bool
    record_video: bool
    terminated_reason: str | None = None
    next_kind: Literal["technical", "hr"] | None = None  # back-to-back: the interview that starts after this one


class InterviewView(BaseModel):
    id: str
    status: str
    demo_mode: bool
    specialization_slug: str
    specialization_name: str
    level: str
    difficulty: str
    language: str
    duration_min: int | None
    mode: Literal["text", "voice", "both"]
    interviewer: InterviewerOut
    progress: Progress
    current_question: QuestionOut | None
    messages: list[MessageOut]
    ready_to_finish: bool
    started_at: datetime
    context: Literal["practice", "hiring", "challenge"] = "practice"
    hiring: HiringInfo | None = None


class AnswerResult(BaseModel):
    interviewer_message: str
    next_question: QuestionOut | None
    progress: Progress
    ready_to_finish: bool
    demo_mode: bool
