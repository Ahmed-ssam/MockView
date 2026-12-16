"""Scheduling, invitation e-mails and the applicant's identity check.

Identity rules, all enforced on the server:
  1. A random invitation code (80 bits) is e-mailed to the applicant; only its hash is stored. Sending again
     replaces the code, so an old e-mail stops working.
  2. At interview time a one-time 6-digit code is e-mailed to the same address (10 minutes, 5 tries, 5 sends).
  3. The first verified computer is bound to the invitation; the interview can't be opened on another one.
     A computer already used by a different applicant of the same position is refused and flagged.
  4. The interview can be opened only inside its time window, and the database allows one session per interview
     kind per invitation, so nobody can take the same interview twice.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from app.db.models import Applicant, Invitation, InterviewSession, JobPosition, Organization
from app.hiring import emails
from app.hiring.common import (
    aware, device_hash, hash_code, hash_otp, issue_applicant_token, mask_email, new_code, new_otp, now,
)
from app.hiring.orgs import audit, get_position, require_member
from app.services.interview_engine import EngineError

OTP_TTL = timedelta(minutes=10)
MAX_OTP_ATTEMPTS, MAX_OTP_SENDS = 5, 5


class ScheduleIn(BaseModel):
    applicant_ids: list[str] = Field(min_length=1, max_length=2000)
    # back_to_back: one sitting, HR starts right after technical. separate: two times.
    technical_at: datetime | None = None
    hr_at: datetime | None = None
    group_label: str | None = Field(None, max_length=80)
    stagger_min: int = Field(0, ge=0, le=240)   # 0 = the whole group at the same time
    join_early_min: int = Field(15, ge=0, le=120)
    late_grace_min: int = Field(30, ge=5, le=240)

    @model_validator(mode="after")
    def _tz(self) -> "ScheduleIn":
        for f in ("technical_at", "hr_at"):
            v = getattr(self, f)
            if v is not None and v.tzinfo is None:
                raise ValueError(f"{f} must include a time zone (send ISO 8601 with an offset)")
        return self


class SendIn(BaseModel):
    invitation_ids: list[str] | None = None   # None = every invitation of the position not sent yet
    resend: bool = False


class LookupIn(BaseModel):
    code: str = Field(min_length=8, max_length=40)


class VerifyIn(BaseModel):
    code: str = Field(min_length=8, max_length=40)
    otp: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    device_id: str = Field(min_length=16, max_length=128)
    full_name: str = Field(min_length=2, max_length=160)
    consent: bool


def _plan(pos: JobPosition, body: ScheduleIn) -> list[tuple[str, datetime, int]]:
    """(kinds, start, duration) for one applicant at offset 0."""
    t = pos.interview_types
    if t == "technical":
        if not body.technical_at:
            raise EngineError(422, "Choose the technical interview time.")
        return [("technical", body.technical_at, pos.technical_duration_min)]
    if t == "hr":
        if not (body.hr_at or body.technical_at):
            raise EngineError(422, "Choose the HR interview time.")
        return [("hr", body.hr_at or body.technical_at, pos.hr_duration_min)]
    if pos.schedule_mode == "back_to_back":
        if not body.technical_at:
            raise EngineError(422, "Choose the start time; the HR interview starts right after the technical one.")
        return [("both", body.technical_at, pos.technical_duration_min + pos.hr_duration_min)]
    if not (body.technical_at and body.hr_at):
        raise EngineError(422, "Choose a time for each interview.")
    return [("technical", body.technical_at, pos.technical_duration_min), ("hr", body.hr_at, pos.hr_duration_min)]


def schedule(db: Session, user_id: str, position_id: str, body: ScheduleIn) -> dict:
    org, _ = require_member(db, user_id, "recruiter")
    pos = get_position(db, org, position_id)
    if pos.status == "closed":
        raise EngineError(409, "This position is closed.")
    plan = _plan(pos, body)
    if any(aware(start) < now() - timedelta(minutes=5) for _, start, _ in plan):
        raise EngineError(422, "Interview times must be in the future.")
    apps = db.query(Applicant).filter(Applicant.position_id == pos.id, Applicant.id.in_(body.applicant_ids)).all()
    if len(apps) != len(set(body.applicant_ids)):
        raise EngineError(404, "Some applicants were not found in this position.")
    created = updated = locked = 0
    for idx, a in enumerate(sorted(apps, key=lambda x: x.created_at)):
        offset = timedelta(minutes=body.stagger_min * idx)
        for kinds, start, dur in plan:
            inv = db.query(Invitation).filter_by(applicant_id=a.id, kinds=kinds).one_or_none()
            if inv is not None and inv.status in ("verified", "in_progress", "completed", "terminated"):
                locked += 1  # an interview that started can't be moved
                continue
            if inv is None:
                inv = Invitation(position_id=pos.id, applicant_id=a.id, kinds=kinds, status="scheduled",
                                 email_status="none", otp_attempts=0, otp_sends=0)
                db.add(inv)
                created += 1
            else:
                updated += 1
                if inv.email_status in ("sent", "queued", "manual"):
                    inv.email_status = "none"  # the new time must be sent again
                inv.status = "scheduled"
            inv.starts_at, inv.duration_min = start + offset, dur
            inv.join_early_min, inv.late_grace_min = body.join_early_min, body.late_grace_min
            inv.group_label = body.group_label
        if a.status == "imported":
            a.status = "invited"
    if pos.status == "draft":
        pos.status = "open"
    audit(db, user_id, "schedule", pos.id, {"created": created, "updated": updated, "locked": locked})
    db.commit()
    return {"created": created, "updated": updated, "locked": locked}


def _when_text(inv: Invitation, tz_name: str) -> str:
    start = aware(inv.starts_at)
    try:
        from zoneinfo import ZoneInfo
        local = start.astimezone(ZoneInfo(tz_name))
        return local.strftime("%A %d %B %Y, %H:%M ") + tz_name
    except Exception:  # unknown zone name: fall back to UTC
        return start.strftime("%A %d %B %Y, %H:%M UTC")


KIND_TEXT = {"technical": "Technical interview", "hr": "HR interview",
             "both": "Technical interview, then the HR interview right after"}


def send(db: Session, user_id: str, position_id: str, body: SendIn) -> dict:
    """Issue fresh codes and queue the e-mails. Without SMTP the codes are returned once, for manual delivery."""
    org, _ = require_member(db, user_id, "recruiter")
    pos = get_position(db, org, position_id)
    q = db.query(Invitation).filter(Invitation.position_id == pos.id,
                                    Invitation.status.in_(("scheduled", "sent")))
    if body.invitation_ids:
        q = q.filter(Invitation.id.in_(body.invitation_ids))
    elif not body.resend:
        q = q.filter(Invitation.email_status.in_(("none", "failed")))
    invs = q.all()
    smtp = emails.smtp_configured()
    manual = []
    import os
    base_url = os.getenv("PUBLIC_APP_URL", "").rstrip("/")
    for inv in invs:
        a = db.get(Applicant, inv.applicant_id)
        code = new_code()
        inv.token_hash, inv.code_hint = hash_code(code), code[-4:]
        inv.status = "sent"
        join_url = f"{base_url}/join?code={code}" if base_url else None
        subject, text, html = emails.invitation_email(
            name=a.full_name, company=org.name, title=pos.title, when_text=_when_text(inv, org.timezone),
            kinds_text=KIND_TEXT[inv.kinds], duration_min=inv.duration_min, code=code, join_url=join_url)
        if smtp:
            emails.enqueue(db, a.email, subject, text, html, "invitation", inv.id)
            inv.email_status = "queued"
        else:
            inv.email_status = "manual"
            manual.append({"invitation_id": inv.id, "applicant": a.full_name, "email": a.email, "code": code,
                           "starts_at": inv.starts_at, "message": text})
    audit(db, user_id, "invitations.send", pos.id, {"count": len(invs), "smtp": smtp})
    db.commit()
    result = {"queued": len(invs) if smtp else 0, "smtp_configured": smtp, "manual": manual}
    if smtp:
        result["delivery"] = emails.flush(db)
    return result


def revoke(db: Session, user_id: str, invitation_id: str) -> dict:
    org, _ = require_member(db, user_id, "recruiter")
    inv = db.get(Invitation, invitation_id)
    if inv is None or db.get(JobPosition, inv.position_id).org_id != org.id:
        raise EngineError(404, "Invitation not found")
    inv.status, inv.token_hash = "revoked", None
    audit(db, user_id, "invitation.revoke", inv.id)
    db.commit()
    return {"id": inv.id, "status": inv.status}


def reset_device(db: Session, user_id: str, invitation_id: str) -> dict:
    """Let the applicant continue on another computer (e.g. theirs broke). Recorded in the audit log."""
    org, _ = require_member(db, user_id, "admin")
    inv = db.get(Invitation, invitation_id)
    if inv is None or db.get(JobPosition, inv.position_id).org_id != org.id:
        raise EngineError(404, "Invitation not found")
    inv.device_hash = None
    audit(db, user_id, "invitation.reset_device", inv.id)
    db.commit()
    return {"id": inv.id}


# ------------------------------------------------------------------ applicant side
def window(inv: Invitation) -> tuple[datetime, datetime]:
    start = aware(inv.starts_at)
    return start - timedelta(minutes=inv.join_early_min), start + timedelta(minutes=inv.late_grace_min)


def _find(db: Session, code: str) -> Invitation:
    inv = db.query(Invitation).filter_by(token_hash=hash_code(code)).one_or_none()
    if inv is None or inv.status == "revoked":
        raise EngineError(404, "That invitation code isn't valid. Check the e-mail you received.")
    return inv


def _context(db: Session, inv: Invitation) -> tuple[Applicant, JobPosition, Organization]:
    a = db.get(Applicant, inv.applicant_id)
    pos = db.get(JobPosition, inv.position_id)
    return a, pos, db.get(Organization, pos.org_id)


def lookup(db: Session, code: str) -> dict:
    return describe(db, _find(db, code))


def describe(db: Session, inv: Invitation) -> dict:
    """What the applicant may know about their invitation, always read fresh (the company can change settings)."""
    a, pos, org = _context(db, inv)
    opens, closes = window(inv)
    t = now()
    done = {k for (k,) in db.query(InterviewSession.interview_kind).filter_by(invitation_id=inv.id)
            .filter(InterviewSession.status != "in_progress")}
    return {"company": org.name, "position": pos.title, "kinds": inv.kinds, "starts_at": aware(inv.starts_at),
            "duration_min": inv.duration_min, "opens_at": opens, "closes_at": closes,
            "can_start_now": opens <= t <= closes and inv.status not in ("completed", "terminated", "expired"),
            "status": inv.status, "email_hint": mask_email(a.email), "language": pos.language,
            "require_camera": pos.require_camera, "record_video": pos.record_video, "completed_kinds": sorted(done)}


def start_verification(db: Session, code: str) -> dict:
    inv = _find(db, code)
    a, pos, org = _context(db, inv)
    opens, closes = window(inv)
    t = now()
    if inv.status in ("completed", "terminated", "expired"):
        raise EngineError(409, "This interview has already taken place.")
    if t < opens:
        raise EngineError(409, f"Your interview opens at {opens.strftime('%H:%M UTC on %d %B')}. Come back then.")
    if t > closes:
        inv.status = "expired"
        db.commit()
        raise EngineError(409, "The time to join this interview has passed. Contact the company to reschedule.")
    if inv.otp_sends >= MAX_OTP_SENDS:
        raise EngineError(429, "Too many codes were requested. Contact the company that invited you.")
    otp = new_otp()
    inv.otp_hash, inv.otp_expires_at, inv.otp_attempts = hash_otp(inv.id, otp), t + OTP_TTL, 0
    inv.otp_sends += 1
    subject, text, html = emails.otp_email(name=a.full_name, company=org.name, otp=otp)
    emails.enqueue(db, a.email, subject, text, html, "otp", inv.id)
    db.commit()
    delivery = emails.flush(db)
    out = {"sent": True, "email_hint": mask_email(a.email)}
    import os
    if not delivery.get("configured") and os.getenv("HIRING_DEV_SHOW_OTP") == "1":
        out["dev_otp"] = otp  # development only: no SMTP server, show the code on screen
    elif not delivery.get("configured"):
        raise EngineError(503, "This server can't send e-mail yet, so your identity can't be confirmed. "
                               "Contact the company that invited you.")
    return out


def complete_verification(db: Session, body: VerifyIn) -> dict:
    if not body.consent:
        raise EngineError(422, "Please agree to the camera recording and monitoring to continue.")
    inv = _find(db, body.code)
    a, pos, org = _context(db, inv)
    t = now()
    opens, closes = window(inv)
    if not (opens <= t <= closes) or inv.status in ("completed", "terminated", "expired"):
        raise EngineError(409, "This interview isn't open right now.")
    if not inv.otp_hash or aware(inv.otp_expires_at) < t:
        raise EngineError(409, "Your one-time code expired. Request a new one.")
    if inv.otp_attempts >= MAX_OTP_ATTEMPTS:
        raise EngineError(429, "Too many wrong codes. Request a new one.")
    if hash_otp(inv.id, body.otp) != inv.otp_hash:
        inv.otp_attempts += 1
        db.commit()
        raise EngineError(401, f"That code isn't right. {MAX_OTP_ATTEMPTS - inv.otp_attempts} tries left.")
    dev = device_hash(body.device_id)
    if dev is None:
        raise EngineError(422, "Open the interview from the MockView desktop app.")
    if inv.device_hash and inv.device_hash != dev:
        raise EngineError(403, "This interview was already opened on another computer. Use that computer, or ask "
                               "the company to reset it.")
    clash = (db.query(Invitation.id).join(Applicant, Applicant.id == Invitation.applicant_id)
             .filter(Invitation.position_id == pos.id, Invitation.device_hash == dev,
                     Invitation.applicant_id != a.id).first())
    if clash:
        flag = "the same computer was used by another applicant"
        if flag not in (a.flags or []):
            a.flags = [*(a.flags or []), flag]
        a.review_required = True
        audit(db, a.id, "verify.device_clash", inv.id)
        db.commit()
        raise EngineError(403, "This computer was already used for another applicant's interview. Each applicant "
                               "must use their own computer.")
    inv.otp_hash, inv.otp_expires_at = None, None  # one-time
    inv.device_hash, inv.verified_at, inv.verified_name = dev, inv.verified_at or t, body.full_name.strip()[:160]
    inv.consent_at = inv.consent_at or t
    if inv.status in ("scheduled", "sent"):
        inv.status = "verified"
    if a.status in ("imported", "invited"):
        a.status = "verified"
    if body.full_name.strip().lower() != a.full_name.strip().lower():
        note = f"entered the name \"{body.full_name.strip()[:80]}\" (applied as \"{a.full_name}\")"
        if note not in (a.flags or []):
            a.flags = [*(a.flags or []), note]
    from app.services.seed import ensure_profile
    ensure_profile(db, a.id)
    from app.db.models import UserProfile
    db.get(UserProfile, a.id).account_type = "applicant"
    db.commit()
    ttl = int((closes - t).total_seconds()) + inv.duration_min * 60 + 1800
    return {"token": issue_applicant_token(a.id, inv.id, dev, ttl), "invitation": lookup(db, body.code),
            "applicant_name": a.full_name}
