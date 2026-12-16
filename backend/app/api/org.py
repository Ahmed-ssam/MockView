"""Company (organization) API: positions, questions, applicants, scheduling, invitations, dashboard, reviews.
Every route needs a signed-in company member; roles are checked in the hiring services."""
from __future__ import annotations

import os

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session

from app.ai.provider import LLMError, LLMProvider, get_provider
from app.core.ratelimit import RateLimiter
from app.core.security import CurrentUser, require_staff
from app.db.session import get_db
from app.hiring import applicants, dashboard, emails, invitations, orgs, questions
from app.services.interview_engine import EngineError

router = APIRouter(prefix="/org", tags=["company"])
_write_limit = RateLimiter(max_requests=int(os.getenv("ORG_WRITE_RATE_LIMIT", "60")), window_s=60)
W = [Depends(_write_limit.dependency())]


def _wrap(db: Session, fn):
    try:
        return fn()
    except EngineError as e:
        db.rollback()
        raise HTTPException(e.status, e.message)
    except LLMError:
        db.rollback()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The AI service is temporarily unavailable. Please try again.")


@router.get("/me")
def me(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    from app.hiring.common import hosted_only
    _wrap(db, hosted_only)
    found = orgs.membership(db, user.id)
    return {"organization": orgs.org_view(db, *[found[0], found[1].role]) if found else None,
            "email_configured": emails.smtp_configured()}


@router.post("", status_code=201, dependencies=W)
def create_org(body: orgs.OrgIn, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: orgs.create_org(db, user.id, user.email, body))


@router.put("", dependencies=W)
def update_org(body: orgs.OrgIn, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: orgs.update_org(db, user.id, body))


@router.get("/options")
def options(user: CurrentUser = Depends(require_staff)):
    return orgs.options()


# ------------------------------------------------------------------ positions
@router.get("/positions")
def list_positions(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: orgs.list_positions(db, user.id))


@router.post("/positions", status_code=201, dependencies=W)
def create_position(body: orgs.PositionIn, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: orgs.create_position(db, user.id, body))


@router.get("/positions/{pid}")
def get_position(pid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: orgs.position_detail(db, user.id, pid))


@router.put("/positions/{pid}", dependencies=W)
def update_position(pid: str, body: orgs.PositionIn, user: CurrentUser = Depends(require_staff),
                    db: Session = Depends(get_db)):
    return _wrap(db, lambda: orgs.update_position(db, user.id, pid, body))


@router.post("/positions/{pid}/status/{new_status}", dependencies=W)
def set_status(pid: str, new_status: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: orgs.set_status(db, user.id, pid, new_status))


@router.get("/positions/{pid}/dashboard")
def position_dashboard(pid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: dashboard.position_dashboard(db, user.id, pid))


# ------------------------------------------------------------------ company questions
@router.get("/positions/{pid}/questions")
def list_questions(pid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: questions.list_questions(db, user.id, pid))


@router.post("/positions/{pid}/questions", status_code=201, dependencies=W)
def add_question(pid: str, body: questions.QuestionIn, user: CurrentUser = Depends(require_staff),
                 db: Session = Depends(get_db), provider: LLMProvider = Depends(get_provider)):
    return _wrap(db, lambda: questions.add_question(db, user.id, pid, body, provider))


@router.put("/positions/{pid}/questions/{qid}", dependencies=W)
def update_question(pid: str, qid: str, body: questions.QuestionIn, user: CurrentUser = Depends(require_staff),
                    db: Session = Depends(get_db), provider: LLMProvider = Depends(get_provider)):
    return _wrap(db, lambda: questions.update_question(db, user.id, pid, qid, body, provider))


@router.post("/positions/{pid}/questions/{qid}/accept-suggestion", dependencies=W)
def accept_suggestion(pid: str, qid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: questions.accept_suggestion(db, user.id, pid, qid))


@router.post("/positions/{pid}/questions/{qid}/approve", dependencies=W)
def approve_question(pid: str, qid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: questions.approve_anyway(db, user.id, pid, qid))


@router.delete("/positions/{pid}/questions/{qid}", status_code=204, dependencies=W)
def delete_question(pid: str, qid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    _wrap(db, lambda: questions.delete_question(db, user.id, pid, qid))


# ------------------------------------------------------------------ applicants
@router.get("/positions/{pid}/applicants")
def list_applicants(pid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: applicants.list_applicants(db, user.id, pid))


@router.post("/positions/{pid}/applicants", status_code=201, dependencies=W)
def add_applicant(pid: str, body: applicants.ApplicantIn, user: CurrentUser = Depends(require_staff),
                  db: Session = Depends(get_db)):
    return _wrap(db, lambda: applicants.add_applicant(db, user.id, pid, body))


@router.post("/positions/{pid}/applicants/import", dependencies=W)
async def import_applicants(pid: str, file: UploadFile = File(...), user: CurrentUser = Depends(require_staff),
                            db: Session = Depends(get_db)):
    data = await file.read(applicants.MAX_BYTES + 1)
    return _wrap(db, lambda: applicants.import_csv(db, user.id, pid, data, file.filename))


@router.post("/positions/{pid}/applicants/import-sheet", dependencies=W)
def import_sheet(pid: str, body: applicants.SheetIn, user: CurrentUser = Depends(require_staff),
                 db: Session = Depends(get_db)):
    return _wrap(db, lambda: applicants.import_google_sheet(db, user.id, pid, body.url))


@router.get("/applicants/{aid}")
def applicant_detail(aid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: dashboard.applicant_detail(db, user.id, aid))


@router.post("/applicants/{aid}/cv", dependencies=W)
async def upload_cv(aid: str, file: UploadFile = File(...), user: CurrentUser = Depends(require_staff),
                    db: Session = Depends(get_db)):
    data = await file.read(2 * 1024 * 1024 + 1)
    return _wrap(db, lambda: applicants.attach_cv(db, user.id, aid, data))


@router.post("/applicants/{aid}/decision", dependencies=W)
def decision(aid: str, body: applicants.DecisionIn, user: CurrentUser = Depends(require_staff),
             db: Session = Depends(get_db)):
    return _wrap(db, lambda: applicants.decide(db, user.id, aid, body))


@router.delete("/applicants/{aid}", status_code=204, dependencies=W)
def delete_applicant(aid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    _wrap(db, lambda: applicants.delete_applicant(db, user.id, aid))


# ------------------------------------------------------------------ scheduling and invitations
@router.post("/positions/{pid}/schedule", dependencies=W)
def schedule(pid: str, body: invitations.ScheduleIn, user: CurrentUser = Depends(require_staff),
             db: Session = Depends(get_db)):
    return _wrap(db, lambda: invitations.schedule(db, user.id, pid, body))


@router.post("/positions/{pid}/invitations/send", dependencies=W)
def send_invitations(pid: str, body: invitations.SendIn, background: BackgroundTasks,
                     user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: invitations.send(db, user.id, pid, body))


@router.post("/invitations/{iid}/revoke", dependencies=W)
def revoke(iid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: invitations.revoke(db, user.id, iid))


@router.post("/invitations/{iid}/reset-device", dependencies=W)
def reset_device(iid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return _wrap(db, lambda: invitations.reset_device(db, user.id, iid))


@router.get("/invitations/{iid}/snapshot")
def snapshot(iid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    path = _wrap(db, lambda: dashboard.snapshot_for(db, user.id, iid))
    return FileResponse(path, headers={"Cache-Control": "no-store"})


@router.get("/sessions/{sid}/recording")
def recording(sid: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    from app.hiring.proctoring import iter_recording
    rec = _wrap(db, lambda: dashboard.recording_for(db, user.id, sid))
    return StreamingResponse(iter_recording(rec), media_type=rec.mime or "video/webm",
                             headers={"Cache-Control": "no-store", "Content-Disposition": "inline"})


@router.post("/email/flush", dependencies=W)
def flush_email(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    _wrap(db, lambda: orgs.require_member(db, user.id, "recruiter"))
    return emails.flush(db)
