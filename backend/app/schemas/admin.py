"""Superadmin console schemas (T-221–T-227)."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.schemas.auth import UserOut


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class AdminCreateIn(_Base):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=255)


class AdminOut(_Base):
    id: uuid.UUID
    email: str  # str, not EmailStr — see UserOut note
    full_name: str
    platform_role: str
    is_active: bool
    created_at: datetime
    deactivated_at: datetime | None = None
    last_login_at: datetime | None = None


class AdminUpdateIn(_Base):
    is_active: bool


class TempPasswordOut(_Base):
    """Returned exactly once when a password is generated server-side."""

    user: AdminOut
    temp_password: str


class AdminStatsOut(_Base):
    users_total: int
    users_active: int
    organizations_total: int
    admins_total: int
    sessions_active: int
    demos_active: int
    demos_expired_unswept: int


class AdminDemoConfigOut(_Base):
    enabled: bool
    ttl_minutes: int
    max_active: int
    max_per_ip_per_hour: int
    self_signup_mode: str


class ProvisionUserIn(_Base):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=255)
    organization_id: uuid.UUID
    role: str = Field(pattern="^(owner|admin|member)$")


class ProvisionUserOut(_Base):
    user: UserOut
    temp_password: str
    membership_role: str
