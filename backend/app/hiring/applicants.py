"""Applicants: import from a Google Forms export (CSV or a shared Google Sheet), add by hand, attach a CV.

Google Forms: Responses -> the green Sheets icon -> File -> Download -> CSV, or share the sheet ("anyone with the
link can view") and paste its link. Columns are matched by name in English or Arabic; every other column is kept
in `extra`, so nothing the applicant submitted is lost.
"""
from __future__ import annotations

import csv
import io
import re
from typing import Literal

import httpx
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db.models import Applicant, ApplicantImport, Invitation, InterviewSession
from app.hiring.common import normalize_email, valid_email
from app.hiring.orgs import audit, get_position, require_member
from app.services.interview_engine import EngineError

MAX_ROWS = 5000
MAX_BYTES = 5 * 1024 * 1024

# header patterns -> field (checked in order; the first matching column wins)
COLUMN_PATTERNS: list[tuple[str, re.Pattern]] = [
    ("email", re.compile(r"e-?mail|البريد|الإيميل|الايميل", re.I)),
    ("first_name", re.compile(r"^first\s*name$|الاسم الأول", re.I)),
    ("last_name", re.compile(r"^(last|family|sur)\s*name$|اسم العائلة|اللقب", re.I)),
    ("full_name", re.compile(r"full\s*name|^name$|your name|applicant name|candidate name|الاسم|اسم", re.I)),
    ("phone", re.compile(r"phone|mobile|whats\s*app|تليفون|هاتف|جوال|موبايل|رقم", re.I)),
    ("cv", re.compile(r"\bcv\b|resume|résumé|السيرة|سيرة", re.I)),
]
SKIP = re.compile(r"^timestamp$|^الطابع الزمني$|^score$", re.I)


class ApplicantIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: str = Field(max_length=254)
    phone: str | None = Field(None, max_length=40)
    cv_url: str | None = Field(None, max_length=500)
    extra: dict[str, str] = Field(default_factory=dict)


class SheetIn(BaseModel):
    url: str = Field(max_length=500)


class DecisionIn(BaseModel):
    decision: Literal["accepted", "rejected", "shortlisted"] | None
    note: str | None = Field(None, max_length=2000)


def map_columns(headers: list[str]) -> dict[str, int]:
    found: dict[str, int] = {}
    for idx, h in enumerate(headers):
        h = (h or "").strip()
        for field, pat in COLUMN_PATTERNS:
            if field not in found and pat.search(h):
                # "Email" must not also count as the name column, etc.
                if field in ("full_name", "first_name", "last_name") and COLUMN_PATTERNS[0][1].search(h):
                    continue
                found[field] = idx
                break
    return found


def _clean_phone(p: str | None) -> str | None:
    digits = re.sub(r"[^\d+]", "", p or "")
    return digits[:40] or None


def _flags_for(db: Session, position_id: str, phone: str | None, name: str) -> list[str]:
    flags = []
    if phone and db.query(Applicant.id).filter_by(position_id=position_id, phone=phone).first():
        flags.append("same phone number as another applicant")
    if db.query(Applicant.id).filter(Applicant.position_id == position_id,
                                     Applicant.full_name.ilike(name)).first():
        flags.append("same name as another applicant")
    return flags


def parse_rows(data: bytes) -> tuple[list[str], list[list[str]]]:
    if len(data) > MAX_BYTES:
        raise EngineError(413, "That file is larger than 5 MB.")
    text = None
    for enc in ("utf-8-sig", "utf-16", "cp1256", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None or not text.strip():
        raise EngineError(422, "The file is empty or isn't a CSV file.")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    rows = [r for r in csv.reader(io.StringIO(text), dialect) if any(c.strip() for c in r)]
    if len(rows) < 2:
        raise EngineError(422, "The file has a header row but no applicants.")
    if len(rows) - 1 > MAX_ROWS:
        raise EngineError(422, f"At most {MAX_ROWS} applicants can be imported at once.")
    return rows[0], rows[1:]


def import_rows(db: Session, user_id: str, position_id: str, headers: list[str], rows: list[list[str]],
                source: str, filename: str | None) -> dict:
    org, _ = require_member(db, user_id, "recruiter")
    pos = get_position(db, org, position_id)
    cols = map_columns(headers)
    if "email" not in cols:
        raise EngineError(422, "No e-mail column was found. Add a column named \"Email\" (Google Forms can collect "
                               "it automatically under Settings > Responses).")
    imp = ApplicantImport(position_id=pos.id, source=source, filename=(filename or "")[:200] or None,
                          total_rows=len(rows), column_map={k: headers[v] for k, v in cols.items()}, errors=[],
                          created_by=user_id)
    db.add(imp)
    db.flush()
    seen = {e for (e,) in db.query(Applicant.email_normalized).filter_by(position_id=pos.id)}
    created, skipped, errors = 0, 0, []
    used = set(cols.values())
    for n, r in enumerate(rows, start=2):
        get = lambda f: (r[cols[f]].strip() if f in cols and cols[f] < len(r) else "")  # noqa: E731
        email = get("email")
        if not valid_email(email):
            skipped += 1
            errors.append(f"Row {n}: missing or invalid e-mail")
            continue
        norm = normalize_email(email)
        if norm in seen:
            skipped += 1
            errors.append(f"Row {n}: {email} is already an applicant (duplicates are skipped)")
            continue
        name = get("full_name") or " ".join(x for x in (get("first_name"), get("last_name")) if x) or email.split("@")[0]
        phone = _clean_phone(get("phone"))
        extra = {(headers[i] or f"Column {i + 1}").strip()[:120]: (r[i] or "").strip()[:2000]
                 for i in range(min(len(headers), len(r))) if i not in used and not SKIP.match((headers[i] or "").strip())
                 and (r[i] or "").strip()}
        cv = get("cv")
        db.add(Applicant(org_id=org.id, position_id=pos.id, import_id=imp.id, full_name=name[:160], email=email,
                         email_normalized=norm, phone=phone, cv_url=cv[:500] if cv.startswith("http") else None,
                         cv_text=None if cv.startswith("http") else (cv[:6000] or None), extra=extra, source=source,
                         status="imported", flags=_flags_for(db, pos.id, phone, name)))
        seen.add(norm)
        created += 1
        db.flush()
    imp.created_count, imp.skipped_count, imp.errors = created, skipped, errors[:200]
    audit(db, user_id, "applicants.import", pos.id, {"created": created, "skipped": skipped})
    db.commit()
    return {"import_id": imp.id, "total_rows": len(rows), "created": created, "skipped": skipped,
            "errors": errors[:50], "columns": imp.column_map}


def import_csv(db: Session, user_id: str, position_id: str, data: bytes, filename: str | None) -> dict:
    headers, rows = parse_rows(data)
    return import_rows(db, user_id, position_id, headers, rows, "csv", filename)


SHEET_RE = re.compile(r"^https://docs\.google\.com/spreadsheets/d/([A-Za-z0-9_-]{20,})(?:/[^?#]*)?(?:[?#].*gid=(\d+))?")


def import_google_sheet(db: Session, user_id: str, position_id: str, url: str) -> dict:
    """Only docs.google.com sheet links are fetched (never arbitrary URLs), as CSV, with a size cap."""
    m = SHEET_RE.match(url.strip())
    if not m:
        raise EngineError(422, "Paste the link of a Google Sheet (https://docs.google.com/spreadsheets/d/...).")
    export = f"https://docs.google.com/spreadsheets/d/{m.group(1)}/export?format=csv" + (f"&gid={m.group(2)}" if m.group(2) else "")
    try:
        with httpx.Client(follow_redirects=True, timeout=20) as c:
            r = c.get(export)
    except httpx.HTTPError:
        raise EngineError(502, "Google Sheets couldn't be reached. Try again or upload the CSV file instead.")
    final_host = r.url.host or ""
    if r.status_code != 200 or not final_host.endswith(("google.com", "googleusercontent.com")) or \
            "text/csv" not in r.headers.get("content-type", ""):
        raise EngineError(422, "That sheet isn't shared. In Google Sheets choose Share > Anyone with the link > "
                               "Viewer, or download it as CSV and upload the file.")
    headers, rows = parse_rows(r.content)
    return import_rows(db, user_id, position_id, headers, rows, "google_sheet", "Google Sheet")


def add_applicant(db: Session, user_id: str, position_id: str, body: ApplicantIn) -> dict:
    if not valid_email(body.email):
        raise EngineError(422, "That e-mail address doesn't look valid.")
    headers = ["Full name", "Email", "Phone", "CV", *body.extra.keys()]
    row = [body.full_name, body.email, body.phone or "", body.cv_url or "", *body.extra.values()]
    res = import_rows(db, user_id, position_id, headers, [row], "manual", None)
    if not res["created"]:
        raise EngineError(409, res["errors"][0].split(": ", 1)[-1] if res["errors"] else "Applicant not added.")
    return res


def applicant_out(a: Applicant, invitations: list[Invitation] | None = None) -> dict:
    return {"id": a.id, "position_id": a.position_id, "full_name": a.full_name, "email": a.email, "phone": a.phone, "cv_url": a.cv_url,
            "has_cv_text": bool(a.cv_text), "extra": a.extra, "source": a.source, "status": a.status, "flags": a.flags,
            "review_required": a.review_required, "decision": a.decision, "decision_note": a.decision_note,
            "created_at": a.created_at,
            "invitations": [{"id": i.id, "kinds": i.kinds, "starts_at": i.starts_at, "duration_min": i.duration_min,
                             "status": i.status, "email_status": i.email_status, "group_label": i.group_label,
                             "code_hint": i.code_hint, "verified_at": i.verified_at}
                            for i in (invitations or [])]}


def list_applicants(db: Session, user_id: str, position_id: str) -> list[dict]:
    org, _ = require_member(db, user_id)
    get_position(db, org, position_id)
    apps = db.query(Applicant).filter_by(position_id=position_id).order_by(Applicant.created_at).all()
    invs: dict[str, list[Invitation]] = {}
    for i in db.query(Invitation).filter_by(position_id=position_id).all():
        invs.setdefault(i.applicant_id, []).append(i)
    return [applicant_out(a, invs.get(a.id)) for a in apps]


def get_applicant(db: Session, user_id: str, applicant_id: str, min_role: str = "viewer") -> Applicant:
    org, _ = require_member(db, user_id, min_role)
    a = db.get(Applicant, applicant_id)
    if a is None or a.org_id != org.id:
        raise EngineError(404, "Applicant not found")
    return a


def attach_cv(db: Session, user_id: str, applicant_id: str, data: bytes) -> dict:
    from app.services.resume_service import extract_text
    a = get_applicant(db, user_id, applicant_id, "recruiter")
    a.cv_text = extract_text(data)  # only the text is kept, as for practice resumes
    db.commit()
    return {"id": a.id, "chars": len(a.cv_text)}


def decide(db: Session, user_id: str, applicant_id: str, body: DecisionIn) -> dict:
    from app.hiring.common import now
    a = get_applicant(db, user_id, applicant_id, "recruiter")
    a.decision, a.decision_note = body.decision, body.note
    a.decided_by, a.decided_at = user_id, now()
    if body.decision:
        a.review_required = False
    audit(db, user_id, "applicant.decision", a.id, {"decision": body.decision})
    db.commit()
    return applicant_out(a)


def delete_applicant(db: Session, user_id: str, applicant_id: str) -> None:
    """Erase an applicant and everything recorded about them (sessions, recordings, snapshots)."""
    from app.hiring.proctoring import delete_session_files
    from app.services.history_service import delete_interview
    a = get_applicant(db, user_id, applicant_id, "admin")
    for s in db.query(InterviewSession).filter_by(applicant_id=a.id).all():
        delete_session_files(db, s.id)
        delete_interview(db, s.user_id, s.id)
    for inv in db.query(Invitation).filter_by(applicant_id=a.id).all():
        if inv.identity_snapshot_path:
            from pathlib import Path
            Path(inv.identity_snapshot_path).unlink(missing_ok=True)
    from app.db.models import UserProfile
    db.query(UserProfile).filter_by(id=a.id, account_type="applicant").delete(synchronize_session=False)
    audit(db, user_id, "applicant.delete", a.id)
    db.delete(a)
    db.commit()
