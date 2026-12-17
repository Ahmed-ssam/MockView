"""Supabase sign-in with the newer signing keys (ES256 / RS256 from the project's JWKS), next to the legacy secret."""
import base64
import hashlib
import hmac
import json
import time

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from jose import jwt

from app.core import security

BASE = "https://abc.supabase.co"
ISS = f"{BASE}/auth/v1"


def _b64(n: int, length: int) -> str:
    return base64.urlsafe_b64encode(n.to_bytes(length, "big")).rstrip(b"=").decode()


def _pem(priv) -> str:
    return priv.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                              serialization.NoEncryption()).decode()


def ec_key(kid):
    priv = ec.generate_private_key(ec.SECP256R1())
    n = priv.public_key().public_numbers()
    return _pem(priv), {"kty": "EC", "crv": "P-256", "x": _b64(n.x, 32), "y": _b64(n.y, 32), "kid": kid,
                        "alg": "ES256", "use": "sig"}


def rsa_key(kid):
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    n = priv.public_key().public_numbers()
    return _pem(priv), {"kty": "RSA", "n": _b64(n.n, 256), "e": _b64(n.e, 3), "kid": kid, "alg": "RS256", "use": "sig"}


def claims(**over):
    c = {"sub": "u1", "aud": "authenticated", "iss": ISS, "exp": int(time.time()) + 3600, "email": "a@b.c"}
    c.update(over)
    return c


def sign(c, pem, kid, alg="ES256"):
    return jwt.encode(c, pem, algorithm=alg, headers={"kid": kid})


def forge_hs256(c, secret: str, kid: str) -> str:
    """Sign by hand, the way an attacker would: libraries refuse to use a public key as an HMAC secret."""
    enc = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()  # noqa: E731
    msg = f"{enc({'alg': 'HS256', 'typ': 'JWT', 'kid': kid})}.{enc(c)}"
    sig = base64.urlsafe_b64encode(hmac.new(secret.encode(), msg.encode(), hashlib.sha256).digest()).rstrip(b"=")
    return f"{msg}.{sig.decode()}"


def user(token):
    return security.get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token))


def status_of(token):
    with pytest.raises(HTTPException) as e:
        user(token)
    return e.value.status_code


@pytest.fixture()
def jwks(monkeypatch):
    """Publish keys at a fake JWKS endpoint; returns (published keys list, list of fetched URLs)."""
    published, fetched = [], []

    def fake_fetch(url):
        fetched.append(url)
        return {"keys": list(published)}
    monkeypatch.setattr(security, "_fetch_jwks", fake_fetch)
    monkeypatch.setattr(security, "_jwks", {"keys": {}, "at": float("-inf"), "tried": float("-inf")})
    monkeypatch.setenv("SUPABASE_URL", BASE + "/")
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    return published, fetched


def test_es256_token_from_published_key_is_accepted(jwks):
    pem, key = ec_key("k1")
    jwks[0].append(key)
    u = user(sign(claims(app_metadata={"role": "admin"}), pem, "k1"))
    assert (u.id, u.email, u.role) == ("u1", "a@b.c", "admin")
    assert jwks[1] == [f"{ISS}/.well-known/jwks.json"]


def test_rs256_token_is_accepted(jwks):
    pem, key = rsa_key("r1")
    jwks[0].append(key)
    assert user(sign(claims(), pem, "r1", "RS256")).role == "user"


def test_keys_are_cached_between_requests(jwks):
    pem, key = ec_key("k1")
    jwks[0].append(key)
    for _ in range(3):
        user(sign(claims(), pem, "k1"))
    assert len(jwks[1]) == 1


def test_token_signed_by_another_key_with_the_same_id_is_rejected(jwks):
    _, key = ec_key("k1")
    other_pem, _ = ec_key("k1")
    jwks[0].append(key)
    assert status_of(sign(claims(), other_pem, "k1")) == 401


def test_unknown_key_id_is_rejected_without_hammering_supabase(jwks):
    pem, key = ec_key("k1")
    jwks[0].append(key)
    user(sign(claims(), pem, "k1"))
    stranger, _ = ec_key("zz")
    for _ in range(5):
        assert status_of(sign(claims(), stranger, "zz")) == 401
    assert len(jwks[1]) == 1  # the unknown id was looked up at most once per retry window


def test_rotated_key_is_picked_up(jwks, monkeypatch):
    pem1, key1 = ec_key("k1")
    jwks[0].append(key1)
    user(sign(claims(), pem1, "k1"))
    pem2, key2 = ec_key("k2")
    jwks[0][:] = [key1, key2]
    monkeypatch.setattr(security, "_JWKS_RETRY", 0.0)
    assert user(sign(claims(), pem2, "k2")).id == "u1"


@pytest.mark.parametrize("bad", [
    {"iss": "https://evil.example/auth/v1"},
    {"aud": "anon"},
    {"exp": int(time.time()) - 10},
])
def test_wrong_issuer_audience_or_expired_is_rejected(jwks, bad):
    pem, key = ec_key("k1")
    jwks[0].append(key)
    assert status_of(sign(claims(**bad), pem, "k1")) == 401


def test_unsigned_token_is_rejected(jwks):
    pem, key = ec_key("k1")
    jwks[0].append(key)
    head = base64.urlsafe_b64encode(b'{"alg":"none","typ":"JWT","kid":"k1"}').rstrip(b"=").decode()
    body = base64.urlsafe_b64encode(b'{"sub":"u1","aud":"authenticated"}').rstrip(b"=").decode()
    assert status_of(f"{head}.{body}.") == 401


def test_hs256_token_signed_with_the_public_key_is_rejected(jwks, monkeypatch):
    """Algorithm confusion: the published key must never work as an HS256 secret."""
    pem, key = ec_key("k1")
    jwks[0].append(key)
    public_pem = serialization.load_pem_private_key(pem.encode(), None).public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    forged_with = [key["x"], json.dumps(key), public_pem]
    for secret in forged_with:
        assert status_of(forge_hs256(claims(), secret, "k1")) == 401
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "the-real-legacy-secret")
    for secret in forged_with:
        assert status_of(forge_hs256(claims(), secret, "k1")) == 401
    # and the forging helper itself is sound: with the real secret, the same construction is accepted
    assert user(forge_hs256(claims(), "the-real-legacy-secret", "k1")).id == "u1"


def test_key_published_for_another_algorithm_is_not_used(jwks):
    pem, key = ec_key("k1")
    jwks[0].append(dict(key, alg="RS256"))
    assert status_of(sign(claims(), pem, "k1")) == 401


def test_legacy_secret_still_works_next_to_signing_keys(jwks, monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "legacy")
    tok = jwt.encode({"sub": "u7", "aud": "authenticated", "exp": int(time.time()) + 60}, "legacy", algorithm="HS256")
    assert user(tok).id == "u7"


def test_supabase_unreachable_means_signed_out_not_a_crash(jwks, monkeypatch):
    def down(url):
        raise OSError("network down")
    monkeypatch.setattr(security, "_fetch_jwks", down)
    pem, _ = ec_key("k1")
    assert status_of(sign(claims(), pem, "k1")) == 401


def test_cached_keys_survive_a_failed_refresh(jwks, monkeypatch):
    pem, key = ec_key("k1")
    jwks[0].append(key)
    user(sign(claims(), pem, "k1"))
    monkeypatch.setattr(security, "_fetch_jwks", lambda url: (_ for _ in ()).throw(OSError("down")))
    monkeypatch.setattr(security, "_JWKS_TTL", 0.0)
    monkeypatch.setattr(security, "_JWKS_RETRY", 0.0)
    assert user(sign(claims(), pem, "k1")).id == "u1"


def test_nothing_configured_is_503(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    pem, _ = ec_key("k1")
    assert status_of(sign(claims(), pem, "k1")) == 503
