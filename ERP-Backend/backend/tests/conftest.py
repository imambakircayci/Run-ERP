"""Ortak pytest yapılandırması (tüm tests/ alt ağaçları)."""


def pytest_configure(config: object) -> None:
    config.addinivalue_line(
        "markers",
        "integration: Gerçek PostgreSQL bağlantısı gerektirir (INTEGRATION_DATABASE_URL).",
    )
