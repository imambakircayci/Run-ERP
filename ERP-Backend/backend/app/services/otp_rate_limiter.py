"""Redis-backed OTP rate limiter.

Mekanizma: Belirli bir e-posta adresi ve OTP bağlamı (şifre yenileme, doğrulama vb.) için
başarısız deneme sayısını tutar. Maksimum deneme hakkı aşıldığında kodun iptal edilmesini sağlar.
"""

from app.core.config import get_settings
from app.db.redis import get_redis

_settings = get_settings()

async def record_failed_otp_attempt(email: str, context: str) -> bool:
    """Başarısız bir OTP girişini kaydeder.
    
    Args:
        email (str): Kullanıcının e-posta adresi.
        context (str): İşlem tipi ("pwd_reset", "email_verify", "email_change_confirm").
        
    Returns:
        bool: Eğer limit aşıldıysa True (kod iptal edilmeli), aksi halde False.
    """
    redis = get_redis()
    fail_key = f"rl:otp_fail:{context}:{email}"
    
    count = await redis.incr(fail_key)
    if count == 1:
        # OTP'ler genelde 15 dk geçerli. Redis key'ini 15 dk (900 sn) tutalım.
        await redis.expire(fail_key, 900)
        
    if count >= _settings.OTP_MAX_FAILED_ATTEMPTS:
        # Limite ulaştı, key'i sil (kod iptal edileceği için baştan başlayacak)
        await redis.delete(fail_key)
        return True
        
    return False

async def clear_otp_attempts(email: str, context: str) -> None:
    """Başarılı doğrulama sonrası başarısız deneme sayacını sıfırlar."""
    redis = get_redis()
    fail_key = f"rl:otp_fail:{context}:{email}"
    await redis.delete(fail_key)
