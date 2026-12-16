"""Org-scoped activity feed schemas (T-256)."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class ActivityEntryOut(_Base):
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


class ActivityListOut(_Base):
    items: list[ActivityEntryOut]
    total: int
    page: int
    page_size: int
