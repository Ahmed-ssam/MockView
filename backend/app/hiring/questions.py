"""Questions a company writes itself, and the AI review that must pass before they are used."""
from __future__ import annotations

import logging
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai.demo import demo_review
from app.ai.prompts import review_prompt
from app.ai.provider import LLMError, LLMProvider
from app.ai.schemas import QuestionReview
from app.db.models import JobPosition, PositionQuestion
from app.hiring.orgs import audit, get_position, require_member
from app.services.interview_engine import EngineError

log = logging.getLogger("mockview.hiring.questions")


class QuestionIn(BaseModel):
    interview_kind: Literal["technical", "hr"] = "technical"
    qtype: Literal["verbal", "coding", "scenario"] = "verbal"
    text: str = Field(min_length=10, max_length=4000)
    expected_answer: str | None = Field(None, max_length=4000)
    # coding: language, starter_code, examples [{input, output}], hidden_tests [{input, expected}], reference_solution
    # scenario: role, situation, artifacts [{label, content}], task
    payload: dict | None = None


def _out(q: PositionQuestion) -> dict:
    return {"id": q.id, "interview_kind": q.interview_kind, "qtype": q.qtype, "text": q.text,
            "expected_answer": q.expected_answer, "payload": q.payload, "sort_order": q.sort_order,
            "review_status": q.review_status, "review": q.review, "usable": q.review_status in ("valid", "approved")}


def run_review(db: Session, q: PositionQuestion, provider: LLMProvider) -> None:
    pos = db.get(JobPosition, q.position_id)
    try:
        if provider.is_demo:
            r = demo_review(q.text, q.qtype)
        else:
            system, user = review_prompt(q.interview_kind, q.qtype, q.text, q.expected_answer, q.payload,
                                         pos.title, pos.description, pos.level)
            r = provider.complete_json(system, user, QuestionReview)
    except LLMError:
        log.warning("question review failed; leaving it pending", exc_info=True)
        q.review_status, q.review = "pending", {"issues": [], "suggestion": "The AI review couldn't run. Try again."}
        return
    q.review = r.model_dump()
    q.review_status = "valid" if r.valid else "needs_revision"


def list_questions(db: Session, user_id: str, position_id: str) -> list[dict]:
    org, _ = require_member(db, user_id)
    get_position(db, org, position_id)
    rows = db.query(PositionQuestion).filter_by(position_id=position_id).order_by(PositionQuestion.sort_order,
                                                                                  PositionQuestion.created_at).all()
    return [_out(q) for q in rows]


def add_question(db: Session, user_id: str, position_id: str, body: QuestionIn, provider: LLMProvider) -> dict:
    org, _ = require_member(db, user_id, "recruiter")
    get_position(db, org, position_id)
    if body.qtype != "verbal" and body.interview_kind == "hr" and body.qtype == "coding":
        raise EngineError(422, "Live coding questions belong to the technical interview.")
    n = db.query(PositionQuestion).filter_by(position_id=position_id).count()
    if n >= 60:
        raise EngineError(422, "A position can have at most 60 company questions.")
    q = PositionQuestion(position_id=position_id, sort_order=n, review_status="pending", **body.model_dump())
    db.add(q)
    db.flush()
    run_review(db, q, provider)
    audit(db, user_id, "question.add", q.id, {"status": q.review_status})
    db.commit()
    return _out(q)


def _owned(db: Session, user_id: str, position_id: str, qid: str, role: str = "recruiter") -> PositionQuestion:
    org, _ = require_member(db, user_id, role)
    get_position(db, org, position_id)
    q = db.get(PositionQuestion, qid)
    if q is None or q.position_id != position_id:
        raise EngineError(404, "Question not found")
    return q


def update_question(db: Session, user_id: str, position_id: str, qid: str, body: QuestionIn,
                    provider: LLMProvider) -> dict:
    q = _owned(db, user_id, position_id, qid)
    for k, v in body.model_dump().items():
        setattr(q, k, v)
    run_review(db, q, provider)  # an edited question is reviewed again
    db.commit()
    return _out(q)


def accept_suggestion(db: Session, user_id: str, position_id: str, qid: str) -> dict:
    q = _owned(db, user_id, position_id, qid)
    improved = (q.review or {}).get("improved_text")
    if not improved:
        raise EngineError(409, "There's no suggested version for this question.")
    q.text, q.review_status = improved, "valid"
    q.review = dict(q.review or {}, accepted_suggestion=True)
    db.commit()
    return _out(q)


def approve_anyway(db: Session, user_id: str, position_id: str, qid: str) -> dict:
    """A hiring admin may overrule the AI review (recorded in the audit log)."""
    q = _owned(db, user_id, position_id, qid, role="admin")
    q.review_status = "approved"
    audit(db, user_id, "question.override", q.id)
    db.commit()
    return _out(q)


def delete_question(db: Session, user_id: str, position_id: str, qid: str) -> None:
    q = _owned(db, user_id, position_id, qid)
    db.delete(q)
    db.commit()


def usable_questions(db: Session, position_id: str, kind: str) -> list[PositionQuestion]:
    return (db.query(PositionQuestion)
            .filter(PositionQuestion.position_id == position_id, PositionQuestion.interview_kind == kind,
                    PositionQuestion.review_status.in_(("valid", "approved")))
            .order_by(PositionQuestion.sort_order, PositionQuestion.created_at).all())
