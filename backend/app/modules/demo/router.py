"""Demo endpoints (T-231, T-237).

Mounted under ``/auth`` by ``api/v1/auth.py`` **only while**
``settings.demo_mode_enabled`` is true — a flag-off deployment registers
zero demo routes (``docs/DEMO_ACCOUNTS.md`` R1), so ``POST /auth/demo``
answers 404 and the login page hides its demo buttons.
"""

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import build_auth_context
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import NotFoundError
from app.core.rate_limit import limiter
from app.modules.demo.schemas import (
    DemoConfigOut,
    DemoCreateIn,
    DemoCreatedOut,
    DemoOrgOut,
)
from app.modules.demo.service import create_demo_session, get_demo_config
from app.schemas.auth import AuthContextOut, UserOut
from app.services.sessions import set_session_cookie

router = APIRouter()


@router.post(
    "/demo",
    response_model=DemoCreatedOut,
    status_code=status.HTTP_201_CREATED,
    summary="Start a demo session (flag-gated)",
)
@limiter.limit(
    f"{settings.demo_max_per_ip_per_hour}/hour",
    error_message="DEMO_RATE_LIMITED",
)
def start_demo(
    payload: DemoCreateIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> DemoCreatedOut:
    if not settings.demo_mode_enabled:
        # Belt & braces: the route is only registered while the flag is on.
        raise NotFoundError("DEMO_DISABLED", "Demo mode is not available.")

    ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    creation = create_demo_session(
        db,
        demo_type=payload.type,
        ip=ip,
        user_agent=user_agent,
    )
    db.commit()

    # Cookie Max-Age is capped to the demo TTL (never outlives the demo).
    set_session_cookie(response, creation.raw_token, max_age=creation.cookie_max_age)

    ctx = AuthContextOut.model_validate(build_auth_context(db, creation.user))
    return DemoCreatedOut(
        user=ctx.user,
        memberships=ctx.memberships,
        active_organization=ctx.active_organization,
        organization=DemoOrgOut.model_validate(creation.organization),
        expires_at=creation.expires_at,
        expires_in_seconds=creation.ttl_seconds,
    )


@router.get(
    "/demo-config",
    response_model=DemoConfigOut,
    summary="Public demo capability probe",
)
@limiter.limit("300/minute")
def demo_config(request: Request, db: Session = Depends(get_db)) -> DemoConfigOut:
    """Used by landing/login to show or hide demo CTAs and to render the
    \"all spots taken — free in ~X min\" state (cached 30 s in-process)."""
    return DemoConfigOut.model_validate(get_demo_config(db))
