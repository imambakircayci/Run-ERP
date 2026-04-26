"""
HTTP / FastAPI entegrasyon iskeleti.

Gerçek API testi için tipik gereksinimler:
- Uygulama ayarları (.env) ile aynı veya test veritabanı
- Auth: Bearer token veya test kullanıcı login
- X-Tenant-ID + public.tenants kaydı ve şema

Örnek (manuel genişletme):

    from httpx import ASGITransport, AsyncClient
    from app.main import app

    @pytest.mark.asyncio
    async def test_example():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r = await client.get("/docs")
            assert r.status_code == 200

Not: app.lifespan veritabanı migration/create_all çalıştırır; test DB kullanın.
"""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.integration


@pytest.mark.asyncio
async def test_http_skeleton_documented_in_readme() -> None:
    """Aktif HTTP assert yok — iskelet README ve bu dosya yorumunda anlatılıyor."""
    pytest.skip("HTTP entegrasyonu: tests/integration/README.md ve bu modül docstring.")
