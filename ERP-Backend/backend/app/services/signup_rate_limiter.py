"""Redis-backed public signup (kayıt) abuse limiter — M1.

Public `POST /registrations` ucu kimlik doğrulaması OLMADAN her başarılı kayıtta yeni
bir Postgres şeması + tam tablo seti yaratır (ağır). Sınırsız çağrı → kaynak tükenmesi/DoS.

IP bazlı iki pencere: kısa (dakika, ani/burst) + uzun (gün, sürekli/drip). IP nginx'in
X-Real-IP'sinden ($remote_addr — spoof edilemez) gelmeli; X-Forwarded-For ilk değeri
istemci tarafından değiştirilebildiğinden throttle anahtarı olarak kullanılmamalı.
"""

from app.core.config import get_settings
from app.core.exceptions import RateLimitExceededError
from app.db.redis import get_redis

_settings = get_settings()


async def check_signup_rate_limit(ip: str) -> None:
    """IP bazlı signup rate limit. Aşıldıysa RateLimitExceededError (429) fırlatır."""
    redis = get_redis()

    # Kısa pencere — ani/otomasyon burst'ünü durdurur.
    minute_key = f"rl:signup:min:{ip}"
    c_min = await redis.incr(minute_key)
    if c_min == 1:
        await redis.expire(minute_key, 60)
    if c_min > _settings.SIGNUP_IP_RATE_LIMIT_PER_MINUTE:
        raise RateLimitExceededError(retry_after=max(await redis.ttl(minute_key), 1))

    # Uzun pencere — tek IP'den sürekli (drip) kötüye kullanımı durdurur.
    day_key = f"rl:signup:day:{ip}"
    c_day = await redis.incr(day_key)
    if c_day == 1:
        await redis.expire(day_key, 86400)
    if c_day > _settings.SIGNUP_IP_RATE_LIMIT_PER_DAY:
        raise RateLimitExceededError(retry_after=max(await redis.ttl(day_key), 1))
