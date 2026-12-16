"""Applicant API for hiring interviews.

Public (no sign-in): look up an invitation code, request the one-time e-mail code, verify and receive a
device-bound applicant token. With that token: start/resume the interview, report proctoring events, upload the
identity photo and the camera recording. Answers and finishing use the normal /interviews routes.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.ai.provider import LLMError, LLMProvider, get_provider
from app.core.ratelimit import RateLimiter
from app.core.security import CurrentUser, get_current_user
from app.db.session import get_db
from app.hiring import invitations, proctoring, sessions
from app.hiring.common import hosted_only
from app.services.interview_engine import EngineError

router = APIRouter(prefix="/hiring", tags=["hiring"])
# Code guessing is the main abuse risk here: keep these tight per IP.
_code_limit = RateLimiter(max_requests=20, window_s=300)
_session_limit = RateLimiter(max_requests=240, window_s=60)
C = [Depends(_code_limit.dependency())]
S = [Depends(_session_limit.dependency())]


def _wrap(db: Session, fn):
    try:
        hosted_only()
        return fn()
    except EngineError as e:
        db.rollback()
        raise HTTPException(e.status, e.message)
    except LLMError:
        db.rollback()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY,
                            "The interview couldn't be prepared right now. Nothing was lost; please try again.")


@router.post("/lookup", dependencies=C)
def lookup(body: invitations.LookupIn, db: Session = Depends(get_db)):
    return _wrap(db, lambda: invitations.lookup(db, body.code))


@router.post("/verify/start", dependencies=C)
def verify_start(body: invitations.LookupIn, db: Session = Depends(get_db)):
    return _wrap(db, lambda: invitations.start_verification(db, body.code))


@router.post("/verify/complete", dependencies=C)
def verify_complete(body: invitations.VerifyIn, db: Session = Depends(get_db)):
    return _wrap(db, lambda: invitations.complete_verification(db, body))


class StartIn(BaseModel):
    kind: str | None = None


@router.get("/session", dependencies=S)
def session_info(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """The invitation behind an applicant token, with the company's current settings."""
    return _wrap(db, lambda: sessions.info(db, user))


@router.post("/session/start", dependencies=S)
def start(body: StartIn, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db),
          provider: LLMProvider = Depends(get_provider)):
    return _wrap(db, lambda: sessions.start(db, user, provider, body.kind))


@router.post("/session/{sid}/events", dependencies=S)
def events(sid: str, body: proctoring.EventsIn, user: CurrentUser = Depends(get_current_user),
           db: Session = Depends(get_db), provider: LLMProvider = Depends(get_provider)):
    return _wrap(db, lambda: proctoring.record_events(db, user, sid, body, provider))


@router.get("/session/{sid}/proctoring", dependencies=S)
def proctoring_state(sid: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return _wrap(db, lambda: proctoring.state(db, user, sid))


@router.post("/session/{sid}/identity", dependencies=S)
async def identity(sid: str, file: UploadFile = File(...), user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    data = await file.read(2 * 1024 * 1024 + 1)
    return _wrap(db, lambda: proctoring.save_snapshot(db, user, sid, data))


@router.post("/session/{sid}/recording", dependencies=S)
async def recording_chunk(sid: str, seq: int = Form(..., ge=0, le=100000), file: UploadFile = File(...),
                          user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    data = await file.read(proctoring.MAX_CHUNK + 1)
    return _wrap(db, lambda: proctoring.add_chunk(db, user, sid, seq, data, file.content_type))


@router.post("/session/{sid}/leave", dependencies=S)
def leave(sid: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db),
          provider: LLMProvider = Depends(get_provider)):
    return _wrap(db, lambda: sessions.leave(db, user, sid, provider))
