"""Structured audit-log writer (T-208).

Every mutating flow calls :func:`write_audit`.  Metadata must be safe:
no passwords, tokens, hashes, or raw DB errors — identifiers and coarse
context only.

The row is flushed inside the caller's transaction so the audit entry
commits atomically with the change it describes.
"""

import json
import logging
import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog

logger = logging.getLogger("bizflow.audit")


def write_audit(
    db: Session,
    *,
    action: str,
    actor_user_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    target_type: str | None = None,
    target_id: uuid.UUID | None = None,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    """Append an audit event (flushed, not committed)."""
    safe_metadata = _safe_metadata(metadata)
    entry = AuditLog(
        organization_id=organization_id,
        actor_user_id=actor_user_id,
        action=action[:64],
        target_type=target_type[:64] if target_type else None,
        target_id=target_id,
        event_metadata=safe_metadata,
    )
    db.add(entry)
    db.flush()
    return entry


def _safe_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    if not metadata:
        return {}
    try:
        json.dumps(metadata)
        return metadata
    except (TypeError, ValueError):
        logger.warning("Audit metadata not JSON-serializable; dropping keys")
        return {"_dropped": True}
