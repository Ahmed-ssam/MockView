"""The company dashboard: every applicant's results for a position, ranked, with the best highlighted.

Per applicant the three headline percentages are combined across their interviews:
  accuracy   technical 60% + HR 40% when both were taken, otherwise the one that was
  style      mean of the interviews' response-style scores
  suspicion  the HIGHER of the interviews' cheating-suspicion scores (one bad sitting is enough to look at)
Ranking uses fit = 75% accuracy + 25% style. Applicants at or above the position's suspicion threshold are never
auto-highlighted as "best"; they go to the human-review queue instead.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.db.models import (
    Applicant, InterviewRecording, InterviewReport, InterviewSession, Invitation, ProctoringEvent,
)
from app.hiring.applicants import applicant_out, get_applicant
from app.hiring.orgs import get_position, require_member
from app.hiring.proctoring import purge_expired
from app.services.interview_engine import EngineError
from app.services.report_service import build_report_view

KIND_WEIGHT = {"technical": 0.6, "hr": 0.4}


def _combine(reports: dict[str, InterviewReport]) -> dict:
    if not reports:
        return {"accuracy": None, "style": None, "suspicion": None, "fit": None}
    w = sum(KIND_WEIGHT.get(k, 0.5) for k in reports)
    acc = sum(KIND_WEIGHT.get(k, 0.5) * (r.accuracy_pct or r.overall_score) for k, r in reports.items()) / w
    styles = [r.style_pct for r in reports.values() if r.style_pct is not None]
    style = sum(styles) / len(styles) if styles else None
    sus = [r.integrity_risk_pct for r in reports.values() if r.integrity_risk_pct is not None]
    suspicion = max(sus) if sus else None
    fit = 0.75 * acc + 0.25 * (style if style is not None else acc)
    return {"accuracy": round(acc, 1), "style": round(style, 1) if style is not None else None,
            "suspicion": round(suspicion, 1) if suspicion is not None else None, "fit": round(fit, 1)}


def position_dashboard(db: Session, user_id: str, position_id: str) -> dict:
    org, _ = require_member(db, user_id)
    pos = get_position(db, org, position_id)
    purge_expired(db)
    required = ["technical", "hr"] if pos.interview_types == "both" else [pos.interview_types]
    apps = db.query(Applicant).filter_by(position_id=pos.id).all()
    rows = (db.query(InterviewSession, InterviewReport)
            .outerjoin(InterviewReport, InterviewReport.session_id == InterviewSession.id)
            .filter(InterviewSession.position_id == pos.id).all())
    recs = {r.session_id: r for r in db.query(InterviewRecording).join(
        InterviewSession, InterviewSession.id == InterviewRecording.session_id).filter(InterviewSession.position_id == pos.id)}
    by_app: dict[str, dict] = {}
    for s, r in rows:
        d = by_app.setdefault(s.applicant_id, {"reports": {}, "sessions": {}, "retained": False})
        d["sessions"][s.interview_kind] = s
        if r is not None:
            d["reports"][s.interview_kind] = r
        rec = recs.get(s.id)
        if rec is not None and rec.status == "retained":
            d["retained"] = True

    table = []
    for a in apps:
        d = by_app.get(a.id, {"reports": {}, "sessions": {}, "retained": False})
        comb = _combine(d["reports"])
        table.append({
            "id": a.id, "full_name": a.full_name, "email": a.email, "status": a.status, "decision": a.decision,
            "flags": a.flags, "review_required": a.review_required, "recording_retained": d["retained"],
            "complete": all(k in d["reports"] for k in required), **comb,
            "interviews": {k: {"session_id": s.id, "status": s.status, "warnings": s.warning_count,
                               "terminated": bool(s.terminated_reason),
                               "accuracy": (d["reports"][k].accuracy_pct if k in d["reports"] else None),
                               "style": (d["reports"][k].style_pct if k in d["reports"] else None),
                               "suspicion": (d["reports"][k].integrity_risk_pct if k in d["reports"] else None)}
                           for k, s in d["sessions"].items()},
        })

    threshold = pos.review_integrity_threshold
    scored = sorted((t for t in table if t["fit"] is not None), key=lambda t: (-t["fit"], t["full_name"].lower()))
    for i, t in enumerate(scored, start=1):
        t["rank"] = i
    eligible = [t for t in scored if t["complete"] and (t["suspicion"] or 0) < threshold and t["decision"] != "rejected"]
    n_best = pos.accept_count or min(3, len(eligible))
    best_ids = {t["id"] for t in eligible[:n_best]}
    for t in table:
        t["highlight"] = t["id"] in best_ids
    accs = [t["accuracy"] for t in scored]
    styles = [t["style"] for t in scored if t["style"] is not None]
    sus = [t["suspicion"] for t in scored if t["suspicion"] is not None]
    buckets = [0] * 10
    for t in scored:
        buckets[min(9, int(t["fit"] // 10))] += 1
    statuses: dict[str, int] = {}
    for a in apps:
        statuses[a.status] = statuses.get(a.status, 0) + 1
    avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None  # noqa: E731
    return {
        "position": {"id": pos.id, "title": pos.title, "status": pos.status, "interview_types": pos.interview_types,
                     "expected_applicants": pos.expected_applicants, "accept_count": pos.accept_count,
                     "review_accuracy_threshold": pos.review_accuracy_threshold,
                     "review_integrity_threshold": threshold},
        "stats": {"applicants": len(apps), "statuses": statuses, "scored": len(scored),
                  "invited": db.query(Invitation).filter_by(position_id=pos.id).count(),
                  "avg_accuracy": avg(accs), "avg_style": avg(styles), "avg_suspicion": avg(sus),
                  "needs_review": sum(1 for t in table if t["review_required"]),
                  "flagged": sum(1 for t in scored if (t["suspicion"] or 0) >= threshold),
                  "fit_distribution": [{"range": f"{i * 10}-{i * 10 + 9 if i < 9 else 100}", "count": c}
                                       for i, c in enumerate(buckets)]},
        "best": [t for t in scored if t["highlight"]],
        "review_queue": [t for t in table if t["review_required"]],
        "applicants": sorted(table, key=lambda t: (t["fit"] is None, -(t["fit"] or 0), t["full_name"].lower())),
    }


def applicant_detail(db: Session, user_id: str, applicant_id: str) -> dict:
    a = get_applicant(db, user_id, applicant_id)
    invs = db.query(Invitation).filter_by(applicant_id=a.id).all()
    interviews = []
    for s in db.query(InterviewSession).filter_by(applicant_id=a.id).order_by(InterviewSession.started_at).all():
        rep = db.query(InterviewReport).filter_by(session_id=s.id).one_or_none()
        rec = db.query(InterviewRecording).filter_by(session_id=s.id).one_or_none()
        events = (db.query(ProctoringEvent).filter_by(session_id=s.id).order_by(ProctoringEvent.created_at).all())
        interviews.append({
            "session_id": s.id, "kind": s.interview_kind, "status": s.status, "started_at": s.started_at,
            "completed_at": s.completed_at, "warnings": s.warning_count, "terminated_reason": s.terminated_reason,
            "report": build_report_view(db, s, audience="company") if rep else None,
            "recording": ({"status": rec.status, "bytes": rec.bytes, "mime": rec.mime, "reason": rec.retained_reason,
                           "expires_at": rec.expires_at, "available": rec.status == "retained" and rec.chunks > 0}
                          if rec else None),
            "events": [{"kind": e.kind, "severity": e.severity, "counted": e.counted, "at": e.created_at,
                        "detail": e.detail} for e in events if e.kind not in ("face_ok",)],
        })
    reports = {i["kind"]: db.query(InterviewReport).filter_by(session_id=i["session_id"]).one_or_none()
               for i in interviews}
    return {"applicant": applicant_out(a, invs), "combined": _combine({k: r for k, r in reports.items() if r}),
            "identity": [{"invitation_id": i.id, "verified_at": i.verified_at, "verified_name": i.verified_name,
                          "has_snapshot": bool(i.identity_snapshot_path)} for i in invs],
            "interviews": interviews}


def recording_for(db: Session, user_id: str, session_id: str) -> InterviewRecording:
    org, _ = require_member(db, user_id, "recruiter")
    s = db.get(InterviewSession, session_id)
    if s is None or s.org_id != org.id:
        raise EngineError(404, "Recording not found")
    rec = db.query(InterviewRecording).filter_by(session_id=s.id).one_or_none()
    if rec is None or rec.status != "retained" or not rec.chunks:
        raise EngineError(404, "This recording isn't kept. Only recordings flagged for human review are retained.")
    from app.hiring.orgs import audit
    audit(db, user_id, "recording.view", s.id)
    db.commit()
    return rec


def snapshot_for(db: Session, user_id: str, invitation_id: str) -> str:
    org, _ = require_member(db, user_id, "recruiter")
    inv = db.get(Invitation, invitation_id)
    if inv is None or not inv.identity_snapshot_path:
        raise EngineError(404, "No photo")
    a = db.get(Applicant, inv.applicant_id)
    if a.org_id != org.id:
        raise EngineError(404, "No photo")
    return inv.identity_snapshot_path
