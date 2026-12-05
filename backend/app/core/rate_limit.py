import logging
import threading
import time
from collections import deque
from typing import Any

from fastapi import HTTPException, Request, status

from app.core.config import settings

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_BUCKETS: dict[str, deque[float]] = {}
_REDIS_CLIENT: Any = None
_REDIS_INIT_ATTEMPTED = False


def _get_redis_client() -> Any:
    global _REDIS_CLIENT, _REDIS_INIT_ATTEMPTED
    if not settings.REDIS_URL:
        return None
    if _REDIS_INIT_ATTEMPTED:
        return _REDIS_CLIENT
    with _LOCK:
        if _REDIS_INIT_ATTEMPTED:
            return _REDIS_CLIENT
        _REDIS_INIT_ATTEMPTED = True
        try:
            import redis

            client = redis.Redis.from_url(
                settings.REDIS_URL,
                decode_responses=True,
                socket_connect_timeout=1.0,
                socket_timeout=1.0,
            )
            client.ping()
            _REDIS_CLIENT = client
        except Exception as exc:
            logger.warning("Redis rate limiter unavailable, using in-memory fallback: %s", exc)
            _REDIS_CLIENT = None
    return _REDIS_CLIENT


def get_client_ip(request: Request) -> str:
    """Extract client IP safely, preferring Vercel/proxy headers when present."""
    for header in ("x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"):
        raw = request.headers.get(header)
        if raw:
            first = raw.split(",")[0].strip()
            if first:
                return first
    return request.client.host if request.client else "unknown"


def check_rate_limit(
    key: str,
    max_requests: int = 10,
    window_seconds: int = 60,
    detail: str = "Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.",
) -> None:
    """Distributed (Redis) with in-memory fallback rate limiter raising HTTP 429."""
    redis_client = _get_redis_client()
    if redis_client is not None:
        bucket_slot = int(time.time()) // max(1, window_seconds)
        redis_key = f"rl:{key}:{bucket_slot}"
        try:
            pipe = redis_client.pipeline()
            pipe.incr(redis_key)
            pipe.expire(redis_key, window_seconds + 5)
            count, _ = pipe.execute()
            if int(count) > max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=detail,
                )
            return
        except HTTPException:
            raise
        except Exception as exc:
            logger.warning("Redis rate limit failed, falling back to memory: %s", exc)

    now = time.monotonic()
    cutoff = now - window_seconds
    with _LOCK:
        bucket = _BUCKETS.setdefault(key, deque())
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=detail,
            )
        bucket.append(now)


def clear_rate_limits() -> None:
    """Clear in-memory rate limit buckets (intended for automated tests)."""
    with _LOCK:
        _BUCKETS.clear()
