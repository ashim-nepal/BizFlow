"""Organization + membership schemas (T-240 – T-243)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys — mass-assignment guard (T-260).
    model_config = ConfigDict(extra="forbid")


class OrganizationCreateIn(_In):
    name: str = Field(min_length=2, max_length=255)


class OrganizationOut(_Base):
    id: uuid.UUID
    name: str
    slug: str
    is_demo: bool
    created_at: datetime
    # Caller's membership in this org (absent for superadmin bypass reads).
    role: str | None = None
    status: str | None = None
    member_count: int = 0


class CurrentOrganizationOut(_Base):
    organization_id: uuid.UUID
    organization_name: str
    organization_slug: str
    is_demo: bool
    # Membership role, or "superadmin" for the platform bypass.
    role: str
    status: str


class MemberOut(_Base):
    user_id: uuid.UUID
    email: str
    full_name: str
    role: str
    status: str
    created_at: datetime


class MemberAddIn(_In):
    email: str | None = Field(default=None, max_length=320)
    user_id: uuid.UUID | None = None
    role: str = Field(default="member", pattern="^(owner|admin|member)$")


class MemberUpdateIn(_In):
    """Role/status change for one membership (T-243)."""

    role: Literal["owner", "admin", "member"] | None = None
    status: Literal["active", "suspended", "removed"] | None = None

    @model_validator(mode="after")
    def _require_change(self):
        if self.role is None and self.status is None:
            raise ValueError("Provide a role and/or a status to update.")
        return self
