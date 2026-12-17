"""Validated shapes for every structured LLM output used by the interview engine."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

Verdict = Literal["correct", "partial", "incomplete", "incorrect", "unsupported", "no_answer"]
Score = Field(ge=0, le=100)


class PlannedQuestion(BaseModel):
    position: int = Field(ge=1, le=10)
    text: str = Field(min_length=15, max_length=600)
    # Hidden reference points for grading. A reference, not an exact-match answer key.
    reference_elements: list[str] = Field(min_length=2, max_length=8)


class QuestionPlan(BaseModel):
    questions: list[PlannedQuestion]

    @model_validator(mode="after")
    def _exactly_ten(self) -> "QuestionPlan":
        if sorted(q.position for q in self.questions) != list(range(1, 11)):
            raise ValueError("plan must contain exactly 10 questions at positions 1..10")
        return self


class EvalBody(BaseModel):
    correctness: int = Score
    completeness: int = Score
    depth: int = Score
    relevance: int = Score
    clarity: int = Score
    verdict: Verdict
    did_well: list[str] = Field(default_factory=list, max_length=6)
    missing: list[str] = Field(default_factory=list, max_length=8)
    incorrect_statements: list[str] = Field(default_factory=list, max_length=6)
    explanation: str = Field("", max_length=1500)
    expected_elements: list[str] = Field(default_factory=list, max_length=8)
    improved_answer: str = Field("", max_length=2500)
    tip: str = Field("", max_length=600)


class FollowUp(BaseModel):
    needed: bool = False
    question: str | None = Field(None, max_length=400)

    @field_validator("question")
    @classmethod
    def _blank(cls, v: str | None) -> str | None:
        return (v or "").strip() or None


class IntroReply(BaseModel):
    """The interviewer's spoken reaction to the candidate's self-introduction."""
    reply: str = Field(min_length=5, max_length=500)


class StyleBody(BaseModel):
    """How the answer was delivered, independent of whether it was right. Higher is better on every axis."""
    verbosity: int = Field(70, ge=0, le=100)      # 100 = concise and complete; low = padded, rambling or far too terse
    hesitation: int = Field(70, ge=0, le=100)     # 100 = fluent and confident; low = many fillers, restarts, hedging
    terminology: int = Field(70, ge=0, le=100)    # 100 = precise, correct technical vocabulary
    organization: int = Field(70, ge=0, le=100)   # 100 = clear structure: point, reasoning, example, conclusion
    feedback: str = Field("", max_length=600)


class CodeReview(BaseModel):
    tests_passed: int = Field(0, ge=0, le=50)     # hidden tests the code would pass when traced by hand
    tests_total: int = Field(0, ge=0, le=50)
    time_complexity: str = Field("", max_length=60)
    quality: int = Field(0, ge=0, le=100)
    issues: list[str] = Field(default_factory=list, max_length=8)


class AnswerTurn(BaseModel):
    """One combined call per answer: evaluation + follow-up decision + short interviewer reply, plus the response
    style and (for typed hiring answers) how likely the text is AI-generated."""
    evaluation: EvalBody
    followup: FollowUp = Field(default_factory=FollowUp)
    reply: str = Field("", max_length=600)
    style: StyleBody = Field(default_factory=StyleBody)
    ai_likelihood: int | None = Field(None, ge=0, le=100)
    code_review: CodeReview | None = None
    # The grader's own report that the candidate text tried to influence the grading instead of answering.
    manipulation: bool = False


# ----------------------------------------------------------------------------- hiring interviews
class FlexPlan(BaseModel):
    """A plan with a caller-chosen number of questions (company interviews use 3-10)."""
    questions: list[PlannedQuestion] = Field(min_length=1, max_length=10)

    def check(self, n: int) -> "FlexPlan":
        if sorted(q.position for q in self.questions) != list(range(1, n + 1)):
            raise ValueError(f"plan must contain exactly {n} questions at positions 1..{n}")
        return self


class CodeExample(BaseModel):
    input: str = Field(max_length=400)
    output: str = Field(max_length=400)
    explanation: str = Field("", max_length=300)


class CodeTest(BaseModel):
    input: str = Field(max_length=400)
    expected: str = Field(max_length=400)


class CodingProblem(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    statement: str = Field(min_length=30, max_length=2500)
    language: str = Field(max_length=20)
    starter_code: str = Field("", max_length=2500)
    examples: list[CodeExample] = Field(min_length=1, max_length=4)
    constraints: list[str] = Field(default_factory=list, max_length=8)
    hidden_tests: list[CodeTest] = Field(min_length=3, max_length=10)       # never sent to the candidate
    reference_solution: str = Field(min_length=10, max_length=4000)        # never sent to the candidate
    reference_elements: list[str] = Field(min_length=2, max_length=8)


class CodingSet(BaseModel):
    problems: list[CodingProblem] = Field(min_length=1, max_length=5)


class ScenarioArtifact(BaseModel):
    label: str = Field(max_length=80)        # e.g. "Error log", "Slack message from the PM", "Dashboard"
    content: str = Field(max_length=1500)


class ScenarioSim(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    role: str = Field(min_length=3, max_length=200)            # who the candidate plays
    situation: str = Field(min_length=40, max_length=2000)
    artifacts: list[ScenarioArtifact] = Field(default_factory=list, max_length=4)
    task: str = Field(min_length=10, max_length=600)          # what the candidate must do now
    reference_elements: list[str] = Field(min_length=2, max_length=8)


class ScenarioSet(BaseModel):
    scenarios: list[ScenarioSim] = Field(min_length=1, max_length=5)


class QuestionReview(BaseModel):
    """The AI's check of a question a company wrote."""
    valid: bool
    issues: list[str] = Field(default_factory=list, max_length=8)
    suggestion: str = Field("", max_length=800)
    improved_text: str | None = Field(None, max_length=2500)
    estimated_difficulty: Literal["easy", "medium", "hard"] = "medium"
    reference_elements: list[str] = Field(default_factory=list, max_length=8)


class SingleQuestion(BaseModel):
    text: str = Field(min_length=15, max_length=800)
    reference_elements: list[str] = Field(min_length=2, max_length=8)


class CoachSummary(BaseModel):
    """Short narrative written after the deterministic scores are final. It may not change any number."""
    summary: str = Field(min_length=20, max_length=1500)
