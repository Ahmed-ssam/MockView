"""Response-style scoring: how an answer was delivered, separately from whether it was right.

Four axes, each 0-100 where higher is better:
  verbosity     concise and complete (not padded, not too terse)
  hesitation    fluent and confident (few fillers, restarts and long pauses)
  terminology   precise technical vocabulary          (judged by the model)
  organization  clear structure                       (judged by the model)

Verbosity and hesitation blend the model's rating with numbers measured on the answer itself (word count, filler
words, long pauses, speaking rate), so the same delivery always moves the score the same way.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

AXES = ("verbosity", "hesitation", "terminology", "organization")
FILLER_RE = re.compile(
    r"\b(um+|uh+|erm+|hmm+|like|you know|i mean|basically|actually|kind of|sort of|so yeah)\b|(?:^|\s)(يعني|اه+|ام+|يعني\s+اه)(?=\s|$)",
    re.I)
REPEAT_RE = re.compile(r"\b(\w+)(\s+\1\b)+", re.I)  # "the the", "I I I"


def _clamp(x: float) -> float:
    return max(0.0, min(100.0, float(x)))


def measure(text: str, client: dict | None = None, qtype: str = "verbal") -> dict:
    """Deterministic delivery metrics. `client` carries what only the app can measure (speaking time, pauses,
    typing and paste counts); unknown keys are ignored and every value is bounded."""
    client = client or {}
    words = len(text.split())
    fillers = len(FILLER_RE.findall(text))
    repeats = len(REPEAT_RE.findall(text))
    m: dict = {"words": words, "filler_count": fillers, "repeats": repeats,
               "filler_per_100": round(100 * fillers / words, 1) if words else 0.0,
               "source": "voice" if client.get("source") == "voice" else "text", "qtype": qtype}
    dur = client.get("duration_s")
    if isinstance(dur, (int, float)) and 1 <= dur <= 3600:
        m["duration_s"] = round(float(dur), 1)
        if m["source"] == "voice" and words:
            m["wpm"] = round(words / (dur / 60), 0)
    for k in ("long_pauses", "pause_count", "pasted_chars", "typed_chars", "paste_events", "keystrokes", "edits",
              "focus_losses"):
        v = client.get(k)
        if isinstance(v, (int, float)) and 0 <= v <= 1_000_000:
            m[k] = int(v)
    return m


def metric_scores(m: dict) -> dict[str, float]:
    """Verbosity and hesitation from measured numbers alone."""
    words = m.get("words", 0)
    lo, hi = (25, 220) if m.get("qtype") != "coding" else (5, 200)  # coding explanations may be short
    if words == 0:
        verbosity = 0.0
    elif words < lo:
        verbosity = 35 + 50 * words / lo
    elif words <= hi:
        verbosity = 95.0
    else:
        verbosity = max(45.0, 95 - (words - hi) * 0.15)
    hesitation = 100 - 6 * m.get("filler_per_100", 0) - 4 * m.get("repeats", 0)
    if m.get("source") == "voice":
        minutes = max(0.5, (m.get("duration_s") or 60) / 60)
        hesitation -= 5 * (m.get("long_pauses", 0) / minutes)
        wpm = m.get("wpm")
        if wpm is not None and (wpm < 90 or wpm > 200):
            hesitation -= 10
    return {"verbosity": round(_clamp(verbosity), 1), "hesitation": round(_clamp(hesitation), 1)}


@dataclass
class StyleResult:
    verbosity: float
    hesitation: float
    terminology: float
    organization: float
    score: float
    feedback: str
    metrics: dict

    def as_dict(self) -> dict:
        return {"verbosity": self.verbosity, "hesitation": self.hesitation, "terminology": self.terminology,
                "organization": self.organization, "score": self.score, "feedback": self.feedback,
                "metrics": self.metrics}


def score_style(model: dict, metrics: dict) -> StyleResult:
    """Blend the model's ratings with measured metrics: 50/50 on verbosity and hesitation, model-only otherwise."""
    ms = metric_scores(metrics)
    v = round(0.5 * _clamp(model.get("verbosity", 70)) + 0.5 * ms["verbosity"], 1)
    h = round(0.5 * _clamp(model.get("hesitation", 70)) + 0.5 * ms["hesitation"], 1)
    t = round(_clamp(model.get("terminology", 70)), 1)
    o = round(_clamp(model.get("organization", 70)), 1)
    return StyleResult(v, h, t, o, round((v + h + t + o) / 4, 1), str(model.get("feedback", ""))[:600], metrics)


def aggregate(styles: list[dict]) -> tuple[float | None, dict | None]:
    """Report-level style: the mean of every answered question's style, plus the top feedback lines."""
    styles = [s for s in styles if s and "score" in s]
    if not styles:
        return None, None
    n = len(styles)
    breakdown = {a: round(sum(s[a] for s in styles) / n, 1) for a in AXES}
    fb, seen = [], set()
    for s in sorted(styles, key=lambda s: s["score"]):  # weakest deliveries first: most useful advice
        f = (s.get("feedback") or "").strip()
        if f and f.lower() not in seen:
            seen.add(f.lower())
            fb.append(f)
    ms = [s.get("metrics") or {} for s in styles]
    wpms = [m["wpm"] for m in ms if "wpm" in m]
    breakdown["feedback"] = fb[:4]
    breakdown["measured"] = {
        "answers": n,
        "filler_per_100": round(sum(m.get("filler_per_100", 0) for m in ms) / n, 1),
        "avg_words": round(sum(m.get("words", 0) for m in ms) / n, 0),
        "avg_wpm": round(sum(wpms) / len(wpms), 0) if wpms else None,
        "long_pauses": sum(m.get("long_pauses", 0) for m in ms),
    }
    return round(sum(s["score"] for s in styles) / n, 1), breakdown
