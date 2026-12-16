"""DEMO mode generators. Template-based and heuristic: NOT real AI.

Used only when no LLM provider is configured. Sessions produced this way are stored
with demo_mode=true and badged in the UI; nobody should treat their feedback as real.
"""
from __future__ import annotations

import re

from app.ai.schemas import AnswerTurn, EvalBody, FollowUp, PlannedQuestion, QuestionPlan
from app.specializations.catalog import SpecializationConfig

_TEMPLATES = {
    "fundamentals": "In {name}, explain what '{t}' means and why it matters in practice.",
    "deep_dive": "Go deeper on '{t}' in {name}: what are the main trade-offs or failure modes you would watch for?",
    "problem_solving": "You are asked to solve a problem involving '{t}' in {name}. Walk me through how you would approach it.",
    "scenario": "Describe a realistic situation in {name} where '{t}' became critical, and how you would handle it.",
    "critical_thinking": "A colleague claims '{t}' is always handled the same way in {name}. How would you evaluate that claim?",
    "behavioral": "Tell me about a time you had to explain a technical decision about '{t}' to someone less technical.",
}


def demo_plan(spec: SpecializationConfig, slots: list[str]) -> QuestionPlan:
    topics = spec.technical_topics
    qs = []
    for i, qtype in enumerate(slots):
        t = topics[i % len(topics)]
        words = [w for w in re.findall(r"[A-Za-z]{4,}", t.lower())][:3] or ["concept"]
        qs.append(PlannedQuestion(
            position=i + 1,
            text=_TEMPLATES[qtype].format(name=spec.name, t=t),
            reference_elements=[*words, "a concrete example"],
        ))
    return QuestionPlan(questions=qs)


def demo_turn(reference: list[str], answer: str, allow_followup: bool) -> AnswerTurn:
    """Heuristic only: scores by answer length and keyword overlap with the reference points."""
    tokens = set(re.findall(r"[a-z]{4,}", answer.lower()))
    ref_words = {w for r in reference for w in re.findall(r"[a-z]{4,}", r.lower())}
    overlap = len(tokens & ref_words) / max(1, len(ref_words))
    n_words = len(answer.split())
    length = min(1.0, n_words / 60)
    base = int(100 * (0.55 * overlap + 0.45 * length))
    score = max(0, min(100, base))
    verdict = "correct" if score >= 75 else "partial" if score >= 50 else "incomplete" if score >= 20 else "incorrect"
    followup = FollowUp(needed=allow_followup and verdict in ("partial", "incomplete"),
                        question="Can you give a concrete example of how that works in practice?"
                        if allow_followup and verdict in ("partial", "incomplete") else None)
    return AnswerTurn(
        evaluation=EvalBody(
            correctness=score, completeness=score, depth=max(0, score - 5), relevance=min(100, score + 5), clarity=score,
            verdict=verdict,
            did_well=[],
            missing=[],
            explanation="DEMO MODE: simulated score based on answer length and keyword overlap. Not real AI feedback.",
            expected_elements=list(reference),
            improved_answer="",
            tip="Configure an AI provider to get real, specific feedback.",
        ),
        followup=followup,
        reply="Thank you. [demo]",
    )


# ============================================================================ hiring + challenge demo fallbacks
from app.ai.schemas import (  # noqa: E402
    CodeExample, CodeReview, CodeTest, CodingProblem, QuestionReview, ScenarioArtifact, ScenarioSim, StyleBody,
)

_HR_TEMPLATES = {
    "behavioral": "Tell me about a time you disagreed with a teammate about how to do the work for a {title} role. What did you do, and what was the result?",
    "scenario": "Imagine your first month as {title}: two senior colleagues give you conflicting priorities. How do you handle it?",
    "critical_thinking": "What would make you choose one {title} offer over another, and how do you weigh those factors?",
    "fundamentals": "In your own words, what does a successful {title} deliver in the first 90 days?",
    "problem_solving": "Walk me through how you would plan and deliver a piece of work you have never done before as {title}.",
    "deep_dive": "Pick one achievement from your experience that is most relevant to {title}. What exactly was your contribution?",
}

_CODING_BANK: dict[str, dict] = {
    "algorithms": {
        "title": "Two numbers that add up to a target",
        "statement": "Write a function two_sum(nums, target) that returns the indices [i, j] (i < j) of the two numbers in "
                     "the list nums that add up to target. Exactly one answer exists. Aim for better than O(n^2) time.",
        "starter": {"python": "def two_sum(nums, target):\n    # your code here\n    pass\n",
                    "javascript": "function twoSum(nums, target) {\n  // your code here\n}\n"},
        "examples": [("nums = [2, 7, 11, 15], target = 9", "[0, 1]")],
        "tests": [("[3, 2, 4], 6", "[1, 2]"), ("[3, 3], 6", "[0, 1]"), ("[-1, -2, -3, -4, -5], -8", "[2, 4]")],
        "solution": "def two_sum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen:\n"
                    "            return [seen[target - n], i]\n        seen[n] = i\n",
        "refs": ["uses a hash map for O(n) time", "returns indices in order", "handles negative numbers and duplicates"],
    },
    "debugging": {
        "title": "Fix the average function",
        "statement": "average(values) should return the mean of a list of numbers, and 0 for an empty list. The starter "
                     "code has bugs. Find and fix them, and explain each fix.",
        "starter": {"python": "def average(values):\n    total = 0\n    for i in range(1, len(values)):\n        total += values[i]\n"
                              "    return total / len(values)\n"},
        "examples": [("[2, 4, 6]", "4.0")],
        "tests": [("[]", "0"), ("[5]", "5.0"), ("[1, 2, 3, 4]", "2.5")],
        "solution": "def average(values):\n    if not values:\n        return 0\n    return sum(values) / len(values)\n",
        "refs": ["loop must start at index 0", "guards the empty list", "explains each bug"],
    },
    "sql": {
        "title": "Top customers by revenue",
        "statement": "Tables: customers(id, name) and orders(id, customer_id, amount, created_at). Write a query that "
                     "returns the name and total order amount of the 3 customers with the highest total in 2025, "
                     "highest first. Customers with no orders in 2025 are excluded.",
        "starter": {"sql": "-- write your query here\nSELECT\n"},
        "examples": [("orders for Ana: 100, 50; Ben: 300", "Ben 300; Ana 150")],
        "tests": [("ties and customers without orders", "only customers with 2025 orders, sorted desc"),
                  ("orders in 2024", "ignored"), ("more than 3 customers", "exactly 3 rows")],
        "solution": "SELECT c.name, SUM(o.amount) AS total FROM customers c JOIN orders o ON o.customer_id = c.id\n"
                    "WHERE o.created_at >= '2025-01-01' AND o.created_at < '2026-01-01'\nGROUP BY c.id, c.name\n"
                    "ORDER BY total DESC\nLIMIT 3;",
        "refs": ["joins orders to customers", "filters the 2025 date range", "groups and orders by the sum", "limits to 3"],
    },
}


def _coding_from_bank(category: str, language: str) -> CodingProblem:
    item = _CODING_BANK.get(category) or _CODING_BANK["algorithms"]
    starter = item["starter"].get(language) or next(iter(item["starter"].values()))
    return CodingProblem(
        title=item["title"], statement=item["statement"] + " [demo problem]", language=language,
        starter_code=starter, examples=[CodeExample(input=i, output=o) for i, o in item["examples"]],
        constraints=["Explain your approach in the box below the editor."],
        hidden_tests=[CodeTest(input=i, expected=e) for i, e in item["tests"]],
        reference_solution=item["solution"], reference_elements=item["refs"])


def demo_coding(category: str, language: str, count: int) -> list[CodingProblem]:
    return [_coding_from_bank(category, language) for _ in range(count)]


def demo_scenarios(spec: SpecializationConfig, title: str, count: int, kind: str = "technical") -> list[ScenarioSim]:
    out = []
    for i in range(count):
        topic = spec.technical_topics[i % len(spec.technical_topics)]
        if kind == "hr":
            out.append(ScenarioSim(
                title="A deadline at risk", role=f"{title}, two weeks into the job",
                situation="Your manager asked for a deliverable by Friday. On Wednesday you realise it needs input from "
                          "another team that has not replied to two messages. [demo scenario]",
                artifacts=[ScenarioArtifact(label="Message from your manager", content="Friday still OK? The client call is at 10:00.")],
                task="What do you do today, and what do you tell your manager?",
                reference_elements=["raises the risk early", "proposes options", "escalates respectfully", "communicates clearly"]))
        else:
            out.append(ScenarioSim(
                title=f"Incident involving {topic}", role=f"On-call {title}",
                situation=f"At 09:10 users report errors in a feature that depends on {topic}. Error rates rose from "
                          "0.2% to 12% after this morning's release. [demo scenario]",
                artifacts=[ScenarioArtifact(label="Error log", content="09:02 deploy v2.3.1 finished\n09:05 ERROR timeout after 30s (x412)"),
                           ScenarioArtifact(label="Message from support", content="Customers can't finish checkout, what should we tell them?")],
                task="Walk through what you do in the next 30 minutes and what you communicate.",
                reference_elements=["stabilises first (rollback or feature flag)", "checks the release diff and logs",
                                    "communicates status to support", "plans a post-incident review"]))
    return out


def demo_hr_plan(title: str, slots: list[str]) -> list[PlannedQuestion]:
    return [PlannedQuestion(position=i + 1, text=_HR_TEMPLATES.get(t, _HR_TEMPLATES["behavioral"]).format(title=title),
                            reference_elements=["a specific example", "their own actions", "the outcome", "what they learned"])
            for i, t in enumerate(slots)]


def demo_review(text: str, qtype: str) -> QuestionReview:
    words = len(text.split())
    issues = []
    if words < 6:
        issues.append("The question is very short; add context so candidates know what is expected.")
    if not text.strip().endswith(("?", ".")) and qtype == "verbal":
        issues.append("End the question with a clear prompt.")
    banned = ("age", "married", "religion", "pregnan", "nationality", "children")
    if any(b in text.lower() for b in banned):
        issues.append("The question touches a protected characteristic and must be removed.")
    return QuestionReview(valid=not issues, issues=issues,
                          suggestion="DEMO MODE: simple checks only. Configure an AI provider for a real review.",
                          improved_text=None if not issues else text.strip().rstrip("?.") + ". Please explain your reasoning with an example?",
                          reference_elements=["a clear explanation", "a concrete example"])


_FILLERS = re.compile(r"\b(um+|uh+|erm|like|you know|i mean|basically|actually|so yeah|يعني|اه+|ام+)\b", re.I)


def demo_style(answer: str) -> StyleBody:
    words = max(1, len(answer.split()))
    fillers = len(_FILLERS.findall(answer))
    verbosity = 85 if 30 <= words <= 220 else 60 if words < 30 else 55
    hesitation = max(20, 90 - int(100 * fillers / words) * 6)
    return StyleBody(verbosity=verbosity, hesitation=hesitation, terminology=60, organization=60,
                     feedback="DEMO MODE: style estimated from length and filler words only.")


def demo_code_review(code: str) -> CodeReview:
    has = bool(code.strip()) and "pass" not in code.split()
    return CodeReview(tests_passed=2 if has else 0, tests_total=3, time_complexity="unknown (demo)",
                      quality=60 if has else 0, issues=[] if has else ["No working code was submitted."])
