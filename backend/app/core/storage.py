"""Private file storage for exports (T-265).

Files live under a non-public directory (``settings.storage_dir``) with
random UUID names and owner-only permissions.  They are never exposed
through a guessable URL — the only way to read one is an authenticated,
authorized download endpoint.  Every helper refuses paths that escape
the storage root (path traversal guard).
"""

import os
import uuid
from pathlib import Path

from app.core.config import settings
from app.core.errors import NotFoundError

# app/core/storage.py -> parents[0]=core, [1]=app, [2]=backend root
_BACKEND_ROOT = Path(__file__).resolve().parents[2]


def storage_root() -> Path:
    """Resolved storage root (created on demand)."""
    root = Path(settings.storage_dir)
    if not root.is_absolute():
        root = _BACKEND_ROOT / root
    root = root.resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def write_private(kind: str, data: bytes, *, suffix: str = ".bin") -> str:
    """Write ``data`` to ``storage/<kind>/<uuid><suffix>`` (private perms).

    Returns the path relative to the storage root (the value persisted in
    ``export_jobs.file_path``).  ``O_EXCL`` guarantees a fresh random name.
    """
    safe_kind = "".join(c for c in kind if c.isalnum() or c in "-_") or "files"
    directory = storage_root() / safe_kind
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{uuid.uuid4().hex}{suffix}"
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(data)
    return str(path.relative_to(storage_root()))


def _resolve(rel_path: str) -> Path:
    root = storage_root()
    candidate = (root / rel_path).resolve()
    if candidate != root and root not in candidate.parents:
        # Path traversal attempt (../../etc/passwd style) — treat as missing.
        raise NotFoundError("FILE_NOT_FOUND", "The requested file is not available.")
    return candidate


def read_private(rel_path: str) -> bytes:
    """Read a stored file; 404 if missing or outside the storage root."""
    path = _resolve(rel_path)
    if not path.is_file():
        raise NotFoundError("FILE_NOT_FOUND", "The requested file is not available.")
    return path.read_bytes()


def delete_private(rel_path: str | None) -> None:
    """Best-effort delete (missing files and escapes are ignored)."""
    if not rel_path:
        return
    try:
        path = _resolve(rel_path)
    except NotFoundError:
        return
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass
