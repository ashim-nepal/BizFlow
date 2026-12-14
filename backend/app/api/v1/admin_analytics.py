"""Admin analytics + export API (T-270, T-271; tiers T-272).

``GET /admin/analytics`` feeds the graphical dashboard; ``GET /admin/export``
streams the same underlying data in CSV / JSON / XLSX / PDF.  Both are
platform-admin tier (admin + superadmin).  Exports are rate-limited and
audited, and every export uses the same row builders as the dashboard so
the file and the screen can never disagree.
"""

import logging

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import actor_org_ids, require_platform_admin
from app.core.database import get_db
from app.core.errors import ForbiddenError
from app.core.rate_limit import limiter
from app.models import User
from app.schemas.admin_analytics import AdminAnalyticsOut
from app.services.analytics import build_analytics
from app.services.audit import write_audit
from app.services.export import ExportFormat, ExportResource, build_export

logger = logging.getLogger("bizflow.admin.analytics")

router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_platform_admin)],
)


@router.get(
    "/analytics",
    response_model=AdminAnalyticsOut,
    summary="Dashboard KPIs, timeseries and breakdowns",
)
def admin_analytics(
    days: int = Query(default=30, ge=7, le=90),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
) -> AdminAnalyticsOut:
    # Tenant rule (T-275): platform-wide analytics are superadmin-only;
    # platform admins get their selected workspace's dashboard instead.
    if actor.platform_role != "superadmin":
        raise ForbiddenError(
            "INSUFFICIENT_ROLE",
            "Platform analytics are available to superadmins. Use your workspace dashboard instead.",
        )
    return build_analytics(db, days)


@router.get("/export", summary="Download platform data as CSV/JSON/XLSX/PDF")
@limiter.limit("30/minute")
def admin_export(
    request: Request,
    resource: ExportResource = Query(default="users"),
    format: ExportFormat = Query(default="csv"),
    q: str | None = Query(default=None, max_length=100),
    platform_role: str | None = Query(default=None, pattern="^(superadmin|admin|user)$"),
    is_demo: bool | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    action: str | None = Query(default=None, max_length=64),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
) -> Response:
    # Tenant scope (T-275): platform admins export only their own
    # workspaces' rows; platform-wide stats/analytics exports are denied.
    org_ids = actor_org_ids(db, actor)
    if org_ids is not None and resource in ("stats", "analytics"):
        raise ForbiddenError(
            "INSUFFICIENT_ROLE",
            "Platform-wide exports are available to superadmins only.",
        )
    export = build_export(
        resource,
        format,
        db,
        days=days,
        q=q,
        platform_role=platform_role,
        is_demo=is_demo,
        is_active=is_active,
        action=action,
        org_ids=sorted(org_ids) if org_ids is not None else None,
        actor_user_id=actor.id,
    )

    write_audit(
        db,
        action="ADMIN_DATA_EXPORTED",
        actor_user_id=actor.id,
        target_type="export",
        metadata={
            "resource": resource,
            "format": format,
            "days": days,
            "filters": {
                "q": q,
                "platform_role": platform_role,
                "is_demo": is_demo,
                "is_active": is_active,
                "action": action,
            },
        },
    )
    db.commit()
    logger.info(
        "Data exported resource=%s format=%s bytes=%s by %s",
        resource,
        format,
        len(export.content),
        actor.email,
    )
    return Response(
        content=export.content,
        media_type=export.media_type,
        status_code=status.HTTP_200_OK,
        headers={
            "Content-Disposition": f'attachment; filename="{export.filename}"',
            "X-Export-Resource": resource,
            "X-Export-Format": format,
            "X-Export-Rows": str(export.row_count),
        },
    )
