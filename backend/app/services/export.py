"""Multi-format platform data export (T-271).

One row-set builder per resource plus one serializer per format, so
adding a format is a single new function and adding a resource is a
single new builder.  Exports are superadmin-only, rate-limited, audited,
and bounded (``MAX_ROWS``) so a runaway filter can't melt the box.

Filters mirror the list endpoints exactly: whatever you see in the
console is what lands in the file.
"""

import csv
import io
import json
import re
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Callable, Literal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import AuditLog, Membership, Organization, User, UserSession
from app.models.base import utcnow
from app.services.analytics import build_kpis, build_timeseries

ExportResource = Literal[
    "users", "organizations", "activity", "stats", "analytics"
]
ExportFormat = Literal["csv", "json", "xlsx", "pdf"]

MAX_ROWS = 50_000

EXPORT_RESOURCES: tuple[ExportResource, ...] = (
    "users",
    "organizations",
    "activity",
    "stats",
    "analytics",
)
EXPORT_FORMATS: tuple[ExportFormat, ...] = ("csv", "json", "xlsx", "pdf")

_MEDIA_TYPES: dict[ExportFormat, str] = {
    "csv": "text/csv; charset=utf-8",
    "json": "application/json; charset=utf-8",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf",
}

_EXTENSIONS: dict[ExportFormat, str] = {
    "csv": "csv",
    "json": "json",
    "xlsx": "xlsx",
    "pdf": "pdf",
}

_TITLES: dict[ExportResource, str] = {
    "users": "Platform users",
    "organizations": "Workspaces",
    "activity": "Audit activity",
    "stats": "Platform stats",
    "analytics": "Analytics timeseries",
}


@dataclass
class ExportFile:
    content: bytes
    media_type: str
    filename: str
    row_count: int


@dataclass
class ExportTable:
    headers: list[str]
    rows: list[list[Any]]
    title: str
    subtitle: str


def _iso(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return "; ".join(str(item) for item in value)
    return value


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "export"


# --------------------------------------------------------------------------
# Row builders (filters mirror the list endpoints)
# --------------------------------------------------------------------------


def _build_users(
    db: Session,
    *,
    q: str | None = None,
    platform_role: str | None = None,
    is_demo: bool | None = None,
    is_active: bool | None = None,
    org_ids: Any = None,
) -> ExportTable:
    conditions = []
    # Tenant scope (T-275): platform admins export only their own users.
    if org_ids is not None:
        conditions.append(
            User.id.in_(
                select(Membership.user_id).where(
                    Membership.organization_id.in_(org_ids),
                    Membership.status == "active",
                )
            )
        )
    if q and q.strip():
        needle = f"%{q.strip()}%"
        conditions.append(or_(User.email.ilike(needle), User.full_name.ilike(needle)))
    if platform_role is not None:
        conditions.append(User.platform_role == platform_role)
    if is_demo is not None:
        conditions.append(User.is_demo.is_(is_demo))
    if is_active is not None:
        conditions.append(User.is_active.is_(is_active))

    users = (
        db.execute(
            select(User)
            .where(*conditions)
            .order_by(User.created_at.desc())
            .limit(MAX_ROWS)
        )
        .scalars()
        .all()
    )
    ids = [user.id for user in users]

    memberships: dict[Any, list[str]] = {}
    if ids:
        rows = db.execute(
            select(Membership, Organization)
            .join(Organization, Organization.id == Membership.organization_id)
            .where(Membership.user_id.in_(ids))
            .order_by(Membership.created_at.asc())
        ).all()
        for membership, org in rows:
            memberships.setdefault(membership.user_id, []).append(
                f"{org.name} ({membership.role})"
            )

    last_logins: dict[Any, Any] = {}
    if ids:
        rows = db.execute(
            select(UserSession.user_id, func.max(UserSession.created_at))
            .where(UserSession.user_id.in_(ids))
            .group_by(UserSession.user_id)
        ).all()
        last_logins = {user_id: last for user_id, last in rows}

    headers = [
        "Email",
        "Full name",
        "Platform role",
        "Status",
        "Type",
        "Demo expires",
        "Created",
        "Last login",
        "Deactivated",
        "Workspaces",
    ]
    rows = [
        [
            user.email,
            user.full_name,
            user.platform_role,
            "Active" if user.is_active else "Inactive",
            ("Demo " + str(user.demo_type)) if user.is_demo else "Permanent",
            user.expires_at,
            user.created_at,
            last_logins.get(user.id),
            user.deactivated_at,
            memberships.get(user.id, []),
        ]
        for user in users
    ]
    return ExportTable(
        headers=headers,
        rows=rows,
        title=_TITLES["users"],
        subtitle=f"{len(rows)} user(s) matching the current filters",
    )


def _build_organizations(db: Session, *, q: str | None = None, org_ids: Any = None) -> ExportTable:
    conditions = []
    # Tenant scope (T-275): platform admins export only their workspaces.
    if org_ids is not None:
        conditions.append(Organization.id.in_(org_ids) if org_ids else Organization.id.is_(None))
    if q and q.strip():
        needle = f"%{q.strip()}%"
        conditions.append(
            or_(Organization.name.ilike(needle), Organization.slug.ilike(needle))
        )
    orgs = (
        db.execute(
            select(Organization)
            .where(*conditions)
            .order_by(Organization.created_at.desc())
            .limit(MAX_ROWS)
        )
        .scalars()
        .all()
    )
    ids = [org.id for org in orgs]
    counts: dict[Any, int] = {}
    if ids:
        rows = db.execute(
            select(Membership.organization_id, func.count())
            .where(Membership.organization_id.in_(ids))
            .group_by(Membership.organization_id)
        ).all()
        counts = {org_id: int(count) for org_id, count in rows}

    headers = [
        "Name",
        "Slug",
        "Type",
        "Status",
        "Members",
        "Created",
        "Archived",
    ]
    rows = [
        [
            org.name,
            org.slug,
            "Demo" if org.is_demo else "Permanent",
            "Archived" if org.archived_at else "Active",
            counts.get(org.id, 0),
            org.created_at,
            org.archived_at,
        ]
        for org in orgs
    ]
    return ExportTable(
        headers=headers,
        rows=rows,
        title=_TITLES["organizations"],
        subtitle=f"{len(rows)} workspace(s) matching the current filters",
    )


def _build_activity(
    db: Session, *, days: int = 30, action: str | None = None,
    org_ids: Any = None, actor_user_id: Any = None,
) -> ExportTable:
    from datetime import timedelta

    start = utcnow() - timedelta(days=days)
    conditions = [AuditLog.created_at >= start]
    # Tenant scope (T-275): own-workspace activity + the exporter's own.
    if org_ids is not None:
        if org_ids:
            conditions.append(
                or_(
                    AuditLog.organization_id.in_(org_ids),
                    AuditLog.actor_user_id == actor_user_id,
                )
            )
        elif actor_user_id is not None:
            conditions.append(AuditLog.actor_user_id == actor_user_id)
    if action and action.strip():
        conditions.append(AuditLog.action == action.strip())
    logs = (
        db.execute(
            select(AuditLog, User.email)
            .join(User, User.id == AuditLog.actor_user_id, isouter=True)
            .where(*conditions)
            .order_by(AuditLog.created_at.desc())
            .limit(MAX_ROWS)
        ).all()
    )
    headers = ["When (UTC)", "Action", "Actor", "Target type", "Target id", "Details"]
    rows = [
        [
            log.created_at,
            log.action,
            email or "system",
            log.target_type or "",
            str(log.target_id) if log.target_id else "",
            ", ".join(f"{k}={v}" for k, v in (log.event_metadata or {}).items()),
        ]
        for log, email in logs
    ]
    return ExportTable(
        headers=headers,
        rows=rows,
        title=_TITLES["activity"],
        subtitle=f"Last {days} days" + (f", action = {action}" if action else ""),
    )


def _build_stats(db: Session, *, days: int = 30) -> ExportTable:
    kpis = build_kpis(db, days)
    headers = ["Metric", "Value", "Previous period", "Change %", "Note"]
    rows = [
        [kpi.label, kpi.value, kpi.previous, kpi.delta_pct, kpi.hint or ""]
        for kpi in kpis
    ]
    return ExportTable(
        headers=headers,
        rows=rows,
        title=_TITLES["stats"],
        subtitle=f"Rolling {days}-day window",
    )


def _build_analytics(db: Session, *, days: int = 30) -> ExportTable:
    points = build_timeseries(db, days)
    headers = ["Date", "New users", "New workspaces", "Sign-ins", "New demos"]
    rows = [
        [point.date, point.new_users, point.new_orgs, point.new_sessions, point.new_demos]
        for point in points
    ]
    return ExportTable(
        headers=headers,
        rows=rows,
        title=_TITLES["analytics"],
        subtitle=f"Daily totals, last {days} days",
    )


_BUILDERS: dict[
    ExportResource, Callable[..., ExportTable]
] = {
    "users": _build_users,
    "organizations": _build_organizations,
    "activity": _build_activity,
    "stats": _build_stats,
    "analytics": _build_analytics,
}


def build_table(resource: ExportResource, db: Session, **filters: Any) -> ExportTable:
    builder = _BUILDERS[resource]
    code = builder.__code__
    # Positional names (excluding `db`) + keyword-only names = filter names.
    accepted = set(
        code.co_varnames[1 : code.co_argcount]
        + code.co_varnames[code.co_argcount : code.co_argcount + code.co_kwonlyargcount]
    )
    kwargs = {k: v for k, v in filters.items() if k in accepted and v is not None}
    return builder(db, **kwargs)


# --------------------------------------------------------------------------
# Serializers
# --------------------------------------------------------------------------


def to_csv(table: ExportTable) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(table.headers)
    for row in table.rows:
        writer.writerow([_iso(cell) for cell in row])
    # UTF-8 BOM so Excel opens accented characters correctly.
    return ("\ufeff" + buffer.getvalue()).encode("utf-8")


def to_json(table: ExportTable, *, resource: ExportResource, days: int | None = None) -> bytes:
    payload = {
        "resource": resource,
        "title": table.title,
        "subtitle": table.subtitle,
        "generated_at": utcnow().isoformat(),
        "row_count": len(table.rows),
        "period_days": days,
        "columns": table.headers,
        "rows": [
            {header: _iso(cell) for header, cell in zip(table.headers, row)}
            for row in table.rows
        ],
    }
    return json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")


def to_xlsx(table: ExportTable) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = table.title[:31] or "Export"

    header_fill = PatternFill("solid", fgColor="1D4ED8")
    header_font = Font(bold=True, color="FFFFFF")
    for column, header in enumerate(table.headers, start=1):
        cell = sheet.cell(row=1, column=column, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="left", vertical="center")

    for row_index, row in enumerate(table.rows, start=2):
        for column, value in enumerate(row, start=1):
            cell = sheet.cell(row=row_index, column=column)
            if isinstance(value, datetime):
                cell.value = value.replace(tzinfo=None)
                cell.number_format = "yyyy-mm-dd hh:mm"
            elif isinstance(value, date):
                cell.value = value
                cell.number_format = "yyyy-mm-dd"
            else:
                cell.value = _iso(value)

    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    for column, header in enumerate(table.headers, start=1):
        longest = max(
            [len(str(header))]
            + [
                len(str(_iso(row[column - 1])))
                for row in table.rows[:500]
                if column - 1 < len(row)
            ]
        )
        sheet.column_dimensions[get_column_letter(column)].width = min(
            max(longest + 2, 10), 48
        )

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def to_pdf(table: ExportTable) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        Paragraph,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    buffer = io.BytesIO()
    document = SimpleDocTemplate(
        buffer,
        pagesize=landscape(A4),
        leftMargin=12 * mm,
        rightMargin=12 * mm,
        topMargin=14 * mm,
        bottomMargin=12 * mm,
        title=table.title,
    )
    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle(
        "cell", parent=styles["Normal"], fontSize=7.5, leading=9.5
    )
    header_style = ParagraphStyle(
        "header",
        parent=styles["Normal"],
        fontSize=7.5,
        leading=9.5,
        fontName="Helvetica-Bold",
        textColor=colors.white,
    )

    def render(value: Any) -> Paragraph:
        return Paragraph(str(_iso(value)) or "", cell_style)

    story = [
        Paragraph(table.title, styles["Heading2"]),
        Paragraph(
            f"{table.subtitle} · generated {utcnow().strftime('%Y-%m-%d %H:%M UTC')}",
            styles["Normal"],
        ),
        Spacer(1, 6),
    ]

    limit = 500
    body = table.rows[:limit]
    data = [
        [Paragraph(header, header_style) for header in table.headers],
        *[ [render(cell) for cell in row] for row in body ],
    ]
    if len(table.rows) > limit:
        data.append(
            [
                Paragraph(
                    f"… {len(table.rows) - limit} more row(s) omitted — "
                    "use CSV/XLSX for the full export.",
                    cell_style,
                )
            ]
            + [""] * (len(table.headers) - 1)
        )

    page_width = landscape(A4)[0] - 24 * mm
    weights = [
        max(len(header), *(len(str(_iso(row[i]))) for row in body)) if body else len(header)
        for i, header in enumerate(table.headers)
    ]
    total = sum(weights) or 1
    col_widths = [page_width * weight / total for weight in weights]

    table_obj = Table(data, colWidths=col_widths, repeatRows=1)
    table_obj.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1D4ED8")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                (
                    "ROWBACKGROUNDS",
                    (0, 1),
                    (-1, -1),
                    [colors.white, colors.HexColor("#F8FAFC")],
                ),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(table_obj)
    document.build(story)
    return buffer.getvalue()


# --------------------------------------------------------------------------
# Entry point
# --------------------------------------------------------------------------


def build_export(
    resource: ExportResource,
    fmt: ExportFormat,
    db: Session,
    *,
    days: int | None = None,
    **filters: Any,
) -> ExportFile:
    table = build_table(resource, db, days=days, **filters)

    if fmt == "csv":
        content = to_csv(table)
    elif fmt == "json":
        content = to_json(table, resource=resource, days=days)
    elif fmt == "xlsx":
        content = to_xlsx(table)
    else:
        content = to_pdf(table)

    stamp = utcnow().strftime("%Y%m%d")
    filename = f"bizflow-{_slug(resource)}-{stamp}.{_EXTENSIONS[fmt]}"
    return ExportFile(
        content=content,
        media_type=_MEDIA_TYPES[fmt],
        filename=filename,
        row_count=len(table.rows),
    )
