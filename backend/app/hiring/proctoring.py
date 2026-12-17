"""Proctoring during hiring interviews: warnings, termination, camera recordings and the integrity score.

The desktop app watches the camera (no face, several faces, looking away, camera covered) and the window (focus
lost, another window or tab opened, full screen left, pasting, developer tools, extra screens, virtual cameras) and
reports events here. The server decides what counts: a warning-level event counts at most once per DEBOUNCE_S per
kind, so one long glance away is one warning, not twenty. Leaving the interview is one incident however it is
detected (focus lost, page hidden, a new window or tab), so those kinds share one debounce: switching to a browser
and opening a new window there is one warning, with both events kept for the report. When the count reaches the
position's limit (5 by default) the interview ends at once and is scored with the unanswered questions as skipped.
"""
from __future__ import annotations

import logging
import os
import re
import shutil
from datetime import timedelta
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai.provider import LLMProvider
from app.core.security import CurrentUser
from app.db.models import (
    Applicant, InterviewRecording, InterviewReport, InterviewSession, Invitation, JobPosition, ProctoringEvent,
)
from app.hiring.common import aware, now, storage_dir
from app.scoring.integrity import manipulation_risk, answer_text_risk, camera_risk, combine, text_risk
from app.services.interview_engine import EngineError

log = logging.getLogger("mockview.hiring.proctoring")
DEBOUNCE_S = 20
MAX_CHUNK = 8 * 1024 * 1024
MAX_RECORDING = 800 * 1024 * 1024

# kind -> (severity, counts as a warning, message shown to the applicant)
POLICY: dict[str, tuple[str, bool, str]] = {
    "no_face": ("warning", True, "We can't see your face. Stay in front of the camera."),
    "multiple_faces": ("critical", True, "Someone else appears to be in view. Only you may be present."),
    "looking_away": ("warning", True, "You've been looking away from the screen for a while. Keep your eyes on the interview."),
    "camera_blocked": ("critical", True, "Your camera looks covered or too dark. Keep it uncovered and well lit."),
    "camera_stopped": ("critical", True, "Your camera stopped. Turn it back on to continue."),
    "window_blur": ("warning", True, "You left the interview window. Stay in MockView until the interview ends."),
    "tab_hidden": ("warning", True, "You switched to another tab or window. Stay in the interview until it ends."),
    "window_opened": ("warning", True, "Another window opened on your screen. Close it and stay in the interview."),
    "new_tab": ("warning", True, "Opening another tab or window isn't allowed during the interview."),
    "fullscreen_exit": ("warning", True, "Please stay in full screen during the interview."),
    "paste": ("warning", True, "Pasting text into your answers isn't allowed. Type or speak your answer."),
    "devtools": ("critical", True, "Developer tools were opened. Close them to continue."),
    "virtual_camera": ("critical", True, "A virtual camera was detected. Use your computer's real camera."),
    "screen_share": ("critical", True, "Screen sharing or recording software was detected. Close it to continue."),
    "multiple_displays": ("info", False, "A second screen is connected. Please use one screen only."),
    "copy": ("info", False, ""),
    "shortcut": ("info", False, ""),
    "face_ok": ("info", False, ""),
    "camera_started": ("info", False, ""),
    "other": ("info", False, ""),
}
# Kinds that describe the same incident (leaving the interview) share one debounce.
GROUPS: dict[str, tuple[str, ...]] = {k: ("window_blur", "tab_hidden", "window_opened", "new_tab")
                                      for k in ("window_blur", "tab_hidden", "window_opened", "new_tab")}
WINDOW_KINDS = GROUPS["window_blur"]


def _message(kind: str, detail: dict) -> str:
    msg = POLICY[kind][2]
    title = detail.get("title")
    if kind == "window_opened" and isinstance(title, str) and title.strip():
        return f"Another window opened on your screen (\u201c{title.strip()[:60]}\u201d). Close it and stay in the interview."
    return msg


class EventIn(BaseModel):
    kind: str = Field(max_length=30)
    detail: dict | None = None
    ts: float | None = None


class EventsIn(BaseModel):
    events: list[EventIn] = Field(min_length=1, max_length=20)


def _session(db: Session, user: CurrentUser, session_id: str) -> tuple[InterviewSession, JobPosition]:
    from app.hiring.sessions import _owned_hiring
    s = _owned_hiring(db, user, session_id)
    return s, db.get(JobPosition, s.position_id)


def _state(s: InterviewSession, pos: JobPosition, messages: list[dict]) -> dict:
    return {"warning_count": s.warning_count, "max_warnings": pos.max_warnings,
            "remaining": max(0, pos.max_warnings - s.warning_count), "terminated": bool(s.terminated_reason),
            "reason": s.terminated_reason, "status": s.status, "messages": messages}


def record_events(db: Session, user: CurrentUser, session_id: str, body: EventsIn, provider: LLMProvider) -> dict:
    s, pos = _session(db, user, session_id)
    if s.status != "in_progress":
        return _state(s, pos, [])
    t = now()
    messages: list[dict] = []
    counted_now: set[str] = set()  # kinds already counted in this batch (pending rows aren't visible to queries)
    for ev in body.events:
        kind = ev.kind if ev.kind in POLICY else "other"
        severity, warns, _ = POLICY[kind]
        detail = {k: v for k, v in (ev.detail or {}).items() if isinstance(v, (int, float, str, bool))}
        detail = {k: (v[:200] if isinstance(v, str) else v) for k, v in list(detail.items())[:10]}
        group = GROUPS.get(kind, (kind,))
        counted = False
        if warns and not counted_now.intersection(group):
            last = (db.query(ProctoringEvent.created_at)
                    .filter(ProctoringEvent.session_id == s.id, ProctoringEvent.kind.in_(group),
                            ProctoringEvent.counted.is_(True))
                    .order_by(ProctoringEvent.created_at.desc()).first())
            if last is None or (t - aware(last[0])).total_seconds() >= DEBOUNCE_S:
                counted = True
                counted_now.add(kind)
                s.warning_count += 1
                messages.append({"kind": kind, "message": _message(kind, detail), "number": s.warning_count,
                                 "of": pos.max_warnings})
        db.add(ProctoringEvent(session_id=s.id, kind=kind, severity=severity, counted=counted, detail=detail,
                               client_ts=ev.ts))
        if s.warning_count >= pos.max_warnings:
            break
    db.commit()
    if s.warning_count >= pos.max_warnings and s.status == "in_progress":
        from app.hiring.sessions import _after_session, finalize
        finalize(db, s, provider, f"Ended automatically after {s.warning_count} proctoring warnings")
        _after_session(db, s)
        log.info("session %s terminated after %d warnings", s.id, s.warning_count)
    return _state(s, pos, messages)


def state(db: Session, user: CurrentUser, session_id: str) -> dict:
    s, pos = _session(db, user, session_id)
    return _state(s, pos, [])


# ------------------------------------------------------------------ identity snapshot
def save_snapshot(db: Session, user: CurrentUser, session_id: str, data: bytes) -> dict:
    s, _ = _session(db, user, session_id)
    if len(data) > 2 * 1024 * 1024:
        raise EngineError(413, "The photo is too large.")
    if not (data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n"):
        raise EngineError(422, "The photo must be a JPEG or PNG image.")
    inv = db.get(Invitation, s.invitation_id)
    ext = "jpg" if data[:3] == b"\xff\xd8\xff" else "png"
    path = storage_dir("identity") / f"{inv.id}-{s.interview_kind}.{ext}"
    path.write_bytes(data)
    if not inv.identity_snapshot_path:
        inv.identity_snapshot_path = str(path)
    db.commit()
    return {"stored": True}


# ------------------------------------------------------------------ recordings
def add_chunk(db: Session, user: CurrentUser, session_id: str, seq: int, data: bytes, mime: str | None) -> dict:
    s, pos = _session(db, user, session_id)
    rec = db.query(InterviewRecording).filter_by(session_id=s.id).one_or_none()
    if rec is None or not pos.record_video:
        raise EngineError(409, "This interview isn't recorded.")
    late_ok = rec.status == "retained" and s.completed_at and (now() - aware(s.completed_at)) < timedelta(minutes=10)
    if rec.status != "recording" and not late_ok:
        return {"accepted": False, "chunks": rec.chunks}  # recording already closed (e.g. deleted after scoring)
    if seq < rec.chunks:
        return {"accepted": True, "chunks": rec.chunks}  # a retry of a chunk we already have
    if seq > rec.chunks:
        raise EngineError(409, f"Missing part {rec.chunks} of the recording; send it first.")
    if not data or len(data) > MAX_CHUNK:
        raise EngineError(413, "Recording part too large.")
    if rec.bytes + len(data) > MAX_RECORDING:
        raise EngineError(413, "The recording reached its size limit.")
    d = Path(rec.storage_dir)
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{seq:06d}.part").write_bytes(data)
    rec.chunks, rec.bytes = rec.chunks + 1, rec.bytes + len(data)
    if mime and mime.startswith("video/") and len(mime) <= 60:
        rec.mime = mime.split(";")[0]
    db.commit()
    return {"accepted": True, "chunks": rec.chunks}


def iter_recording(rec: InterviewRecording):
    d = Path(rec.storage_dir)
    for i in range(rec.chunks):
        p = d / f"{i:06d}.part"
        if p.exists():
            with p.open("rb") as f:
                while chunk := f.read(1024 * 256):
                    yield chunk


def _delete_files(rec: InterviewRecording) -> None:
    shutil.rmtree(rec.storage_dir, ignore_errors=True)
    rec.status, rec.bytes = "deleted", 0


def delete_session_files(db: Session, session_id: str) -> None:
    rec = db.query(InterviewRecording).filter_by(session_id=session_id).one_or_none()
    if rec is not None:
        _delete_files(rec)
        db.flush()


def purge_expired(db: Session) -> int:
    """Delete retained recordings whose review period ended. Called whenever the company dashboard loads."""
    n = 0
    for rec in db.query(InterviewRecording).filter(InterviewRecording.status == "retained",
                                                   InterviewRecording.expires_at.isnot(None)).all():
        if aware(rec.expires_at) < now():
            _delete_files(rec)
            n += 1
    if n:
        db.commit()
    return n


# ------------------------------------------------------------------ scoring hooks (called by report_service)
def _manipulation_attempts(s: InterviewSession, qs, answers, evals=None) -> list[dict]:
    """Answers (and the introduction) that tried to instruct the AI grader, with short quotes for the reviewer.

    Found by the deterministic scanner (known wordings) or reported by the grader itself (new wordings)."""
    from app.ai.guard import scan
    out = []
    intro = scan(s.candidate_intro)
    if intro:
        out.append({"where": "Introduction", "signals": intro.signals, "excerpts": intro.excerpts[:2]})
    for q in qs:
        a = answers.get(q.id)
        if a is None or a.skipped:
            continue
        found = scan(a.text, a.code)
        ev = (evals or {}).get(q.id)
        by_model = bool(ev is not None and (getattr(ev, "flags", None) or {}).get("model"))
        if found or by_model:
            where = f"Question {q.position}" + (" (follow-up)" if q.is_followup else "")
            out.append({"where": where, "signals": found.signals + (["flagged_by_ai_grader"] if by_model else []),
                        "excerpts": found.excerpts[:2] or [re.sub(r"\s+", " ", (a.text or "") + " " + (a.code or "")).strip()[:160]]})
    return out


def integrity_for(db: Session, s: InterviewSession, qs, answers, evals) -> dict:
    pos = db.get(JobPosition, s.position_id)
    events = db.query(ProctoringEvent).filter_by(session_id=s.id).all()
    by_kind: dict[str, int] = {}
    for e in events:
        if e.kind not in ("face_ok", "camera_started", "other"):
            by_kind[e.kind] = by_kind.get(e.kind, 0) + 1
    counted = sum(1 for e in events if e.counted)
    critical = sum(1 for e in events if e.severity == "critical")
    minor = sum(1 for e in events if e.severity == "info" and e.kind not in ("face_ok", "camera_started", "other"))
    terminated = bool(s.terminated_reason) and counted >= (pos.max_warnings if pos else 5)
    cam = camera_risk(counted, pos.max_warnings if pos else 5, critical, minor, terminated)
    items = []
    for q in qs:
        a, ev = answers.get(q.id), evals.get(q.id)
        if a is None or ev is None or a.skipped or q.qtype == "coding":
            continue
        items.append((answer_text_risk(a.text, a.transcript_source, ev.ai_text_likelihood, a.metrics), len(a.text)))
    txt = text_risk(items)
    manipulation = _manipulation_attempts(s, qs, answers, evals)
    combined = combine(cam, txt, manipulation_risk(len(manipulation)))
    windows = [{"kind": e.kind, "at": e.created_at.isoformat() if e.created_at else None,
                "title": (e.detail or {}).get("title") or (e.detail or {}).get("target")}
               for e in sorted(events, key=lambda e: e.created_at or now()) if e.kind in WINDOW_KINDS]
    return {"camera": combined.camera, "text": combined.text, "overall": combined.overall,
            "detail": {"warnings": counted, "max_warnings": pos.max_warnings if pos else 5, "critical_events": critical,
                       "events_by_kind": by_kind, "terminated": terminated,
                       "window_incidents": len(windows), "windows": windows[:30],
                       "manipulation_attempts": len(manipulation), "manipulation": manipulation[:12],
                       "manipulation_risk": manipulation_risk(len(manipulation)),
                       "note": "Signals for a human reviewer, not proof of cheating."}}


def after_report(db: Session, s: InterviewSession, report: InterviewReport) -> None:
    """Keep the camera recording only for applicants who scored well AND look suspicious; delete it otherwise."""
    pos = db.get(JobPosition, s.position_id)
    a = db.get(Applicant, s.applicant_id)
    acc, integ = report.accuracy_pct or 0.0, report.integrity_risk_pct or 0.0
    review = acc >= pos.review_accuracy_threshold and integ >= pos.review_integrity_threshold
    rec = db.query(InterviewRecording).filter_by(session_id=s.id).one_or_none()
    if rec is not None:
        if review and rec.chunks:
            days = int(os.getenv("RECORDING_RETENTION_DAYS", "30"))
            rec.status, rec.expires_at = "retained", now() + timedelta(days=days)
            rec.retained_reason = (f"Accuracy {acc:.0f}% (threshold {pos.review_accuracy_threshold:.0f}%) and "
                                   f"cheating suspicion {integ:.0f}% (threshold {pos.review_integrity_threshold:.0f}%)")
        else:
            _delete_files(rec)
        rec.finalized_at = now()
    if review:
        a.review_required = True
        a.status = "needs_review"
    elif a.status not in ("needs_review",):
        a.status = "completed" if _sitting_over(db, s, pos) else "in_progress"


def _sitting_over(db: Session, s: InterviewSession, pos: JobPosition) -> bool:
    """True once every interview of the invitation has a report, or warnings ended the whole sitting."""
    if s.terminated_reason and s.warning_count >= (pos.max_warnings or 5):
        return True
    inv = db.get(Invitation, s.invitation_id)
    if inv is None:
        return True
    kinds = {"technical", "hr"} if inv.kinds == "both" else {inv.kinds}
    done = {k for (k,) in db.query(InterviewSession.interview_kind).join(
        InterviewReport, InterviewReport.session_id == InterviewSession.id).filter(InterviewSession.invitation_id == inv.id)}
    return kinds <= done | {s.interview_kind}
