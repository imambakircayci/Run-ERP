from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    PROJECT_NAME: str = "KOBİ ERP"
    VERSION: str = "1.0.0"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"
    # localhost ile 127.0.0.1 aynı makine olsa da tarayıcıda farklı origin sayılır; ikisini de ekleyin.
    ALLOWED_ORIGINS: str = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:5173,http://127.0.0.1:5173"
    )

    # PostgreSQL
    POSTGRES_USER: str
    POSTGRES_PASSWORD: str
    POSTGRES_HOST: str = "db"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str

    # Redis
    REDIS_HOST: str = "redis"
    REDIS_PORT: int = 6379
    REDIS_PASSWORD: str = ""

    # JWT
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    # Aşama 5: kısa access ömrü (rotation + sessiz yenileme devrede olduğundan güvenli).
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    # Standart claim sertleştirmesi (Aşama 5): iss/aud eşleşmesi + küçük saat kayması toleransı.
    JWT_ISSUER: str = "run-erp"
    JWT_AUDIENCE: str = "run-erp-app"
    JWT_LEEWAY_SECONDS: int = 10
    # Refresh rotation: yeni yenilenen (rotate edilmiş) bir refresh, bu kadar saniye
    # içinde tekrar gelirse (ör. çok sekmeli eşzamanlı yenileme) hırsızlık sayılmaz;
    # bu pencere dışındaki tekrar kullanım "reuse" → tüm oturumlar düşürülür. Bkz. Aşama 2.
    REFRESH_REUSE_GRACE_SECONDS: int = 10
    # Refresh token taşıması (Aşama 4): web istemci (X-Client-Type: web) için refresh
    # HttpOnly cookie'de tutulur; mobil/eski istemci gövdede alır.
    # DİKKAT: COOKIE_SECURE=true yalnız HTTPS'te cookie set eder → yerel http geliştirmede
    # false kalmalı, PRODÜKSİYONDA env ile true yapılmalı.
    REFRESH_COOKIE_NAME: str = "refresh_token"
    REFRESH_COOKIE_PATH: str = "/api/v1"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"

    # ── Veri şifreleme (M4) ──────────────────────────────────────────
    # e-Belge kimlik bilgilerini şifrelemek için JWT'DEN AYRI anahtar. Boşsa geriye uyum
    # için JWT_SECRET_KEY türevli anahtar kullanılır (bkz. app/core/encryption.py).
    # PRODÜKSİYONDA güçlü ve JWT'den FARKLI bir değer atanmalı; böylece JWT rotasyonu
    # e-Belge verisini bozmaz. Değiştirmeden önce mevcut kayıtları re-encrypt edin.
    DATA_ENCRYPTION_KEY: str = ""

    # System
    SYSTEM_API_KEY: str
    # Login brute-force koruması
    LOGIN_IP_RATE_LIMIT_PER_MINUTE: int = 10
    LOGIN_FAIL_THRESHOLD_TEMP_LOCK_1: int = 3
    LOGIN_FAIL_THRESHOLD_TEMP_LOCK_2: int = 6
    LOGIN_FAIL_THRESHOLD_PERMANENT_LOCK: int = 10
    LOGIN_TEMP_LOCK_1_SECONDS: int = 60
    LOGIN_TEMP_LOCK_2_SECONDS: int = 300
    LOGIN_FAIL_COUNTER_TTL_SECONDS: int = 1800

    # OTP brute-force koruması
    OTP_MAX_FAILED_ATTEMPTS: int = 5
    RATE_LIMIT_PER_MINUTE: int = 60
    # Tenant kullanıcı girişi brute-force koruması (admin'den ayrı eşikler).
    LOGIN_MAX_FAILED_ATTEMPTS: int = 10
    LOGIN_LOCKOUT_MINUTES: int = 15

    # Public signup (kayıt) abuse koruması (M1) — her kayıt yeni Postgres şeması yaratır
    # (ağır) ve kimlik doğrulaması yok. IP bazlı kısa (burst) + uzun (sürekli) pencere.
    SIGNUP_IP_RATE_LIMIT_PER_MINUTE: int = 3
    SIGNUP_IP_RATE_LIMIT_PER_DAY: int = 15

    # ── Admin auth (C1) ──────────────────────────────────────────────
    # Geçiş kill-switch: true iken ham X-System-API-Key hâlâ kabul edilir (Aşama 2-4).
    # Aşama 5'te false yapılır → ham anahtar yalnız sunucu-içi break-glass kalır.
    ADMIN_ACCEPT_RAW_KEY: bool = True
    ADMIN_ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    ADMIN_REFRESH_TOKEN_EXPIRE_HOURS: int = 8
    ADMIN_CHALLENGE_TOKEN_EXPIRE_MINUTES: int = 5  # login → mfa/enroll ara adımı
    ADMIN_MAX_FAILED_ATTEMPTS: int = 5
    ADMIN_LOCKOUT_MINUTES: int = 15
    ADMIN_STEP_UP_WINDOW_MINUTES: int = 5
    ADMIN_BACKUP_CODE_COUNT: int = 10

    # ── Destek portalı: aktivite denetimi & hata kaydı ───────────────
    # Tenant kullanıcılarının yazma işlemleri public.activity_log'a yazılır (Aşama 1).
    # Kapatma anahtarı: olağandışı yük/olay durumunda denetim yazımı devre dışı bırakılabilir.
    ACTIVITY_AUDIT_ENABLED: bool = True
    # İstek gövdesinin kayda geçen azami boyutu; üstü "_truncated" olarak işaretlenir.
    ACTIVITY_AUDIT_BODY_MAX_BYTES: int = 8192
    ACTIVITY_AUDIT_RETENTION_DAYS: int = 365
    ERROR_LOG_RETENTION_DAYS: int = 180

    # Sentry — İSTEĞE BAĞLI. Boşsa hiç kurulmaz ve hiçbir veri dış servise çıkmaz;
    # hatalar yalnız kendi error_log tablomuza yazılır. Bulut Sentry kullanılacaksa
    # müşteri verisinin aktarımı sözleşme/KVKK tarafında teyit edilmelidir.
    SENTRY_DSN: str = ""
    SENTRY_ENVIRONMENT: str = ""
    SENTRY_TRACES_SAMPLE_RATE: float = 0.0
    # Ön yüz hata bildirimi (POST /client-errors) kullanıcı başına dakikalık kota.
    CLIENT_ERROR_RATE_LIMIT_PER_MINUTE: int = 20
    # Destek oturumu (impersonation) ömrü. Refresh YOKTUR: süre dolarsa admin yeni sebep
    # girip yeniden step-up yaparak yeni oturum açar.
    SUPPORT_SESSION_EXPIRE_MINUTES: int = 30

    # Email / security
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_FROM_NAME: str = "RUN ERP"
    SMTP_USE_TLS: bool = True
    FRONTEND_BASE_URL: str = "http://localhost:3000"
    EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES: int = 15
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = 15
    UPLOAD_DIR: str = "/var/app/uploads"
    MAX_UPLOAD_SIZE_MB: int = 5
    IMAGE_MAX_DIM: int = 1200
    THUMB_DIM: int = 120
    IMAGE_QUALITY: int = 80
    THUMB_QUALITY: int = 75

    @field_validator("SYSTEM_API_KEY", mode="before")
    @classmethod
    def _strip_system_api_key(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip()
        return v

    @field_validator(
        "SMTP_HOST",
        "SMTP_USERNAME",
        "SMTP_PASSWORD",
        "SMTP_FROM_EMAIL",
        "SMTP_FROM_NAME",
        mode="before",
    )
    @classmethod
    def _strip_smtp_strings(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip()
        return v

    @property
    def async_database_url(self) -> str:
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @property
    def sync_database_url(self) -> str:
        return (
            f"postgresql://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @property
    def redis_url(self) -> str:
        password_part = f":{self.REDIS_PASSWORD}@" if self.REDIS_PASSWORD else ""
        return f"redis://{password_part}{self.REDIS_HOST}:{self.REDIS_PORT}/0"

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


@lru_cache
def get_settings() -> Settings:
    return Settings()
