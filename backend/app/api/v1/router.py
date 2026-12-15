"""v1 API router – every domain router mounts under /api/v1."""

from fastapi import APIRouter

from app.api.v1 import (
    admin,
    admin_analytics,
    admin_management,
    auth,
    billing,
    dashboard,
    organizations,
    workflow,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(admin.router)
api_router.include_router(admin_analytics.router)
api_router.include_router(admin_management.router)
api_router.include_router(dashboard.router)
api_router.include_router(organizations.router)
api_router.include_router(workflow.router)
api_router.include_router(billing.router)
