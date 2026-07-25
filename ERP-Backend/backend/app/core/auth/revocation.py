"""Token iptali (jti denylist) — Redis.

Logout / şüpheli oturum / refresh rotation'da eski jti buraya yazılır. Kayıtlar
token'ın kalan ömrü kadar (TTL) tutulur; süre dolunca token zaten geçersiz olur.

İki ayrı ad alanı (namespace) ve iki ayrı hata politikası vardır:

- **Admin** (`admin:revoked:`) — düşük trafik, **fail-closed**: is_revoked sorgusu
  başarısız olursa güvenli tarafta kalıp True döner (erişimi reddet).
- **Tenant kullanıcı** (`user:revoked:`) — yüksek trafik, **fail-open**: is_user_revoked
  sorgusu başarısız olursa False döner (erişime izin ver). Aksi halde Redis kesintisinde
  tüm müşteriler çıkış yer. İptal etkinliğinin kör kaldığı bu pencere `token_version`
  (DB tabanlı toplu iptal — Aşama 3) ile telafi edilir. Bkz. docs/guvenlik/jwt-mimari-gelistirme.md §4.5

Yazma tarafı (revoke_*) her iki namespace'te de hata yükseltir (logout sessizce
başarısız olmasın).
"""

from __future__ import annotations

from redis.asyncio import Redis

from app.core.config import get_settings

_settings = get_settings()
_client: Redis | None = None

_ADMIN_PREFIX = "admin:revoked:"
_USER_PREFIX = "user:revoked:"
# Rotation grace: yeni rotate edilmiş refresh'in eski jti'si burada kısa süre işaretlenir.
# Bu işaret varken gelen "revoked" refresh, eşzamanlı yenileme kabul edilir (hırsızlık değil).
_USER_ROTGRACE_PREFIX = "user:rotgrace:"


def _redis() -> Redis:
    global _client
    if _client is None:
        _client = Redis.from_url(_settings.redis_url, decode_responses=True)
    return _client


async def _revoke(prefix: str, jti: str, ttl_seconds: int) -> None:
    if not jti:
        return
    await _redis().set(f"{prefix}{jti}", "1", ex=max(ttl_seconds, 1))


# ── Admin (fail-closed) ──────────────────────────────────────────────────────
async def revoke_jti(jti: str, ttl_seconds: int) -> None:
    await _revoke(_ADMIN_PREFIX, jti, ttl_seconds)


async def is_revoked(jti: str | None) -> bool:
    if not jti:
        return True
    try:
        return await _redis().exists(f"{_ADMIN_PREFIX}{jti}") == 1
    except Exception:  # noqa: BLE001 — Redis erişilemezse güvenli tarafta kal
        return True


# ── Tenant kullanıcı (fail-open) ─────────────────────────────────────────────
async def revoke_user_jti(jti: str, ttl_seconds: int) -> None:
    await _revoke(_USER_PREFIX, jti, ttl_seconds)


async def is_user_revoked(jti: str | None) -> bool:
    # jti taşımayan (geçiş öncesi eski) token iptal edilemez → geçişte kabul edilir.
    if not jti:
        return False
    try:
        return await _redis().exists(f"{_USER_PREFIX}{jti}") == 1
    except Exception:  # noqa: BLE001 — Redis yoksa sistemi ayakta tut (telafi: token_version)
        return False


async def mark_rotation_grace(jti: str, ttl_seconds: int) -> None:
    """Rotate edilen refresh'in jti'sini kısa süre 'grace' olarak işaretle (eşzamanlılık toleransı)."""
    if not jti:
        return
    await _redis().set(f"{_USER_ROTGRACE_PREFIX}{jti}", "1", ex=max(ttl_seconds, 1))


async def in_rotation_grace(jti: str | None) -> bool:
    if not jti:
        return False
    try:
        return await _redis().exists(f"{_USER_ROTGRACE_PREFIX}{jti}") == 1
    except Exception:  # noqa: BLE001 — grace okunamazsa güvenli tarafta kal (hırsızlık say)
        return False
