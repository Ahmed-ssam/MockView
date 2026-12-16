"""Progress tracking, daily challenges, response-style and integrity scoring."""
from datetime import date

from app.ai.provider import DemoProvider, get_provider
from app.api import practice as practice_api
from app.core.security import CurrentUser
from app.main import app
from app.scoring.integrity import answer_text_risk, camera_risk, combine, text_risk
from app.scoring.style import aggregate, measure, metric_scores, score_style
from app.services.progress_service import streaks
from tests.test_interview_engine import answer, env, make_turn, start  # noqa: F401


def _finish(env, score=80):
    iid = start(env)["id"]
    env.provider.turns = [make_turn(score=score) for _ in range(10)]
    for _ in range(10):
        assert answer(env, iid, metrics={"typed_chars": 40, "keystrokes": 45}).status_code == 200
    assert env.client.post(f"/api/v1/interviews/{iid}/finish").status_code == 200
    return iid


# ------------------------------------------------------------------ progress
def test_progress_is_empty_for_a_new_user(env):
    p = env.client.get("/api/v1/progress").json()
    assert p["totals"]["interviews"] == 0 and p["totals"]["average"] is None
    assert len(p["activity"]) == 84 and p["streak"] == {"current": 0, "best": 0, "active_today": False}
    assert p["goal"] == {"weekly_interviews": 2, "weekly_challenges": 5, "target_score": 75, "focus_slug": None}
    assert not any(m["achieved"] for m in p["milestones"])


def test_progress_after_an_interview(env):
    iid = _finish(env, score=85)
    p = env.client.get("/api/v1/progress").json()
    assert p["totals"]["interviews"] == 1 and p["week"]["interviews"] == 1
    assert p["streak"]["current"] == 1 and p["streak"]["active_today"]
    assert p["score_trend"][0]["id"] == iid and p["score_trend"][0]["style"] is not None
    assert p["fields"][0]["interviews"] == 1 and p["skills"]
    assert next(m for m in p["milestones"] if m["key"] == "first")["achieved"]
    assert next(m for m in p["milestones"] if m["key"] == "target")["achieved"]
    # the report carries the response-style score alongside accuracy
    rep = env.client.get(f"/api/v1/interviews/{iid}/report").json()
    assert rep["style_pct"] is not None and set(rep["style_breakdown"]) >= {"verbosity", "hesitation", "terminology", "organization"}
    assert rep["integrity"] is None  # practice reports never show integrity scoring


def test_goal_update_and_validation(env):
    r = env.client.put("/api/v1/progress/goal", json={"weekly_interviews": 4, "weekly_challenges": 7, "target_score": 85,
                                                      "focus_slug": "data-science"})
    assert r.status_code == 200 and r.json()["weekly_interviews"] == 4
    assert env.client.get("/api/v1/progress").json()["goal"]["target_score"] == 85
    assert env.client.put("/api/v1/progress/goal", json={"weekly_challenges": 9}).status_code == 422


def test_applicant_tokens_cannot_use_practice_extras(env):
    env.state["user"] = CurrentUser("app-1", "a@b.c", "applicant")
    assert env.client.get("/api/v1/progress").status_code == 403
    assert env.client.get("/api/v1/challenge/today").status_code == 403


# ------------------------------------------------------------------ daily challenge
def test_daily_challenge_once_per_day(env):
    app.dependency_overrides[get_provider] = lambda: DemoProvider()
    practice_api._limit._hits.clear()
    c = env.client
    ch = c.get("/api/v1/challenge/today?field=software-engineering").json()
    assert ch["field"]["slug"] == "software-engineering" and ch["text"] and ch["attempt"] is None
    # the same field on the same day gives everyone the same question
    assert c.get("/api/v1/challenge/today?field=software-engineering").json()["id"] == ch["id"]
    r = c.post(f"/api/v1/challenge/{ch['id']}/answer",
               json={"text": "I would start with the requirements, then, um, pick a design and test it.", "source": "voice",
                     "metrics": {"duration_s": 20, "long_pauses": 1}})
    assert r.status_code == 200, r.text
    done = r.json()
    assert done["attempt"]["score"] is not None and done["attempt"]["feedback"]["style"]["score"] is not None
    assert done["streak"]["current"] == 1
    again = c.post(f"/api/v1/challenge/{ch['id']}/answer", json={"text": "second try"})
    assert again.status_code == 409
    assert c.get("/api/v1/challenge/history").json()[0]["question"] == ch["text"]
    p = c.get("/api/v1/progress").json()
    assert p["totals"]["challenges"] == 1 and p["week"]["challenges"] == 1
    assert c.get("/api/v1/challenge/today?field=not-a-field").status_code == 404


# ------------------------------------------------------------------ pure functions
def test_streaks():
    t = date(2026, 12, 16)
    days = {date(2026, 12, 15), date(2026, 12, 14), date(2026, 12, 10), date(2026, 12, 9), date(2026, 12, 8),
            date(2026, 12, 7)}
    assert streaks(days, t) == {"current": 2, "best": 4, "active_today": False}  # yesterday still counts
    assert streaks(days | {t}, t)["current"] == 3
    assert streaks({date(2026, 12, 13)}, t)["current"] == 0


def test_style_metrics():
    m = measure("um so basically I I think, uh, you know, we use an index", {"source": "voice", "duration_s": 10,
                                                                           "long_pauses": 3, "bogus": 5})
    assert m["filler_count"] >= 4 and m["repeats"] == 1 and "bogus" not in m and m["wpm"] > 0
    clean = measure("We add a composite index on (user_id, created_at) because the query filters by user and "
                    "sorts by time; then we check the plan with EXPLAIN and compare latency before and after.")
    assert metric_scores(clean)["hesitation"] > metric_scores(m)["hesitation"]
    assert metric_scores(measure("yes"))["verbosity"] < 50  # too short to show anything
    assert metric_scores(measure("word " * 900))["verbosity"] < 60  # rambling
    s = score_style({"verbosity": 80, "hesitation": 90, "terminology": 70, "organization": 60, "feedback": "ok"}, clean)
    assert s.score == round((s.verbosity + s.hesitation + 70 + 60) / 4, 1)
    pct, br = aggregate([s.as_dict(), {**s.as_dict(), "terminology": 90, "score": 80, "feedback": "Use terms."}])
    assert br["terminology"] == 80 and pct is not None and br["feedback"]


def test_integrity_scoring():
    assert camera_risk(0, 5, 0, 0, False) == 0
    assert camera_risk(5, 5, 0, 0, True) == 100
    assert 40 <= camera_risk(2, 5, 1, 2, False) <= 50
    text = "x" * 400
    assert answer_text_risk(text, "voice", 90, None) is None  # voice is covered by the camera
    assert answer_text_risk(text, "text", None, {"pasted_chars": 400}) == 100
    assert answer_text_risk(text, "text", None, {"keystrokes": 20, "typed_chars": 20}) == 70
    assert answer_text_risk(text, "text", 10, {"keystrokes": 420, "typed_chars": 400}) < 10
    assert text_risk([(None, 10), (80, 100), (20, 300)]) == 35
    c = combine(50, 50)
    assert c.overall == 75 and combine(None, None).overall is None
