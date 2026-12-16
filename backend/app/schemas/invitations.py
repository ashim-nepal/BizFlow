"""Invitation schemas (T-244 – T-246).

Input models reject unknown fields (``extra="forbid"``) so a client can
never smuggle extra keys (mass-assignment guard, T-260).
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class InvitationCreateIn(_In):
    email: str = Field(min_length=3, max_length=255)
    # Owner is reserved (assigned at workspace creation) — T-243/T-244.
    role: Literal["admin", "member"] = "member"
    message: str | None = Field(default=None, max_length=500)

    @field_validator("email")
    @classmethod
    def _normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class InvitationOut(_Out):
    id: uuid.UUID
    email: str
    role: str
    # Derived: pending | accepted | revoked | expired
    status: str
    invited_by_id: uuid.UUID | None = None
    invited_by_email: str | None = None
    created_at: datetime
    expires_at: datetime
    accepted_at: datetime | None = None
    revoked_at: datetime | None = None


class InvitationCreateOut(InvitationOut):
    # Raw token only ever returned to the inviter (no email service yet —
    # they copy the link). The DB stores only its SHA-256 hash.
    token: str
    invite_url: str


class InvitationListOut(_Out):
    items: list[InvitationOut]
    total: int
    page: int
    page_size: int


class InvitationPreviewOut(_Out):
    """Public preview so the invite page can show context pre-login."""

    organization_name: str
    email: str
    role: str
    status: str
    expires_at: datetime
    requires_registration: bool


class InvitationAcceptIn(_In):
    token: str = Field(min_length=16, max_length=256)
    # Required only when the invited email has no account yet.
    full_name: str | None = Field(default=None, max_length=255)
    password: str | None = Field(default=None, min_length=8, max_length=128)
