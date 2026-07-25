"""Token iptali (jti denylist) — Redis.

Logout / şüpheli oturum / refresh rotation'da eski jti buraya yazılır. Kayıtlar
token'ın kalan ömrü kadar (TTL) tutulur; süre dolunca token zaten geçersiz olur.

Redis erişilemezse (fail-safe): iptal kaydı YAZILAMAZSA hata yükseltiriz (logout
sessizce başarısız olmasın); is_revoked SORGUSU başarısız olursa güvenli tarafta
kalıp True döneriz (erişimi reddet).
"""

from __future__ import annotations

from redis.asyncio import Redis

from app.core.config import get_settings

_settings = get_settings()
_client: Redis | None = None

_PREFIX = "admin:revoked:"


def _redis() -> Redis:
    global _client
    if _client is None:
        _client = Redis.from_url(_settings.redis_url, decode_responses=True)
    return _client


async def revoke_jti(jti: str, ttl_seconds: int) -> None:
    if not jti:
        return
    await _redis().set(f"{_PREFIX}{jti}", "1", ex=max(ttl_seconds, 1))


async def is_revoked(jti: str | None) -> bool:
    if not jti:
        return True
    try:
        return await _redis().exists(f"{_PREFIX}{jti}") == 1
    except Exception:  # noqa: BLE001 — Redis erişilemezse güvenli tarafta kal
        return True
