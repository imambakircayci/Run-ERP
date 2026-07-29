"""Ortak pytest yapılandırması (tüm tests/ alt ağaçları)."""

import os
from pathlib import Path

# `app.core.config.Settings` bazı alanları zorunlu tutar (POSTGRES_*, JWT_SECRET_KEY…).
# Denetim/hata middleware'lerini sınayan birim testleri bu ayarları içe aktarır ama
# veritabanına BAĞLANMAZ; geliştiricinin .env'i yoksa sahte değerlerle doldururuz.
# .env varsa dokunmayız — gerçek yapılandırma (ör. entegrasyon testleri) ezilmesin.
_ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
if not _ENV_FILE.exists():
    for _key, _value in {
        "POSTGRES_USER": "test",
        "POSTGRES_PASSWORD": "test",
        "POSTGRES_DB": "test",
        "JWT_SECRET_KEY": "test-secret-key",
        "SYSTEM_API_KEY": "test-system-api-key",
    }.items():
        os.environ.setdefault(_key, _value)


def pytest_configure(config: object) -> None:
    config.addinivalue_line(
        "markers",
        "integration: Gerçek PostgreSQL bağlantısı gerektirir (INTEGRATION_DATABASE_URL).",
    )
