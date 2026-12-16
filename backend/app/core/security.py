"""Authentication and role checks (server-side authorization).

Two kinds of bearer token are accepted:
  * Supabase JWTs for practice users and company staff (role "user" or "admin");
  * short-lived applicant tokens issued after the identity check of a hiring interview (role "applicant"). They
    are bound to one invitation and one computer (the X-Device-Id header must match) and are accepted only on the
    few routes an interview needs.
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

_bearer = HTTPBearer(auto_error=False)

# (method, path) pairs an applicant token may call. Everything else is refused.
_APPLICANT_ROUTES = (
    ("GET", re.compile(r"^/api/v1/interviews/[\w-]{1,36}$")),
    ("POST", re.compile(r"^/api/v1/interviews/[\w-]{1,36}/(answers|finish|abandon)$")),
    ("POST", re.compile(r"^/api/v1/transcribe$")),
    ("GET", re.compile(r"^/api/v1/hiring/session.*$")),
    ("POST", re.compile(r"^/api/v1/hiring/session.*$")),
)


@dataclass
class CurrentUser:
    id: str
    email: str | None
    role: str  # "user" | "admin" | "applicant"
    invitation_id: str | None = None
    device_hash: str | None = None


def _secret() -> str:
    secret = os.getenv("SUPABASE_JWT_SECRET")
    if not secret:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Authentication is not configured")
    return secret


def _applicant(request: Request, token: str) -> CurrentUser:
    from app.hiring.common import decode_applicant_token, device_hash
    from app.services.interview_engine import EngineError
    if not any(request.method == m and p.match(request.url.path) for m, p in _APPLICANT_ROUTES):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This sign-in is only valid for your scheduled interview.")
    try:
        claims = decode_applicant_token(token)
    except EngineError as e:
        raise HTTPException(e.status, e.message)
    dev = device_hash(request.headers.get("x-device-id"))
    if not dev or dev != claims.get("dev"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This interview is bound to another computer.")
    return CurrentUser(id=claims["sub"], email=None, role="applicant", invitation_id=claims.get("inv"), device_hash=dev)


def get_current_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
                     request: Request = None) -> CurrentUser:  # type: ignore[assignment]  # FastAPI injects Request
    from app.core import local
    if local.local_mode():  # one person, own computer, server bound to localhost: no accounts
        return CurrentUser(id=local.LOCAL_USER_ID, email=None, role="user")
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    from app.hiring.common import is_applicant_token
    if is_applicant_token(creds.credentials):
        if request is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Applicant tokens are only valid on interview routes.")
        return _applicant(request, creds.credentials)
    try:
        claims = jwt.decode(creds.credentials, _secret(), algorithms=["HS256"], audience="authenticated")
    except JWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    sub = claims.get("sub")
    if not sub:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")
    # Role comes from app_metadata (set server-side only), never from user_metadata.
    role = (claims.get("app_metadata") or {}).get("role", "user")
    return CurrentUser(id=sub, email=claims.get("email"), role="admin" if role == "admin" else "user")


def require_admin(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin access required")
    return user


def require_staff(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    """Any signed-in practice user or company member; never an applicant token."""
    if user.role == "applicant":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This sign-in is only valid for your scheduled interview.")
    return user
