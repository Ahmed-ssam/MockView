"""Authentication and role checks (server-side authorization).

Two kinds of bearer token are accepted:
  * Supabase JWTs for practice users and company staff (role "user" or "admin"). Both Supabase signing schemes work:
    the legacy shared secret (HS256, SUPABASE_JWT_SECRET) and the newer signing keys (ES256 or RS256), whose public
    keys are read from the project's JWKS endpoint (SUPABASE_URL);
  * short-lived applicant tokens issued after the identity check of a hiring interview (role "applicant"). They
    are bound to one invitation and one computer (the X-Device-Id header must match) and are accepted only on the
    few routes an interview needs.
"""
from __future__ import annotations

import logging
import os
import re
import threading
import time
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

_bearer = HTTPBearer(auto_error=False)
log = logging.getLogger("mockview.auth")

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


def _secret() -> str | None:
    return os.getenv("SUPABASE_JWT_SECRET") or None


def _supabase_url() -> str | None:
    return (os.getenv("SUPABASE_URL") or "").strip().rstrip("/") or None


# ---- Supabase signing keys (JWKS). Public keys only; cached, refreshed when stale or when a new key id appears
# (key rotation), with at most one fetch every _JWKS_RETRY seconds so bad tokens can't make us hammer Supabase.
_ASYMMETRIC = ("ES256", "RS256")
_JWKS_TTL, _JWKS_RETRY = 600.0, 30.0
_jwks: dict = {"keys": {}, "at": float("-inf"), "tried": float("-inf")}
_jwks_lock = threading.Lock()


def _fetch_jwks(url: str) -> dict:
    import httpx
    r = httpx.get(url, timeout=5.0)
    r.raise_for_status()
    return r.json()


def _signing_key(kid: str | None) -> dict | None:
    base = _supabase_url()
    if not base or not kid:
        return None
    with _jwks_lock:
        now = time.monotonic()
        stale, unknown = now - _jwks["at"] > _JWKS_TTL, kid not in _jwks["keys"]
        if (stale or unknown) and now - _jwks["tried"] > _JWKS_RETRY:
            _jwks["tried"] = now
            try:
                data = _fetch_jwks(f"{base}/auth/v1/.well-known/jwks.json")
                _jwks["keys"] = {k["kid"]: k for k in data.get("keys", []) if isinstance(k, dict) and k.get("kid")}
                _jwks["at"] = now
            except Exception:  # keep the keys we had; a network blip must not sign everyone out
                log.warning("could not fetch Supabase signing keys", exc_info=True)
        return _jwks["keys"].get(kid)


def _decode_supabase(token: str) -> dict:
    """Verify a Supabase access token. The algorithm is taken from an allow-list, never trusted from the token alone:
    HS256 is checked only against the shared secret and ES256/RS256 only against a published public key, so a token
    can't switch schemes to get itself accepted."""
    secret, base = _secret(), _supabase_url()
    if not secret and not base:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Authentication is not configured")
    invalid = HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    try:
        alg = jwt.get_unverified_header(token).get("alg")
        if alg == "HS256" and secret:
            return jwt.decode(token, secret, algorithms=["HS256"], audience="authenticated")
        if alg in _ASYMMETRIC and base:
            key = _signing_key(jwt.get_unverified_header(token).get("kid"))
            if key is None or key.get("alg", alg) != alg:
                raise invalid
            return jwt.decode(token, key, algorithms=[alg], audience="authenticated", issuer=f"{base}/auth/v1")
    except JWTError:
        raise invalid
    raise invalid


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
    claims = _decode_supabase(creds.credentials)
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
