"""Organizations, members and job positions."""
from __future__ import annotations

import re
import secrets
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.ai.prompts import CODING_CATEGORIES, CODING_LANGUAGES
from app.db.models import (
    AdminAuditLog, Applicant, Invitation, JobPosition, Organization, OrganizationMember, UserProfile,
)
from app.hiring.common import hosted_only
from app.services.interview_engine import EngineError
from app.services.seed import ensure_profile
from app.specializations.catalog import all_specializations, get_specialization

ROLE_RANK = {"viewer": 0, "recruiter": 1, "admin": 2, "owner": 3}


class OrgIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    website: str | None = Field(None, max_length=200)
    timezone: str = Field("UTC", max_length=64)

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        return " ".join(v.split())


class PositionIn(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    description: str = Field("", max_length=12000)
    specialization_slug: str
    level: Literal["intern", "junior", "mid", "senior", "lead"] = "mid"
    difficulty: Literal["easy", "medium", "hard", "adaptive"] = "medium"
    language: Literal["en", "ar"] = "en"
    interview_types: Literal["technical", "hr", "both"] = "both"
    schedule_mode: Literal["back_to_back", "separate"] = "back_to_back"
    technical_duration_min: int = Field(45, ge=10, le=180)
    hr_duration_min: int = Field(30, ge=10, le=120)
    technical_questions: int = Field(8, ge=3, le=10)
    hr_questions: int = Field(6, ge=3, le=10)
    question_source: Literal["ai", "company", "mixed"] = "ai"
    coding_count: int = Field(0, ge=0, le=3)
    coding_category: str | None = None
    coding_language: str | None = None
    coding_difficulty: Literal["easy", "medium", "hard"] | None = None
    scenario_count: int = Field(0, ge=0, le=3)
    expected_applicants: int | None = Field(None, ge=1, le=100000)
    accept_count: int | None = Field(None, ge=1, le=100000)
    max_warnings: int = Field(5, ge=1, le=20)
    require_camera: bool = True
    record_video: bool = True
    review_accuracy_threshold: float = Field(70, ge=0, le=100)
    review_integrity_threshold: float = Field(50, ge=0, le=100)

    @model_validator(mode="after")
    def _check(self) -> "PositionIn":
        if not self.require_camera:
            self.record_video = False  # nothing to record without the camera
        if get_specialization(self.specialization_slug) is None:
            raise ValueError("unknown field (specialization)")
        if self.coding_count or self.scenario_count:
            if self.interview_types == "hr":
                raise ValueError("live coding and scenario questions belong to the technical interview")
            if self.coding_count + self.scenario_count >= self.technical_questions:
                raise ValueError("leave at least one regular question: coding + scenario must be fewer than the total")
        if self.coding_count:
            if self.coding_category not in CODING_CATEGORIES:
                raise ValueError("choose a live coding question type")
            if self.coding_language not in CODING_LANGUAGES:
                raise ValueError("choose a programming language for live coding")
            self.coding_difficulty = self.coding_difficulty or "medium"
        if self.accept_count and self.expected_applicants and self.accept_count > self.expected_applicants:
            raise ValueError("the number to accept can't be larger than the expected number of applicants")
        return self


def options() -> dict:
    """Everything the company forms need for their dropdowns."""
    return {
        "specializations": [{"slug": s.slug, "name": s.name, "category": s.category} for s in all_specializations()],
        "coding_categories": [{"key": k, "label": v.split(":")[0], "description": v} for k, v in CODING_CATEGORIES.items()],
        "coding_languages": list(CODING_LANGUAGES),
        "levels": ["intern", "junior", "mid", "senior", "lead"],
        "difficulties": ["easy", "medium", "hard", "adaptive"],
    }


def _slug(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "company"
    return f"{base}-{secrets.token_hex(3)}"


def audit(db: Session, actor: str, action: str, target: str | None = None, detail: dict | None = None) -> None:
    db.add(AdminAuditLog(actor_id=actor, action=action, target_id=target, detail=detail))


def membership(db: Session, user_id: str) -> tuple[Organization, OrganizationMember] | None:
    m = db.query(OrganizationMember).filter_by(user_id=user_id).order_by(OrganizationMember.created_at).first()
    if m is None:
        return None
    return db.get(Organization, m.org_id), m


def require_member(db: Session, user_id: str, min_role: str = "viewer") -> tuple[Organization, OrganizationMember]:
    hosted_only()
    found = membership(db, user_id)
    if found is None:
        raise EngineError(403, "This account isn't part of a company yet. Create your company first.")
    org, m = found
    if ROLE_RANK[m.role] < ROLE_RANK[min_role]:
        raise EngineError(403, "Your role in this company can't do that.")
    return org, m


def create_org(db: Session, user_id: str, email: str | None, body: OrgIn) -> dict:
    hosted_only()
    if membership(db, user_id) is not None:
        raise EngineError(409, "This account already belongs to a company.")
    ensure_profile(db, user_id)
    profile = db.get(UserProfile, user_id)
    profile.account_type, profile.email = "company", email
    org = Organization(name=body.name, slug=_slug(body.name), owner_id=user_id, website=body.website,
                       timezone=body.timezone, settings={})
    db.add(org)
    db.flush()
    db.add(OrganizationMember(org_id=org.id, user_id=user_id, role="owner"))
    audit(db, user_id, "org.create", org.id)
    db.commit()
    return org_view(db, org, "owner")


def org_view(db: Session, org: Organization, role: str) -> dict:
    positions = db.query(func.count(JobPosition.id)).filter_by(org_id=org.id).scalar()
    applicants = db.query(func.count(Applicant.id)).filter_by(org_id=org.id).scalar()
    return {"id": org.id, "name": org.name, "slug": org.slug, "website": org.website, "timezone": org.timezone,
            "role": role, "positions": positions, "applicants": applicants}


def update_org(db: Session, user_id: str, body: OrgIn) -> dict:
    org, m = require_member(db, user_id, "admin")
    org.name, org.website, org.timezone = body.name, body.website, body.timezone
    audit(db, user_id, "org.update", org.id)
    db.commit()
    return org_view(db, org, m.role)


# ------------------------------------------------------------------ positions
def _position_out(db: Session, p: JobPosition) -> dict:
    counts = dict(db.query(Applicant.status, func.count(Applicant.id)).filter_by(position_id=p.id)
                  .group_by(Applicant.status).all())
    invited = db.query(func.count(Invitation.id)).filter_by(position_id=p.id).scalar()
    spec = get_specialization(p.specialization_slug)
    out = {c.name: getattr(p, c.name) for c in JobPosition.__table__.columns}
    out.update(specialization_name=spec.name if spec else p.specialization_slug, applicants=sum(counts.values()),
               applicant_status=counts, invitations=invited)
    return out


def get_position(db: Session, org: Organization, position_id: str) -> JobPosition:
    p = db.get(JobPosition, position_id)
    if p is None or p.org_id != org.id:
        raise EngineError(404, "Position not found")
    return p


def list_positions(db: Session, user_id: str) -> list[dict]:
    org, _ = require_member(db, user_id)
    rows = db.query(JobPosition).filter_by(org_id=org.id).order_by(JobPosition.created_at.desc()).all()
    return [_position_out(db, p) for p in rows]


def create_position(db: Session, user_id: str, body: PositionIn) -> dict:
    org, _ = require_member(db, user_id, "recruiter")
    p = JobPosition(org_id=org.id, created_by=user_id, status="draft", **body.model_dump())
    db.add(p)
    db.flush()
    audit(db, user_id, "position.create", p.id)
    db.commit()
    return _position_out(db, p)


def update_position(db: Session, user_id: str, position_id: str, body: PositionIn) -> dict:
    org, _ = require_member(db, user_id, "recruiter")
    p = get_position(db, org, position_id)
    started = db.query(Invitation.id).filter(Invitation.position_id == p.id,
                                             Invitation.status.in_(("in_progress", "completed", "terminated"))).first()
    data = body.model_dump()
    if started:
        # Interviews already ran with the current setup: keep scoring comparable between applicants.
        locked = ("interview_types", "technical_questions", "hr_questions", "coding_count", "scenario_count",
                  "question_source", "specialization_slug", "level", "difficulty", "max_warnings")
        changed = [k for k in locked if data[k] != getattr(p, k)]
        if changed:
            raise EngineError(409, "Interviews have already started for this position, so these can't change: "
                                   + ", ".join(changed).replace("_", " ") + ". Create a new position instead.")
    for k, v in data.items():
        setattr(p, k, v)
    audit(db, user_id, "position.update", p.id)
    db.commit()
    return _position_out(db, p)


def set_status(db: Session, user_id: str, position_id: str, status: str) -> dict:
    org, _ = require_member(db, user_id, "recruiter")
    if status not in ("draft", "open", "closed"):
        raise EngineError(422, "Unknown status")
    p = get_position(db, org, position_id)
    p.status = status
    audit(db, user_id, f"position.{status}", p.id)
    db.commit()
    return _position_out(db, p)


def position_detail(db: Session, user_id: str, position_id: str) -> dict:
    org, _ = require_member(db, user_id)
    return _position_out(db, get_position(db, org, position_id))
