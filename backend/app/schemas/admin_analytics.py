"""Superadmin analytics & export schemas (T-270, T-271)."""

import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class AdminKpiOut(_Base):
    key: str
    label: str
    value: int
    previous: int
    delta_pct: float | None = None
    hint: str | None = None


class AdminTimeseriesPointOut(_Base):
    date: date
    new_users: int = 0
    new_orgs: int = 0
    new_sessions: int = 0
    new_demos: int = 0


class AdminBreakdownItemOut(_Base):
    label: str
    value: int
    pct: float


class AdminActivityItemOut(_Base):
    id: uuid.UUID
    action: str
    actor_email: str | None = None
    actor_name: str | None = None
    target_type: str | None = None
    created_at: datetime
    summary: str | None = None


class AdminAnalyticsOut(_Base):
    generated_at: datetime
    period_days: int = Field(ge=7, le=90)
    kpis: list[AdminKpiOut]
    timeseries: list[AdminTimeseriesPointOut]
    users_by_role: list[AdminBreakdownItemOut]
    users_by_status: list[AdminBreakdownItemOut]
    orgs_by_type: list[AdminBreakdownItemOut]
    membership_roles: list[AdminBreakdownItemOut]
    top_actions: list[AdminBreakdownItemOut]
    recent_activity: list[AdminActivityItemOut]
    demo: AdminBreakdownItemOut | None = None
