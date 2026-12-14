"""Rate limiting (T-209).

slowapi with the `limits` library.  Storage defaults to in-process memory
(local fallback).  When `REDIS_URL` is configured and the `redis` package
is available, a shared Redis storage is used so limits hold across
workers — the production requirement from README §10.7.
"""

import logging

from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import settings

logger = logging.getLogger("bizflow.ratelimit")

storage_uri = settings.redis_url or "memory://"
if settings.redis_url:
    logger.info("Rate limiting backed by Redis (%s)", settings.redis_url.split("@")[-1])

limiter = Limiter(key_func=get_remote_address, storage_uri=storage_uri)
