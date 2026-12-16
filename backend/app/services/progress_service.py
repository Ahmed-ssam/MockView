"""Progress tracking for practice: streaks, weekly goals, activity, skill trends, per-field stats and milestones.

Only real (non-demo) reports count toward scores, as in the history page. Activity (streaks, the heatmap, weekly
goals) counts every finished practice interview and every daily challenge, demo or not, because practising is
practising.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db.models import (
    ChallengeAttempt, InterviewReport, InterviewSession, PracticeGoal, SkillEvaluation, Specialization,
)
from app.services.seed import ensure_profile


class GoalIn(BaseModel):
    weekly_interviews: int = Field(2, ge=0, le=21)
    weekly_challenges: int = Field(5, ge=0, le=7)
    target_score: int = Field(75, ge=40, le=100)
    focus_slug: str | None = Field(None, max_length=100)


def _day(dt: datetime | str) -> date:
    if isinstance(dt, str):
        return date.fromisoformat(dt[:10])
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).date()


def streaks(days: set[date], today: date) -> dict:
    """Current streak counts back from today (or yesterday, so it isn't lost before you practise today)."""
    current = 0
    d = today if today in days else today - timedelta(days=1)
    while d in days:
        current += 1
        d -= timedelta(days=1)
    best = run = 0
    prev = None
    for x in sorted(days):
        run = run + 1 if prev is not None and x - prev == timedelta(days=1) else 1
        best, prev = max(best, run), x
    return {"current": current, "best": best, "active_today": today in days}


def get_goal(db: Session, user_id: str) -> PracticeGoal:
    g = db.get(PracticeGoal, user_id)
    if g is None:
        ensure_profile(db, user_id)
        g = PracticeGoal(user_id=user_id, weekly_interviews=2, weekly_challenges=5, target_score=75)
        db.add(g)
        db.commit()
    return g


def set_goal(db: Session, user_id: str, body: GoalIn) -> dict:
    g = get_goal(db, user_id)
    g.weekly_interviews, g.weekly_challenges = body.weekly_interviews, body.weekly_challenges
    g.target_score, g.focus_slug = body.target_score, body.focus_slug
    db.commit()
    return _goal_out(g)


def _goal_out(g: PracticeGoal) -> dict:
    return {"weekly_interviews": g.weekly_interviews, "weekly_challenges": g.weekly_challenges,
            "target_score": g.target_score, "focus_slug": g.focus_slug}


def progress(db: Session, user_id: str, today: date | None = None) -> dict:
    today = today or datetime.now(timezone.utc).date()
    rows = (db.query(InterviewSession, InterviewReport, Specialization.name)
            .join(Specialization, Specialization.id == InterviewSession.specialization_id)
            .outerjoin(InterviewReport, InterviewReport.session_id == InterviewSession.id)
            .filter(InterviewSession.user_id == user_id, InterviewSession.context == "practice")
            .order_by(InterviewSession.started_at).all())
    attempts = (db.query(ChallengeAttempt).filter_by(user_id=user_id).order_by(ChallengeAttempt.created_at).all())
    done = [(s, r, n) for s, r, n in rows if r is not None]
    real = [(s, r, n) for s, r, n in done if not r.demo_mode]

    # activity per day
    per_day: dict[date, dict] = {}
    for s, r, _ in done:
        per_day.setdefault(_day(r.created_at or s.started_at), {"interviews": 0, "challenges": 0})["interviews"] += 1
    for a in attempts:
        per_day.setdefault(_day(a.day), {"interviews": 0, "challenges": 0})["challenges"] += 1
    start = today - timedelta(days=83)
    activity = [{"date": (start + timedelta(days=i)).isoformat(),
                 **per_day.get(start + timedelta(days=i), {"interviews": 0, "challenges": 0})} for i in range(84)]

    week_start = today - timedelta(days=today.weekday())  # Monday
    week = {"interviews": sum(v["interviews"] for d, v in per_day.items() if d >= week_start),
            "challenges": sum(v["challenges"] for d, v in per_day.items() if d >= week_start),
            "starts": week_start.isoformat()}

    # skills over time (by skill name, across fields that share it)
    skills: dict[str, list[dict]] = {}
    if real:
        ids = [s.id for s, _, _ in real]
        when = {s.id: r.created_at or s.started_at for s, r, _ in real}
        for k in db.query(SkillEvaluation).filter(SkillEvaluation.session_id.in_(ids)).all():
            if k.score is not None:
                skills.setdefault(k.skill, []).append({"date": when[k.session_id], "score": k.score})
    skill_out = []
    for name, pts in skills.items():
        pts.sort(key=lambda p: p["date"])
        skill_out.append({"skill": name, "first": pts[0]["score"], "latest": pts[-1]["score"],
                          "delta": round(pts[-1]["score"] - pts[0]["score"], 1) if len(pts) > 1 else None,
                          "assessments": len(pts), "points": pts[-12:]})
    skill_out.sort(key=lambda k: (k["latest"], k["skill"]))  # weakest first: what to practise next

    fields: dict[str, dict] = {}
    for s, r, n in real:
        f = fields.setdefault(n, {"specialization": n, "interviews": 0, "scores": [], "last": None})
        f["interviews"] += 1
        f["scores"].append(r.overall_score)
        f["last"] = r.created_at or s.started_at
    field_out = [{"specialization": f["specialization"], "interviews": f["interviews"],
                  "average": round(sum(f["scores"]) / len(f["scores"]), 1), "best": max(f["scores"]),
                  "latest": f["scores"][-1], "last": f["last"]} for f in fields.values()]
    field_out.sort(key=lambda f: -f["interviews"])

    goal = get_goal(db, user_id)
    scores = [r.overall_score for _, r, _ in real]
    st = streaks(set(per_day), today)
    ch_scores = [a.score for a in attempts if not a.demo_mode]
    milestones = [
        {"key": "first", "label": "Finish your first interview", "achieved": len(done) >= 1},
        {"key": "five", "label": "Finish 5 interviews", "achieved": len(done) >= 5},
        {"key": "target", "label": f"Reach your target score of {goal.target_score}",
         "achieved": any(x >= goal.target_score for x in scores)},
        {"key": "streak7", "label": "Practise 7 days in a row", "achieved": st["best"] >= 7},
        {"key": "challenges10", "label": "Complete 10 daily challenges", "achieved": len(attempts) >= 10},
        {"key": "improve", "label": "Improve a skill by 15 points", "achieved": any((k["delta"] or 0) >= 15 for k in skill_out)},
    ]
    return {
        "streak": st, "goal": _goal_out(goal), "week": week, "activity": activity,
        "totals": {"interviews": len(done), "real_interviews": len(real), "challenges": len(attempts),
                   "average": round(sum(scores) / len(scores), 1) if scores else None,
                   "best": max(scores) if scores else None,
                   "challenge_average": round(sum(ch_scores) / len(ch_scores), 1) if ch_scores else None},
        "score_trend": [{"id": s.id, "date": r.created_at or s.started_at, "score": r.overall_score,
                         "style": r.style_pct, "specialization": n} for s, r, n in real],
        "skills": skill_out, "fields": field_out, "milestones": milestones,
    }
