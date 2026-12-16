"""Demo request/response schemas (T-230)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.auth import AuthContextOut


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys (mass-assignment guard, T-260).
    model_config = ConfigDict(extra="forbid")


class DemoCreateIn(_In):
    type: Literal["demo_admin", "demo_user"]


class DemoOrgOut(_Base):
    id: uuid.UUID
    name: str
    slug: str


class DemoCreatedOut(AuthContextOut):
    """201 body for POST /auth/demo.

    Superset of AuthContextOut (so the frontend can store it as ``me``)
    plus the fresh demo workspace and lifetime data for the countdown UI.
    """

    organization: DemoOrgOut
    expires_at: datetime
    expires_in_seconds: int


class DemoConfigOut(_Base):
    """Public-lite capability probe for landing/login CTAs (T-237)."""

    enabled: bool
    ttl_minutes: int
    max_active: int
    slots_free: bool
    retry_after_seconds: int | None = None
