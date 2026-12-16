"""Privacy API schemas — data export + account deletion (T-257/T-258)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys — mass-assignment guard (T-260).
    model_config = ConfigDict(extra="forbid")


class ExportJobOut(_Base):
    id: uuid.UUID
    scope: str
    status: str
    organization_id: uuid.UUID | None = None
    created_at: datetime
    expires_at: datetime | None = None
    # Only present while the file is still downloadable.
    download_url: str | None = None


class ExportListOut(_Base):
    items: list[ExportJobOut]
    total: int


class AccountDeleteIn(_In):
    confirm_email: str = Field(min_length=3, max_length=255)


class AccountDeleteOut(_Base):
    ok: bool = True
    mode: Literal["demo_purged", "account_anonymized"]
