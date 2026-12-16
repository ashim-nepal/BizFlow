"""Superadmin console schemas (T-221–T-227, T-228–T-229)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator

from app.schemas.auth import UserOut

PlatformRole = Literal["superadmin", "admin", "user"]
MembershipRole = Literal["owner", "admin", "member"]


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys (mass-assignment guard, T-260).
    model_config = ConfigDict(extra="forbid")


# --------------------------------------------------------------------------
# Admins (existing T-221 – T-224 contract)
# --------------------------------------------------------------------------


class AdminCreateIn(_In):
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


class AdminUpdateIn(_In):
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


class ProvisionUserIn(_In):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=255)
    organization_id: uuid.UUID
    role: MembershipRole


class ProvisionUserOut(_Base):
    user: UserOut
    temp_password: str
    membership_role: str


# --------------------------------------------------------------------------
# Full user directory (T-228)
# --------------------------------------------------------------------------


class AdminMembershipOut(_Base):
    organization_id: uuid.UUID
    organization_name: str
    organization_slug: str
    role: str
    status: str


class AdminUserOut(_Base):
    id: uuid.UUID
    email: str
    full_name: str
    platform_role: str
    is_active: bool
    is_demo: bool
    demo_type: str | None = None
    expires_at: datetime | None = None
    created_at: datetime
    deactivated_at: datetime | None = None
    last_login_at: datetime | None = None
    memberships: list[AdminMembershipOut] = Field(default_factory=list)


class AdminUserListOut(_Base):
    items: list[AdminUserOut]
    total: int
    page: int
    page_size: int


class AdminUserDetailOut(AdminUserOut):
    active_sessions: int = 0


class AdminUserCreateIn(_In):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=255)
    platform_role: PlatformRole = "user"
    password: str | None = Field(default=None, min_length=8, max_length=128)
    organization_id: uuid.UUID | None = None
    membership_role: MembershipRole = "member"


class AdminUserCreatedOut(_Base):
    user: AdminUserOut
    temp_password: str | None = None
    generated_password: bool = False
    membership_role: str | None = None


class AdminUserUpdateIn(_In):
    full_name: str | None = Field(default=None, min_length=2, max_length=255)
    platform_role: PlatformRole | None = None
    is_active: bool | None = None
    extend_demo_minutes: int | None = Field(default=None, ge=1, le=1440)

    @model_validator(mode="after")
    def _require_change(self) -> "AdminUserUpdateIn":
        if (
            self.full_name is None
            and self.platform_role is None
            and self.is_active is None
            and self.extend_demo_minutes is None
        ):
            raise ValueError("Provide at least one field to update.")
        return self


class AdminPasswordResetOut(_Base):
    user: AdminUserOut
    temp_password: str
    self_reset: bool = False


class RevokeSessionsOut(_Base):
    revoked: int


# --------------------------------------------------------------------------
# Organizations directory (T-229)
# --------------------------------------------------------------------------


class AdminOrgOut(_Base):
    id: uuid.UUID
    name: str
    slug: str
    is_demo: bool
    member_count: int = 0
    created_at: datetime
    archived_at: datetime | None = None
    # Directory enrichment (T-273): who created it, who owns it, tenant size.
    created_by_id: uuid.UUID | None = None
    created_by_email: str | None = None
    created_by_name: str | None = None
    owner_email: str | None = None
    project_count: int = 0
    customer_count: int = 0
    invoice_count: int = 0
    task_count: int = 0


class AdminOrgListOut(_Base):
    items: list[AdminOrgOut]
    total: int
    page: int
    page_size: int


class AdminOrgMemberOut(_Base):
    user_id: uuid.UUID
    email: str
    full_name: str
    platform_role: str
    role: str
    status: str
    created_at: datetime


class AdminActivityEntryOut(_Base):
    id: uuid.UUID
    action: str
    actor_user_id: uuid.UUID | None = None
    actor_email: str | None = None
    actor_name: str | None = None
    organization_id: uuid.UUID | None = None
    organization_name: str | None = None
    target_type: str | None = None
    target_id: uuid.UUID | None = None
    created_at: datetime
    metadata: dict | None = None


class AdminActivityListOut(_Base):
    items: list[AdminActivityEntryOut]
    total: int
    page: int
    page_size: int


class AdminOrgDetailOut(AdminOrgOut):
    members: list[AdminOrgMemberOut] = Field(default_factory=list)
    recent_activity: list[AdminActivityEntryOut] = Field(default_factory=list)


# --------------------------------------------------------------------------
# Runtime demo controls (T-238)
# --------------------------------------------------------------------------


class AdminDemoConfigUpdateIn(_In):
    ttl_minutes: int | None = Field(default=None, ge=30, le=120)
    max_active: int | None = Field(default=None, ge=1, le=1000)
    apply_to_active: bool = False

    @model_validator(mode="after")
    def _require_change(self) -> "AdminDemoConfigUpdateIn":
        if self.ttl_minutes is None and self.max_active is None:
            raise ValueError("Provide a TTL and/or a concurrency cap to update.")
        return self


class AdminDemoPurgeOut(_Base):
    purged: int


# --------------------------------------------------------------------------
# Superadmin self-service password change (T-239)
# --------------------------------------------------------------------------


class SuperadminPasswordChangeIn(_In):
    """Deliberate high-friction change: old password twice, new password thrice."""

    current_password: str = Field(min_length=1, max_length=128)
    current_password_confirm: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    new_password_confirm: str = Field(min_length=8, max_length=128)
    new_password_confirm_2: str = Field(min_length=8, max_length=128)

    @model_validator(mode="after")
    def _check_confirmations(self) -> "SuperadminPasswordChangeIn":
        if self.current_password != self.current_password_confirm:
            raise ValueError("The two current-password entries do not match.")
        if not (
            self.new_password
            == self.new_password_confirm
            == self.new_password_confirm_2
        ):
            raise ValueError("The three new-password entries do not match.")
        if self.new_password == self.current_password:
            raise ValueError("The new password must differ from the current password.")
        return self
