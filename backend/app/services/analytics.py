"""Superadmin analytics aggregation (T-270).

Single source of truth for every number the admin dashboard shows and
every row the admin export downloads: the endpoint and the export
builders call the same functions, so the UI and the file can never
drift apart.

Periods are whole UTC calendar days.  The current period is the last
``days`` days including today; the previous period is the ``days`` days
immediately before it, used for the delta columns.
"""

from datetime import datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AuditLog, Membership, Organization, User, UserSession
from app.models.base import utcnow
from app.modules.demo.service import get_effective_settings
from app.schemas.admin_analytics import (
    AdminActivityItemOut,
    AdminAnalyticsOut,
    AdminBreakdownItemOut,
    AdminKpiOut,
    AdminTimeseriesPointOut,
)

_ADMIN_ROLES = ("superadmin", "admin")


def period_bounds(days: int) -> tuple[datetime, datetime]:
    """(current_start, previous_start) as UTC midnights."""
    today = utcnow().date()
    current_start = datetime.combine(
        today - timedelta(days=days - 1), time.min, tzinfo=timezone.utc
    )
    previous_start = datetime.combine(
        today - timedelta(days=2 * days - 1), time.min, tzinfo=timezone.utc
    )
    return current_start, previous_start


def _count(db: Session, *conditions) -> int:
    return int(db.execute(select(func.count()).select_from(User).where(*conditions)).scalar_one())


def _delta(current: int, previous: int) -> float | None:
    if previous == 0:
        return None
    return round((current - previous) / previous * 100, 1)


def build_kpis(db: Session, days: int) -> list[AdminKpiOut]:
    now = utcnow()
    current_start, previous_start = period_bounds(days)

    def window(table, column, *extra):
        current = int(
            db.execute(
                select(func.count()).select_from(table).where(column >= current_start, *extra)
            ).scalar_one())
        previous = int(
            db.execute(
                select(func.count())
                .select_from(table)
                .where(column >= previous_start, column < current_start, *extra)
            ).scalar_one())
        return current, previous

    users_total = _count(db)
    users_active = _count(db, User.is_active.is_(True))
    orgs_total = int(db.execute(select(func.count()).select_from(Organization)).scalar_one())
    orgs_demo = int(
        db.execute(
            select(func.count()).select_from(Organization).where(Organization.is_demo.is_(True))
        ).scalar_one())
    admins_total = int(
        db.execute(
            select(func.count()).select_from(User).where(User.platform_role.in_(_ADMIN_ROLES))
        ).scalar_one())
    sessions_active = int(
        db.execute(
            select(func.count())
            .select_from(UserSession)
            .where(UserSession.revoked_at.is_(None), UserSession.expires_at > now)
        ).scalar_one())
    effective = get_effective_settings(db)
    demos_active = _count(db, User.is_demo.is_(True), User.expires_at > now)
    audit_current, audit_previous = window(AuditLog, AuditLog.created_at)
    new_users_current, new_users_previous = window(User, User.created_at)
    new_orgs_current, new_orgs_previous = window(Organization, Organization.created_at)
    new_sessions_current, new_sessions_previous = window(
        UserSession, UserSession.created_at)
    new_demos_current, new_demos_previous = window(
        User, User.created_at, User.is_demo.is_(True))

    return [
        AdminKpiOut(
            key="users_total",
            label="Total users",
            value=users_total,
            previous=users_total,
            delta_pct=None,
            hint=f"{users_active} active",
        ),
        AdminKpiOut(
            key="new_users",
            label="New users",
            value=new_users_current,
            previous=new_users_previous,
            delta_pct=_delta(new_users_current, new_users_previous),
            hint=f"last {days} days",
        ),
        AdminKpiOut(
            key="orgs_total",
            label="Workspaces",
            value=orgs_total,
            previous=orgs_total,
            delta_pct=None,
            hint=f"{orgs_demo} demo",
        ),
        AdminKpiOut(
            key="new_orgs",
            label="New workspaces",
            value=new_orgs_current,
            previous=new_orgs_previous,
            delta_pct=_delta(new_orgs_current, new_orgs_previous),
            hint=f"last {days} days",
        ),
        AdminKpiOut(
            key="sessions_active",
            label="Live sessions",
            value=sessions_active,
            previous=sessions_active,
            delta_pct=None,
            hint="unexpired, not revoked",
        ),
        AdminKpiOut(
            key="new_sessions",
            label="Sign-ins",
            value=new_sessions_current,
            previous=new_sessions_previous,
            delta_pct=_delta(new_sessions_current, new_sessions_previous),
            hint=f"last {days} days",
        ),
        AdminKpiOut(
            key="demos_active",
            label="Active demos",
            value=demos_active,
            previous=demos_active,
            delta_pct=None,
            hint=f"cap {effective['max_active']}",
        ),
        AdminKpiOut(
            key="audit_events",
            label="Audit events",
            value=audit_current,
            previous=audit_previous,
            delta_pct=_delta(audit_current, audit_previous),
            hint=f"last {days} days",
        ),
        AdminKpiOut(
            key="admins_total",
            label="Platform admins",
            value=admins_total,
            previous=admins_total,
            delta_pct=None,
            hint="superadmin + admin",
        ),
    ]


def _daily_counts(db: Session, table, column, start: datetime, end: datetime, *extra) -> dict:
    rows = db.execute(
        select(func.date_trunc("day", column).label("bucket"), func.count())
        .select_from(table)
        .where(column >= start, column < end, *extra)
        .group_by("bucket")
    ).all()
    return {bucket.date(): int(count) for bucket, count in rows}


def build_timeseries(db: Session, days: int) -> list[AdminTimeseriesPointOut]:
    current_start, previous_start = period_bounds(days)
    today = utcnow().date()
    end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=timezone.utc)

    users = _daily_counts(db, User, User.created_at, current_start, end)
    orgs = _daily_counts(db, Organization, Organization.created_at, current_start, end)
    sessions = _daily_counts(db, UserSession, UserSession.created_at, current_start, end)
    demos = _daily_counts(
        db, User, User.created_at, current_start, end, User.is_demo.is_(True))

    points: list[AdminTimeseriesPointOut] = []
    for offset in range(days):
        day = (current_start + timedelta(days=offset)).date()
        points.append(
            AdminTimeseriesPointOut(
                date=day,
                new_users=users.get(day, 0),
                new_orgs=orgs.get(day, 0),
                new_sessions=sessions.get(day, 0),
                new_demos=demos.get(day, 0),
            )
        )
    return points


def _breakdown(pairs: list[tuple[str, int]]) -> list[AdminBreakdownItemOut]:
    total = sum(value for _, value in pairs) or 1
    return [
        AdminBreakdownItemOut(
            label=label, value=value, pct=round(value / total * 100, 1)
        )
        for label, value in pairs
    ]


def _summarize(metadata: dict | None, limit: int = 140) -> str | None:
    if not metadata:
        return None
    parts = [f"{key}={value}" for key, value in list(metadata.items())[:4]]
    text = ", ".join(parts)
    return text if len(text) <= limit else text[: limit - 1] + "…"


def build_breakdowns(db: Session) -> dict:
    role_rows = db.execute(
        select(User.platform_role, func.count()).group_by(User.platform_role)
    ).all()
    role_order = {"superadmin": 0, "admin": 1, "user": 2}
    users_by_role = _breakdown(
        sorted(((str(role), int(count)) for role, count in role_rows),
               key=lambda item: role_order.get(item[0], 99)))

    active = _count(db, User.is_active.is_(True))
    total_users = _count(db) or 1
    users_by_status = _breakdown([("Active", active), ("Inactive", total_users - active)])

    org_demo = int(
        db.execute(
            select(func.count()).select_from(Organization).where(Organization.is_demo.is_(True))
        ).scalar_one())
    org_total = int(db.execute(select(func.count()).select_from(Organization)).scalar_one()) or 1
    orgs_by_type = _breakdown([("Permanent", org_total - org_demo), ("Demo", org_demo)])

    membership_rows = db.execute(
        select(Membership.role, func.count()).group_by(Membership.role)
    ).all()
    role_labels = {"owner": "Owner", "admin": "Admin", "member": "Member"}
    membership_roles = _breakdown(
        sorted(
            ((role_labels.get(str(role), str(role)), int(count))
             for role, count in membership_rows),
            key=lambda item: ["Owner", "Admin", "Member"].index(item[0])
            if item[0] in ("Owner", "Admin", "Member") else 99,
        ))
    return {
        "users_by_role": users_by_role,
        "users_by_status": users_by_status,
        "orgs_by_type": orgs_by_type,
        "membership_roles": membership_roles,
    }


def build_top_actions(db: Session, days: int) -> list[AdminBreakdownItemOut]:
    current_start, _ = period_bounds(days)
    rows = db.execute(
        select(AuditLog.action, func.count())
        .where(AuditLog.created_at >= current_start)
        .group_by(AuditLog.action)
        .order_by(func.count().desc())
        .limit(8)
    ).all()
    return _breakdown([(str(action), int(count)) for action, count in rows])


def build_recent_activity(db: Session, limit: int = 15) -> list[AdminActivityItemOut]:
    rows = db.execute(
        select(AuditLog, User.email, User.full_name)
        .join(User, User.id == AuditLog.actor_user_id, isouter=True)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    ).all()
    return [
        AdminActivityItemOut(
            id=log.id,
            action=log.action,
            actor_email=email,
            actor_name=full_name,
            target_type=log.target_type,
            created_at=log.created_at,
            summary=_summarize(log.event_metadata),
        )
        for log, email, full_name in rows
    ]


def build_demo_breakdown(db: Session) -> AdminBreakdownItemOut:
    now = utcnow()
    active = _count(db, User.is_demo.is_(True), User.expires_at > now)
    cap = get_effective_settings(db)["max_active"] or 1
    # `value` = live demos in use; `pct` = share of the configured cap.
    return AdminBreakdownItemOut(
        label="Demo capacity",
        value=active,
        pct=round(min(active / cap * 100, 100.0), 1),
    )


def build_analytics(db: Session, days: int = 30) -> AdminAnalyticsOut:
    breakdowns = build_breakdowns(db)
    return AdminAnalyticsOut(
        generated_at=utcnow(),
        period_days=days,
        kpis=build_kpis(db, days),
        timeseries=build_timeseries(db, days),
        users_by_role=breakdowns["users_by_role"],
        users_by_status=breakdowns["users_by_status"],
        orgs_by_type=breakdowns["orgs_by_type"],
        membership_roles=breakdowns["membership_roles"],
        top_actions=build_top_actions(db, days),
        recent_activity=build_recent_activity(db),
        demo=build_demo_breakdown(db),
    )
