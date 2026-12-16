"""Hiring interview sessions: building the question set from the position, starting, submitting and leaving.

Question set for one interview (technical or HR):
  * company questions first (only ones the AI review passed or an admin approved), when the position uses them;
  * the AI fills the rest from the job title, job description and the applicant's CV;
  * technical interviews add the chosen number of real-world scenario simulations and live coding tasks, in that
    order, at the end (coding takes longest, so it comes last).
"""
from __future__ import annotations

import logging
from datetime import timedelta

from sqlalchemy.orm import Session

from app.ai.demo import demo_coding, demo_hr_plan, demo_plan, demo_scenarios
from app.ai.prompts import coding_prompt, hiring_plan_prompt, scenario_prompt
from app.ai.provider import LLMError, LLMProvider
from app.ai.schemas import CodingSet, FlexPlan, ScenarioSet
from app.core.security import CurrentUser
from app.db.models import (
    Applicant, InterviewAnswer, InterviewQuestion, InterviewRecording, InterviewReport, InterviewSession, Invitation,
    JobPosition, Organization, PositionQuestion, QuestionEvaluation,
)
from app.hiring.common import now, storage_dir
from app.hiring.invitations import describe, window
from app.hiring.questions import usable_questions
from app.services.interview_engine import EngineError, _ordered, build_view, get_owned, slots_for
from app.services.seed import ensure_interviewer_refs, ensure_profile, ensure_specialization
from app.specializations.catalog import HR_INTERVIEW, SpecializationConfig, get_specialization

log = logging.getLogger("mockview.hiring.sessions")
GENERIC_REFS = ["a correct, well-reasoned answer", "a concrete example from experience"]


def _pick(slots: list[str], n: int) -> list[str]:
    """n question types spread evenly over the field's 10-slot mix (keeps its balance at any length)."""
    if n <= 0:
        return []
    return [slots[min(len(slots) - 1, (i * len(slots)) // n)] for i in range(n)]


def _company_item(q: PositionQuestion, category: str) -> dict:
    refs = list((q.review or {}).get("reference_elements") or [])
    if not refs and q.expected_answer:
        refs = [ln.strip(" -•\t") for ln in q.expected_answer.splitlines() if ln.strip()][:8]
    refs = refs or GENERIC_REFS
    payload = dict(q.payload or {})
    text = q.text
    if q.qtype == "coding":
        payload.setdefault("title", text.split("\n", 1)[0][:120])
        payload.setdefault("statement", text)
        payload.setdefault("language", payload.get("language") or "python")
        payload.setdefault("reference_elements", refs)
        text = f"Live coding: {payload['title']}"
        category = "problem_solving"
    elif q.qtype == "scenario":
        payload.setdefault("title", "Scenario")
        payload.setdefault("situation", text)
        payload.setdefault("task", text)
        text = f"Scenario: {payload['title']}. {payload['task']}"[:1200]
        category = "scenario"
    return {"category": category, "qtype": q.qtype, "text": text, "refs": refs, "payload": payload or None,
            "source": "company"}


def build_questions(pos: JobPosition, kind: str, spec: SpecializationConfig, company: list[PositionQuestion],
                    cv_text: str | None, provider: LLMProvider) -> list[dict]:
    technical = kind == "technical"
    n = pos.technical_questions if technical else pos.hr_questions
    selected = company[:n] if pos.question_source in ("company", "mixed") else []
    if pos.question_source == "company":
        if not selected:
            raise EngineError(409, "This position has no approved company questions yet.")
        n = len(selected)
    want_coding = max(0, (pos.coding_count if technical else 0) - sum(q.qtype == "coding" for q in selected))
    want_scen = max(0, (pos.scenario_count if technical else 0) - sum(q.qtype == "scenario" for q in selected))
    remaining = n - len(selected)
    coding_n = min(want_coding, remaining)
    scen_n = min(want_scen, remaining - coding_n)
    verbal_n = remaining - coding_n - scen_n
    company_verbal = [q for q in selected if q.qtype == "verbal"]
    categories = _pick(slots_for(spec), len(company_verbal) + verbal_n)

    items: list[dict] = [_company_item(q, categories[i]) for i, q in enumerate(company_verbal)]
    ai_slots = categories[len(company_verbal):]
    demo = provider.is_demo
    if ai_slots:
        if demo:
            planned = (demo_hr_plan(pos.title, ai_slots) if not technical else demo_plan(spec, ai_slots + ["fundamentals"] * (10 - len(ai_slots))).questions[:len(ai_slots)])
        else:
            system, user = hiring_plan_prompt(spec, kind, pos.title, pos.description, pos.level, pos.difficulty,
                                              pos.language, ai_slots, cv_text, [q.text for q in selected])
            planned = provider.complete_json(system, user, FlexPlan).check(len(ai_slots)).questions
        for pq, cat in zip(sorted(planned, key=lambda q: q.position), ai_slots):
            items.append({"category": cat, "qtype": "verbal", "text": pq.text.strip(),
                          "refs": [r.strip() for r in pq.reference_elements], "payload": None, "source": "ai"})

    items += [_company_item(q, "scenario") for q in selected if q.qtype == "scenario"]
    if scen_n:
        if demo:
            scen = demo_scenarios(spec, pos.title, scen_n, kind)
        else:
            system, user = scenario_prompt(spec, pos.title, pos.description, pos.level, pos.difficulty, scen_n,
                                           pos.language, kind)
            scen = provider.complete_json(system, user, ScenarioSet).scenarios[:scen_n]
        for sc in scen:
            p = sc.model_dump()
            items.append({"category": "scenario", "qtype": "scenario", "text": f"Scenario: {sc.title}. {sc.task}"[:1200],
                          "refs": sc.reference_elements, "payload": p, "source": "ai"})

    items += [_company_item(q, "problem_solving") for q in selected if q.qtype == "coding"]
    if coding_n:
        lang, cat = pos.coding_language or "python", pos.coding_category or "algorithms"
        if demo:
            probs = demo_coding(cat, lang, coding_n)
        else:
            system, user = coding_prompt(cat, lang, pos.coding_difficulty or "medium", coding_n, pos.title,
                                         pos.description, pos.level)
            probs = provider.complete_json(system, user, CodingSet).problems[:coding_n]
        for pr in probs:
            p = pr.model_dump()
            items.append({"category": "problem_solving", "qtype": "coding", "text": f"Live coding: {pr.title}",
                          "refs": pr.reference_elements, "payload": p, "source": "ai"})
    if not items:
        raise EngineError(409, "No questions could be prepared for this interview.")
    return items[:10]


def _check_access(db: Session, user: CurrentUser) -> tuple[Invitation, Applicant, JobPosition, Organization]:
    if user.role != "applicant" or not user.invitation_id:
        raise EngineError(403, "Open your interview from your invitation.")
    inv = db.get(Invitation, user.invitation_id)
    if inv is None or inv.applicant_id != user.id or inv.status == "revoked":
        raise EngineError(403, "This invitation is no longer valid.")
    if inv.device_hash and user.device_hash != inv.device_hash:
        raise EngineError(403, "This interview is bound to another computer.")
    a = db.get(Applicant, inv.applicant_id)
    pos = db.get(JobPosition, inv.position_id)
    return inv, a, pos, db.get(Organization, pos.org_id)


def info(db: Session, user: CurrentUser) -> dict:
    inv, *_ = _check_access(db, user)
    return describe(db, inv)


def start(db: Session, user: CurrentUser, provider: LLMProvider, kind: str | None = None):
    inv, a, pos, org = _check_access(db, user)
    kinds = ["technical", "hr"] if inv.kinds == "both" else [inv.kinds]
    existing = {s.interview_kind: s for s in db.query(InterviewSession).filter_by(invitation_id=inv.id)}
    live = next((s for s in existing.values() if s.status == "in_progress"), None)
    if live is not None:
        return build_view(db, live)  # resume on the same computer (e.g. after a crash)
    todo = [k for k in kinds if k not in existing]
    if kind is not None:
        if kind not in kinds:
            raise EngineError(422, "That interview isn't part of your invitation.")
        if kind not in todo:
            raise EngineError(409, "You have already taken this interview.")
        todo = [kind]
    if not todo:
        raise EngineError(409, "You have completed all your interviews. Thank you!")
    k = todo[0]
    opens, closes = window(inv)
    t = now()
    first = not existing
    # The first interview must start inside the window; in a back-to-back sitting the HR part follows at once.
    if first and not (opens <= t <= closes):
        raise EngineError(409, "This interview isn't open right now.")
    if not first and t > closes + timedelta(minutes=inv.duration_min + 30):
        raise EngineError(409, "The time for this interview has passed.")

    spec = HR_INTERVIEW if k == "hr" else get_specialization(pos.specialization_slug)
    items = build_questions(pos, k, spec, usable_questions(db, pos.id, k) if pos.question_source != "ai" else [],
                            a.cv_text, provider)  # may raise LLMError: nothing is saved
    ensure_profile(db, a.id)
    spec_row = ensure_specialization(db, spec)
    avatar = "dana" if k == "hr" else "alex"
    ensure_interviewer_refs(db, "professional", avatar)
    s = InterviewSession(
        user_id=a.id, specialization_id=spec_row.id, level=pos.level, difficulty=pos.difficulty,
        language=pos.language, mode="both", duration_min=pos.hr_duration_min if k == "hr" else pos.technical_duration_min,
        personality_id="professional", avatar_id=avatar, interviewer_experience="experienced",
        demo_mode=provider.is_demo, context="hiring", org_id=org.id, position_id=pos.id, applicant_id=a.id,
        invitation_id=inv.id, interview_kind=k, total_main=len(items))
    db.add(s)
    db.flush()
    for i, it in enumerate(items, start=1):
        db.add(InterviewQuestion(session_id=s.id, position=i, is_followup=False, category=it["category"],
                                 text=it["text"], reference_elements=it["refs"], qtype=it["qtype"],
                                 payload=it["payload"], source=it["source"]))
    if pos.record_video:
        db.add(InterviewRecording(session_id=s.id, storage_dir=str(storage_dir("recordings", s.id)), status="recording"))
    inv.status, a.status = "in_progress", "in_progress"
    db.commit()
    db.refresh(s)
    return build_view(db, s)


def _owned_hiring(db: Session, user: CurrentUser, interview_id: str) -> InterviewSession:
    _check_access(db, user)
    s = get_owned(db, user.id, interview_id)
    if s.context != "hiring" or s.invitation_id != user.invitation_id:
        raise EngineError(404, "Interview not found")
    return s


def _after_session(db: Session, s: InterviewSession) -> str | None:
    """Invitation bookkeeping once a session has a report. Returns the next kind in a back-to-back sitting."""
    inv = db.get(Invitation, s.invitation_id)
    kinds = ["technical", "hr"] if inv.kinds == "both" else [inv.kinds]
    done = {k for (k,) in db.query(InterviewSession.interview_kind).join(
        InterviewReport, InterviewReport.session_id == InterviewSession.id).filter(InterviewSession.invitation_id == inv.id)}
    if s.terminated_reason and s.warning_count >= (db.get(JobPosition, s.position_id).max_warnings or 5):
        inv.status = "terminated"
        db.commit()
        return None  # a proctoring termination ends the whole sitting
    nxt = next((k for k in kinds if k not in done), None)
    if nxt is None:
        inv.status = "completed"
    db.commit()
    return nxt


def submit(db: Session, user: CurrentUser, interview_id: str, provider: LLMProvider) -> dict:
    from app.services.report_service import build_report
    s = _owned_hiring(db, user, interview_id)
    if db.query(InterviewReport.id).filter_by(session_id=s.id).first() is None:
        if s.status != "in_progress":
            raise EngineError(409, "This interview has ended.")
        build_report(db, s, provider)
    nxt = _after_session(db, s)
    return {"status": "submitted", "next_kind": nxt,
            "message": "Thank you. Your answers were sent to the company, which will contact you about next steps."}


def finalize(db: Session, s: InterviewSession, provider: LLMProvider, reason: str) -> None:
    """End a hiring session early: unanswered questions count as skipped, and a report is still produced."""
    from app.services.report_service import build_report
    if db.query(InterviewReport.id).filter_by(session_id=s.id).first() is not None:
        return
    s.status, s.terminated_reason, s.completed_at = "abandoned", reason[:200], now()
    s.intro_done = True
    qs, answers = _ordered(db, s)
    for q in qs:
        if q.id in answers:
            continue
        db.add(InterviewAnswer(question_id=q.id, text="(not answered)", transcript_source="text", skipped=True))
        db.add(QuestionEvaluation(question_id=q.id, correctness=0, completeness=0, depth=0, relevance=0, clarity=0,
                                  verdict="no_answer", score=0, explanation="Not answered: " + reason[:150],
                                  expected_elements=list(q.reference_elements or [])))
    db.flush()
    build_report(db, s, provider)


def leave(db: Session, user: CurrentUser, interview_id: str, provider: LLMProvider) -> dict:
    s = _owned_hiring(db, user, interview_id)
    if s.status == "in_progress":
        finalize(db, s, provider, "Ended early by the applicant")
        _after_session(db, s)
    return {"status": "ended"}

