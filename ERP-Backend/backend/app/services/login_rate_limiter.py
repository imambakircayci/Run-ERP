"""Redis-backed login rate limiter.

IP bazlı rate limiting ve email bazlı progressive lockout mekanizması.
"""

import enum

from app.core.config import get_settings
from app.db.redis import get_redis

_settings = get_settings()


class LockoutAction(enum.Enum):
    """Başarısız giriş sonrası alınması gereken aksiyon."""
    NONE = "none"
    TEMP_LOCK_1M = "temp_lock_1m"
    TEMP_LOCK_5M = "temp_lock_5m"
    PERMANENT_LOCK = "permanent_lock"


async def check_ip_rate_limit(ip: str) -> None:
    """IP bazlı sliding-window rate limit kontrolü.

    Aşıldıysa RateLimitExceededError fırlatır.
    """
    from app.core.exceptions import RateLimitExceededError

    redis = get_redis()
    key = f"rl:ip:{ip}"
    current = await redis.incr(key)
    if current == 1:
        await redis.expire(key, 60)
    if current > _settings.LOGIN_IP_RATE_LIMIT_PER_MINUTE:
        ttl = await redis.ttl(key)
        raise RateLimitExceededError(retry_after=max(ttl, 1))


async def check_email_lockout(email: str, schema: str) -> tuple[bool, int | None]:
    """Email bazlı geçici kilit kontrolü.

    Returns:
        (is_locked, remaining_seconds): Kilit varsa True ve kalan saniye.
    """
    redis = get_redis()
    lock_key = f"rl:lock:{schema}:{email}"
    ttl = await redis.ttl(lock_key)
    if ttl > 0:
        return True, ttl
    return False, None


async def record_failed_attempt(email: str, schema: str) -> LockoutAction:
    """Başarısız giriş denemesini kaydeder ve gerekli aksiyonu döndürür."""
    redis = get_redis()
    fail_key = f"rl:fail:{schema}:{email}"
    lock_key = f"rl:lock:{schema}:{email}"

    count = await redis.incr(fail_key)
    if count == 1:
        await redis.expire(fail_key, _settings.LOGIN_FAIL_COUNTER_TTL_SECONDS)

    if count >= _settings.LOGIN_FAIL_THRESHOLD_PERMANENT_LOCK:
        # Kalıcı blok — Redis kilidini temizle, DB'de is_locked=True yapılacak
        await redis.delete(fail_key, lock_key)
        return LockoutAction.PERMANENT_LOCK

    if count >= _settings.LOGIN_FAIL_THRESHOLD_TEMP_LOCK_2:
        await redis.setex(lock_key, _settings.LOGIN_TEMP_LOCK_2_SECONDS, "1")
        return LockoutAction.TEMP_LOCK_5M

    if count >= _settings.LOGIN_FAIL_THRESHOLD_TEMP_LOCK_1:
        await redis.setex(lock_key, _settings.LOGIN_TEMP_LOCK_1_SECONDS, "1")
        return LockoutAction.TEMP_LOCK_1M

    return LockoutAction.NONE


async def record_successful_login(email: str, schema: str) -> None:
    """Başarılı giriş sonrası sayacı ve kilidi sıfırlar."""
    redis = get_redis()
    fail_key = f"rl:fail:{schema}:{email}"
    lock_key = f"rl:lock:{schema}:{email}"
    await redis.delete(fail_key, lock_key)


async def get_remaining_lockout_seconds(email: str, schema: str) -> int | None:
    """Kalan kilit süresini döndürür, kilit yoksa None."""
    redis = get_redis()
    lock_key = f"rl:lock:{schema}:{email}"
    ttl = await redis.ttl(lock_key)
    return ttl if ttl > 0 else None
