"""Security primitives: Argon2id passwords, opaque tokens, token hashing.

Only hashes ever leave this module — never plaintext passwords or raw
session/recovery tokens.  Raw tokens are generated here, returned once to
the caller (to place in a cookie/response), and only their SHA-256 digest
is persisted.
"""

import hashlib
import hmac
import secrets
from urllib.parse import quote

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()


# --------------------------------------------------------------------------
# Passwords (Argon2id)
# --------------------------------------------------------------------------


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except (InvalidHashError, VerificationError):
        return True


# --------------------------------------------------------------------------
# Opaque tokens (session, password-reset)
# --------------------------------------------------------------------------


def generate_token(nbytes: int = 32) -> str:
    """Cryptographically secure opaque token (URL-safe base64)."""
    return secrets.token_urlsafe(nbytes)


def generate_temp_password(length: int = 16) -> str:
    """Readable-but-strong temporary password for admin-provisioned accounts."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*"
    return "".join(secrets.choice(alphabet) for _ in range(length))


def hash_token(token: str) -> str:
    """SHA-256 hex digest — what gets stored in the DB (never the raw token)."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def tokens_equal(a: str, b: str) -> bool:
    """Constant-time string comparison (CSRF double-submit, etc.)."""
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def password_reset_url(frontend_url: str, token: str) -> str:
    base = frontend_url.rstrip("/")
    return f"{base}/reset-password?token={quote(token)}"


# A pre-computed dummy hash so login timing does not reveal whether an
# account exists (verification against a real Argon2id hash either way).
DUMMY_PASSWORD_HASH = hash_password(secrets.token_urlsafe(24))
