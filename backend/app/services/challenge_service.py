"""Daily interview challenges: one question per field per day, answered in a few minutes, scored like an interview
question (same deterministic engine) and counted toward your streak."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ai.demo import demo_plan, demo_style, demo_turn
from app.ai.prompts import challenge_prompt, turn_prompt
from app.ai.provider import LLMProvider
from app.ai.schemas import AnswerTurn, SingleQuestion
from app.db.models import ChallengeAttempt, DailyChallenge, InterviewSession, PracticeGoal, Specialization
from app.interviewers.data import persona_prompt
from app.scoring.engine import QuestionEval, score_question
from app.scoring.style import measure, score_style
from app.services.interview_engine import EngineError
from app.services.seed import ensure_profile
from app.specializations.catalog import get_specialization

log = logging.getLogger("mockview.challenge")
ROTATION = ("fundamentals", "problem_solving", "deep_dive", "scenario", "critical_thinking", "problem_solving",
            "behavioral")


class ChallengeAnswerIn(BaseModel):
    text: str = Field(min_length=1, max_length=6000)
    source: str = Field("text", pattern="^(text|voice)$")
    metrics: dict[str, float] | None = None


def today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def default_field(db: Session, user_id: str) -> str:
    g = db.get(PracticeGoal, user_id)
    if g and g.focus_slug and get_specialization(g.focus_slug):
        return g.focus_slug
    row = (db.query(Specialization.slug).join(InterviewSession, InterviewSession.specialization_id == Specialization.id)
           .filter(InterviewSession.user_id == user_id, InterviewSession.context == "practice")
           .order_by(InterviewSession.started_at.desc()).first())
    return row[0] if row and get_specialization(row[0]) else "software-engineering"


def get_or_create(db: Session, slug: str, provider: LLMProvider, day: str | None = None) -> DailyChallenge:
    day = day or today()
    spec = get_specialization(slug)
    if spec is None:
        raise EngineError(404, "Unknown field")
    found = db.query(DailyChallenge).filter_by(day=day, specialization_slug=slug).one_or_none()
    if found:
        return found
    category = ROTATION[datetime.fromisoformat(day).toordinal() % len(ROTATION)]
    if provider.is_demo:
        idx = datetime.fromisoformat(day).toordinal() % 10
        slots = [category] * 10
        q = demo_plan(spec, slots).questions[idx]
        text, refs, demo = q.text, q.reference_elements, True
    else:
        system, user = challenge_prompt(spec, category, "mid", day)
        q = provider.complete_json(system, user, SingleQuestion)  # may raise LLMError
        text, refs, demo = q.text.strip(), [r.strip() for r in q.reference_elements], False
    row = DailyChallenge(day=day, specialization_slug=slug, category=category, qtype="verbal", text=text,
                         reference_elements=refs, demo_mode=demo)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:  # someone else created today's challenge at the same moment
        db.rollback()
        row = db.query(DailyChallenge).filter_by(day=day, specialization_slug=slug).one()
    return row


def _attempt_out(a: ChallengeAttempt | None) -> dict | None:
    if a is None:
        return None
    return {"score": a.score, "verdict": a.verdict, "answer": a.answer, "feedback": a.feedback,
            "demo_mode": a.demo_mode, "created_at": a.created_at}


def view(db: Session, user_id: str, slug: str | None, provider: LLMProvider) -> dict:
    slug = slug or default_field(db, user_id)
    ch = get_or_create(db, slug, provider)
    spec = get_specialization(slug)
    attempt = db.query(ChallengeAttempt).filter_by(challenge_id=ch.id, user_id=user_id).one_or_none()
    from app.services.progress_service import streaks, _day
    days = {_day(d) for (d,) in db.query(ChallengeAttempt.day).filter_by(user_id=user_id)}
    return {"id": ch.id, "day": ch.day, "field": {"slug": slug, "name": spec.name}, "category": ch.category,
            "text": ch.text, "demo_mode": ch.demo_mode, "attempt": _attempt_out(attempt),
            "streak": streaks(days, datetime.now(timezone.utc).date())}


def answer(db: Session, user_id: str, challenge_id: str, body: ChallengeAnswerIn, provider: LLMProvider) -> dict:
    ch = db.get(DailyChallenge, challenge_id)
    if ch is None:
        raise EngineError(404, "Challenge not found")
    if ch.day != today():
        raise EngineError(409, "That challenge has expired. Try today's challenge.")
    if db.query(ChallengeAttempt.id).filter_by(challenge_id=ch.id, user_id=user_id).first():
        raise EngineError(409, "You've already answered today's challenge. Come back tomorrow for a new one.")
    spec = get_specialization(ch.specialization_slug)
    text = body.text.strip()
    measured = measure(text, dict(body.metrics or {}, source=body.source))
    if ch.demo_mode or provider.is_demo:
        turn = demo_turn(ch.reference_elements, text, False)
        turn.style = demo_style(text)
        demo = True
    else:
        system, user = turn_prompt(spec, "mid", "adaptive", "en", persona_prompt("friendly", "experienced"),
                                   ch.category, ch.text, ch.reference_elements, text, None, False, metrics=measured)
        turn = provider.complete_json(system, user, AnswerTurn)  # may raise LLMError: nothing saved
        demo = False
    e = turn.evaluation
    scored = score_question(QuestionEval(1, ch.category, {"correctness": e.correctness, "completeness": e.completeness,
                                                          "depth": e.depth, "relevance": e.relevance,
                                                          "clarity": e.clarity}, e.verdict, {}))
    style = score_style(turn.style.model_dump(), measured).as_dict()
    ensure_profile(db, user_id)
    a = ChallengeAttempt(challenge_id=ch.id, user_id=user_id, day=ch.day, answer=text, score=scored.score,
                         verdict=e.verdict, demo_mode=demo,
                         feedback={"did_well": e.did_well, "missing": e.missing, "explanation": e.explanation,
                                   "improved_answer": e.improved_answer, "tip": e.tip,
                                   "expected_elements": e.expected_elements or ch.reference_elements, "style": style})
    db.add(a)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise EngineError(409, "You've already answered today's challenge.")
    return view(db, user_id, ch.specialization_slug, provider)


def history(db: Session, user_id: str) -> list[dict]:
    rows = (db.query(ChallengeAttempt, DailyChallenge).join(DailyChallenge, DailyChallenge.id == ChallengeAttempt.challenge_id)
            .filter(ChallengeAttempt.user_id == user_id).order_by(ChallengeAttempt.created_at.desc()).limit(60).all())
    out = []
    for a, ch in rows:
        spec = get_specialization(ch.specialization_slug)
        out.append({"day": ch.day, "field": spec.name if spec else ch.specialization_slug, "category": ch.category,
                    "question": ch.text, "score": a.score, "verdict": a.verdict, "demo_mode": a.demo_mode})
    return out
