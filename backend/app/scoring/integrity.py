"""Cheating-suspicion scoring for hiring interviews (0-100, higher = more suspicious).

Two independent signals are combined:
  camera_risk   what the camera and the desktop app saw: counted warnings, critical events, minor events
  text_ai_risk  whether typed answers look AI-generated or pasted: the model's judgement plus measured paste and
                typing behaviour

A third signal, manipulation_risk, is set when an answer (typed, spoken or in code) tried to give instructions to
the AI grader. The grader never saw those passages, but the attempt itself is something a reviewer must see.

integrity = 1 - (1 - camera) * (1 - text) * (1 - manipulation): the chance that at least one signal is real. These are
signals for a human reviewer, never a verdict on their own; the report says so.
"""
from __future__ import annotations

from dataclasses import dataclass


def _clamp(x: float) -> float:
    return max(0.0, min(100.0, float(x)))


def camera_risk(warnings: int, max_warnings: int, critical: int, minor: int, terminated: bool) -> float:
    if terminated:
        return 100.0
    base = 80.0 * warnings / max(1, max_warnings)
    return round(_clamp(base + 10 * critical + min(15.0, 1.5 * minor)), 1)


def answer_text_risk(text: str, source: str, model_likelihood: float | None, metrics: dict | None) -> float | None:
    """Risk for one typed answer. Voice answers return None (they are covered by the camera signal)."""
    if source == "voice" or not text.strip():
        return None
    m = metrics or {}
    pasted = m.get("pasted_chars", 0) or 0
    typed = m.get("typed_chars")
    paste_ratio = min(1.0, pasted / max(1, len(text)))
    behaviour = 100 * paste_ratio
    keystrokes = m.get("keystrokes")
    # Long text that arrived with almost no keystrokes was not typed here.
    if keystrokes is not None and len(text) >= 200 and keystrokes < len(text) * 0.3:
        behaviour = max(behaviour, 70.0)
    if typed is not None and typed == 0 and len(text) >= 80 and pasted == 0:
        behaviour = max(behaviour, 50.0)  # text appeared without typing or pasting (e.g. injected)
    llm = _clamp(model_likelihood) if model_likelihood is not None else None
    if llm is None:
        return round(_clamp(behaviour), 1)
    blended = 0.6 * llm + 0.4 * behaviour
    return round(_clamp(max(blended, behaviour if paste_ratio > 0.6 else 0.0)), 1)


def text_risk(items: list[tuple[float | None, int]]) -> float | None:
    """Length-weighted mean of per-answer risks; None when no typed answers were assessed."""
    scored = [(r, max(1, n)) for r, n in items if r is not None]
    if not scored:
        return None
    return round(sum(r * n for r, n in scored) / sum(n for _, n in scored), 1)


def manipulation_risk(attempts: int) -> float | None:
    """One clear attempt to instruct the grader is already enough for a human to look: 85, then 95 for repeats."""
    if attempts <= 0:
        return None
    return 85.0 if attempts == 1 else 95.0


@dataclass
class Integrity:
    camera: float | None
    text: float | None
    overall: float | None


def combine(camera: float | None, text: float | None, manipulation: float | None = None) -> Integrity:
    if camera is None and text is None and manipulation is None:
        return Integrity(None, None, None)
    c, t, m = (camera or 0.0) / 100, (text or 0.0) / 100, (manipulation or 0.0) / 100
    return Integrity(camera, text, round(100 * (1 - (1 - c) * (1 - t) * (1 - m)), 1))
