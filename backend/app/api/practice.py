"""Practice extras: progress tracking and daily interview challenges. Work in local mode and hosted mode."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.ai.provider import LLMError, LLMProvider, get_provider
from app.core.ratelimit import RateLimiter
from app.core.security import CurrentUser, require_staff
from app.db.session import get_db
from app.services import challenge_service, progress_service
from app.services.interview_engine import EngineError

router = APIRouter(tags=["practice"])
_limit = RateLimiter(max_requests=30, window_s=60)


def _wrap(db: Session, fn):
    try:
        return fn()
    except EngineError as e:
        db.rollback()
        raise HTTPException(e.status, e.message)
    except LLMError:
        db.rollback()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The AI is temporarily unavailable. Please try again.")


@router.get("/progress")
def progress(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return progress_service.progress(db, user.id)


@router.put("/progress/goal")
def set_goal(body: progress_service.GoalIn, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return progress_service.set_goal(db, user.id, body)


@router.get("/challenge/today", dependencies=[Depends(_limit.dependency())])
def challenge_today(field: str | None = Query(None, max_length=100), user: CurrentUser = Depends(require_staff),
                    db: Session = Depends(get_db), provider: LLMProvider = Depends(get_provider)):
    return _wrap(db, lambda: challenge_service.view(db, user.id, field, provider))


@router.post("/challenge/{challenge_id}/answer", dependencies=[Depends(_limit.dependency())])
def challenge_answer(challenge_id: str, body: challenge_service.ChallengeAnswerIn,
                     user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db),
                     provider: LLMProvider = Depends(get_provider)):
    return _wrap(db, lambda: challenge_service.answer(db, user.id, challenge_id, body, provider))


@router.get("/challenge/history")
def challenge_history(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return challenge_service.history(db, user.id)
