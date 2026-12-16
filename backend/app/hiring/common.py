"""Small helpers shared by the hiring modules."""
from __future__ import annotations

import hashlib
import os
import re
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path

from jose import JWTError, jwt

from app.services.interview_engine import EngineError

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I, easy to read from an e-mail
APPLICANT_AUDIENCE = "mockview-applicant"


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(dt: datetime | None) -> datetime | None:
    """SQLite returns timestamps without a zone; everything MockView stores is UTC."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def new_code() -> str:
    """Invitation code, 80 bits of randomness: MV-XXXX-XXXX-XXXX-XXXX. Only its hash is stored."""
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(16))
    return "MV-" + "-".join(raw[i:i + 4] for i in range(0, 16, 4))


def normalize_code(code: str) -> str:
    c = re.sub(r"[^A-Z0-9]", "", (code or "").upper())
    return c[2:] if c.startswith("MV") and len(c) == 18 else c


def hash_code(code: str) -> str:
    return sha256("invite:" + normalize_code(code))


def new_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(invitation_id: str, otp: str) -> str:
    return sha256(f"otp:{invitation_id}:{otp.strip()}")


def device_hash(device_id: str | None) -> str | None:
    d = (device_id or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9._:-]{16,128}", d):
        return None
    return sha256("device:" + d)


def normalize_email(email: str) -> str:
    """Lower-case; for Gmail also drop dots and +tags, so one mailbox can't apply twice under two spellings."""
    e = (email or "").strip().lower()
    if "@" not in e:
        return e
    local, domain = e.rsplit("@", 1)
    local = local.split("+", 1)[0]
    if domain in ("gmail.com", "googlemail.com"):
        local, domain = local.replace(".", ""), "gmail.com"
    return f"{local}@{domain}"


EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")


def valid_email(email: str) -> bool:
    return bool(EMAIL_RE.match((email or "").strip())) and len(email) <= 254


def mask_email(email: str) -> str:
    if "@" not in email:
        return "***"
    local, domain = email.split("@", 1)
    return (local[:2] + "***" if len(local) > 2 else local[:1] + "***") + "@" + domain


# ------------------------------------------------------------------ applicant sign-in tokens
def _secret() -> str:
    s = os.getenv("HIRING_TOKEN_SECRET")
    if s:
        return s
    base = os.getenv("SUPABASE_JWT_SECRET")
    if base:
        return sha256("hiring-token:" + base)  # derived, so it is never the same as the Supabase secret
    raise EngineError(503, "Hiring interviews are not configured on this server.")


def issue_applicant_token(applicant_id: str, invitation_id: str, dev_hash: str, ttl_s: int) -> str:
    t = int(time.time())
    return jwt.encode({"sub": applicant_id, "typ": "applicant", "inv": invitation_id, "dev": dev_hash,
                       "aud": APPLICANT_AUDIENCE, "iat": t, "exp": t + max(600, min(ttl_s, 6 * 3600))},
                      _secret(), algorithm="HS256")


def decode_applicant_token(token: str) -> dict:
    try:
        return jwt.decode(token, _secret(), algorithms=["HS256"], audience=APPLICANT_AUDIENCE)
    except JWTError:
        raise EngineError(401, "Your interview sign-in has expired. Enter your invitation code again.")


def is_applicant_token(token: str) -> bool:
    try:
        return jwt.get_unverified_claims(token).get("typ") == "applicant"
    except JWTError:
        return False


# ------------------------------------------------------------------ files
def storage_dir(*parts: str) -> Path:
    base = Path(os.getenv("MOCKVIEW_STORAGE_DIR") or Path(os.getenv("MOCKVIEW_DATA_DIR", "./data")) / "storage")
    p = base.joinpath(*parts)
    p.mkdir(parents=True, exist_ok=True)
    return p


def hosted_only() -> None:
    from app.core.local import local_mode
    if local_mode():
        raise EngineError(404, "Company hiring runs on the MockView hiring server, not in local mode.")
