"""Step-up (hassas işlem öncesi yeniden-TOTP) durumu — Redis işaretçisi.

Admin bir kez /admin/auth/step-up ile TOTP doğrulayınca, kısa bir pencere boyunca
(ADMIN_STEP_UP_WINDOW_MINUTES) hassas işlemler (tablo yazma, tenant yönetimi, admin
yönetimi) izinli olur. Pencere dolunca yeniden doğrulama gerekir.

Fail-safe: Redis erişilemezse has_step_up False döner (güvenli taraf — reddet).
"""

from __future__ import annotations

from redis.asyncio import Redis

from app.core.config import get_settings

_settings = get_settings()
_client: Redis | None = None

_PREFIX = "admin:stepup:"


def _redis() -> Redis:
    global _client
    if _client is None:
        _client = Redis.from_url(_settings.redis_url, decode_responses=True)
    return _client


def _window_seconds() -> int:
    return max(_settings.ADMIN_STEP_UP_WINDOW_MINUTES, 1) * 60


async def mark_step_up(admin_id: str) -> None:
    if not admin_id:
        return
    await _redis().set(f"{_PREFIX}{admin_id}", "1", ex=_window_seconds())


async def has_step_up(admin_id: str | None) -> bool:
    if not admin_id:
        return False
    try:
        return await _redis().exists(f"{_PREFIX}{admin_id}") == 1
    except Exception:  # noqa: BLE001 — Redis yoksa güvenli tarafta kal
        return False


async def clear_step_up(admin_id: str) -> None:
    if admin_id:
        await _redis().delete(f"{_PREFIX}{admin_id}")
