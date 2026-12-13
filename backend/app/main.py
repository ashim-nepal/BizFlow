"""BizFlow API application factory (T-200).

Wires: request logging → CSRF → CORS (outermost), standard error
handlers (T-201), rate limiting (T-209), the /api/v1 routers, and the
demo-account background sweeper (T-234).
"""

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.csrf import CSRFMiddleware
from app.core.database import SessionLocal, engine
from app.core.errors import register_exception_handlers
from app.core.logging import REQUEST_ID_HEADER, RequestLoggingMiddleware, configure_logging
from app.core.rate_limit import limiter
from app.modules.demo.service import purge_expired

logger = logging.getLogger("bizflow.demo")

# T-234: sweeper interval — one set-based batch per 10 minutes (usually 0 rows).
_DEMO_SWEEP_INTERVAL_SECONDS = 600


async def _demo_sweeper() -> None:
    """Delete expired demo accounts every 10 minutes (layer 2 of 3).

    Runs regardless of the demo flag so demos created before a flag-off
    still get swept (DEMO_ACCOUNTS.md §11: demos do not survive flag OFF).
    """
    while True:
        await asyncio.sleep(_DEMO_SWEEP_INTERVAL_SECONDS)
        try:
            def _sweep() -> int:
                with SessionLocal() as db:
                    purged = purge_expired(db)
                    db.commit()
                    return purged

            purged = await asyncio.to_thread(_sweep)
            if purged:
                logger.info("Demo sweeper removed %d expired demo account(s)", purged)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Demo sweeper run failed")


@asynccontextmanager
async def lifespan(_: FastAPI):
    configure_logging(settings.debug)
    sweeper = asyncio.create_task(_demo_sweeper())
    try:
        yield
    finally:
        sweeper.cancel()
        with suppress(asyncio.CancelledError):
            await sweeper


app = FastAPI(
    title=settings.app_name,
    description="Secure business management platform",
    version=settings.app_version,
    debug=settings.debug,
    lifespan=lifespan,
)

# Rate-limit state (slowapi reads app.state.limiter from route decorators).
app.state.limiter = limiter

# Order matters: last added runs first (outermost).
#   1. request-id + access logs (innermost of the three)
#   2. CSRF validation for state-changing /api/v1 requests
#   3. CORS (outermost so preflight is answered before anything else)
app.add_middleware(RequestLoggingMiddleware)
app.add_middleware(CSRFMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[REQUEST_ID_HEADER],
)

register_exception_handlers(app)

app.include_router(api_router)


@app.get("/")
def root():
    return {
        "message": f"Welcome to {settings.app_name} API",
        "status": "running",
        "environment": settings.app_env,
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": settings.app_name,
        "version": settings.app_version,
    }


@app.get("/health/db")
def database_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "status": "healthy",
            "database": "connected",
        }

    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Database connection unavailable",
        )
