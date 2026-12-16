"""Tenant-scoped fetch helpers (T-261).

Every tenant-owned row is loaded through one of these helpers so an
ID-only request can never cross an organization boundary: the row must
exist **and** carry the caller's verified ``organization_id``.  New
endpoints must use these instead of bare ``db.get(Model, id)``; the
existing ``_require_*`` helpers in the API modules delegate here.
"""

import uuid
from typing import TypeVar

from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.models.base import Base

ModelT = TypeVar("ModelT", bound=Base)


def get_scoped(
    db: Session,
    model: type[ModelT],
    obj_id: uuid.UUID,
    organization_id: uuid.UUID,
    *,
    error_code: str,
    message: str,
    include_archived: bool = True,
) -> ModelT:
    """Fetch ``model`` by id, restricted to ``organization_id``.

    Raises ``NotFoundError(error_code)`` when the row is missing, belongs
    to another tenant, or (unless ``include_archived``) is archived —
    never revealing whether the id exists elsewhere (README §10.4).
    """
    obj = db.get(model, obj_id)
    if obj is None or getattr(obj, "organization_id", None) != organization_id:
        raise NotFoundError(error_code, message)
    if not include_archived and getattr(obj, "archived_at", None) is not None:
        raise NotFoundError(error_code, message)
    return obj


def assert_same_org(
    db: Session,
    model: type[ModelT],
    obj_id: uuid.UUID | None,
    organization_id: uuid.UUID,
    *,
    error_code: str,
    message: str,
) -> ModelT | None:
    """Validate an optional cross-reference (e.g. customer_id) is same-org.

    ``None`` passes through (nullable links); anything else must belong to
    ``organization_id`` or a 422 is raised.
    """
    if obj_id is None:
        return None
    from app.core.errors import ValidationAppError

    obj = db.get(model, obj_id)
    if obj is None or getattr(obj, "organization_id", None) != organization_id:
        raise ValidationAppError(message)
    return obj
