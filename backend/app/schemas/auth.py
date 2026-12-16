"""Auth request/response schemas (T-202).

Explicit response models only — password hashes, session token hashes and
other internal security fields are never exposed.
"""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys (mass-assignment guard, T-260).
    model_config = ConfigDict(extra="forbid")


# --------------------------------------------------------------------------
# Requests
# --------------------------------------------------------------------------


class RegisterIn(_In):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=255)
    password: str = Field(min_length=8, max_length=128)


class LoginIn(_In):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class ForgotPasswordIn(_In):
    email: EmailStr


class ResetPasswordIn(_In):
    token: str = Field(min_length=20, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class PasswordChangeIn(_In):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


# --------------------------------------------------------------------------
# Responses
# --------------------------------------------------------------------------


class UserOut(_Base):
    id: uuid.UUID
    # Plain str (not EmailStr): response models must never re-validate
    # stored data — a legacy oddity in the DB should not 500 the API.
    email: str
    full_name: str
    platform_role: str
    is_demo: bool
    demo_type: str | None = None
    expires_at: datetime | None = None
    is_active: bool
    created_at: datetime


class MembershipOut(_Base):
    organization_id: uuid.UUID
    organization_name: str
    organization_slug: str
    role: str
    status: str


class AuthContextOut(_Base):
    """Shape returned by /auth/login, /auth/register and /auth/me."""

    user: UserOut
    memberships: list[MembershipOut] = Field(default_factory=list)
    active_organization: MembershipOut | None = None


class SessionOut(_Base):
    id: uuid.UUID
    created_at: datetime
    expires_at: datetime
    last_used_at: datetime | None = None
    ip: str | None = None
    user_agent: str | None = None
    current: bool = False


class CsrfOut(_Base):
    token: str
