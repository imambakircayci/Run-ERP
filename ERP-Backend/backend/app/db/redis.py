"""Redis bağlantı havuzu."""

import redis.asyncio as aioredis

from app.core.config import get_settings

_redis_pool: aioredis.Redis | None = None


async def init_redis_pool() -> None:
    """Uygulama başlangıcında Redis bağlantı havuzunu oluşturur."""
    global _redis_pool
    settings = get_settings()
    _redis_pool = aioredis.Redis(
        host=settings.REDIS_HOST,
        port=settings.REDIS_PORT,
        password=settings.REDIS_PASSWORD or None,
        decode_responses=True,
    )


async def close_redis_pool() -> None:
    """Uygulama kapanışında Redis bağlantısını kapatır."""
    global _redis_pool
    if _redis_pool:
        await _redis_pool.aclose()
        _redis_pool = None


def get_redis() -> aioredis.Redis:
    """Aktif Redis istemcisini döndürür."""
    if _redis_pool is None:
        raise RuntimeError("Redis pool henüz başlatılmadı. init_redis_pool() çağrıldığından emin olun.")
    return _redis_pool
