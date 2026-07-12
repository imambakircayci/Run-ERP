"""Satış süreci uçtan-uca testleri — pytest sarmalayıcı (canlı API).

Senaryo mantığı tek yerde tutulur: `docs/qa/scripts/sales_e2e_api.py`.
Bu dosya aynı SAT-01..SAT-12 senaryolarını pytest altında, çalışan uygulamaya
(backend :8000) karşı koşar. Her senaryo kendi belgelerini oluşturup temizler.

Çalıştırma:
    # Çalışan docker yığını gerekir (backend + db + test kullanıcısı).
    cd ERP-Backend/backend
    python -m pytest tests/integration/test_sales_flows_e2e_api.py -m integration -q

Ortam değişkenleri (opsiyonel):
    E2E_BASE_URL   (vars. http://localhost:8000)
    E2E_EMAIL      (vars. claudeqa@gmail.com)
    E2E_PASSWORD   (vars. Test1234!)

Uygulama erişilemiyorsa / login başarısızsa modül atlanır (skip).
"""
from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.integration

# ── senaryo modülünü docs/qa/scripts/sales_e2e_api.py konumundan yükle ──
_REPO_ROOT = Path(__file__).resolve().parents[4]
_SCRIPT = _REPO_ROOT / "docs" / "qa" / "scripts" / "sales_e2e_api.py"


def _load_scenarios_module():
    if not _SCRIPT.exists():
        pytest.skip(f"Senaryo script'i bulunamadı: {_SCRIPT}")
    spec = importlib.util.spec_from_file_location("sales_e2e_api", _SCRIPT)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["sales_e2e_api"] = mod
    spec.loader.exec_module(mod)
    return mod


sea = _load_scenarios_module()

BASE_URL = os.environ.get("E2E_BASE_URL", sea.DEFAULT_BASE_URL)
EMAIL = os.environ.get("E2E_EMAIL", sea.DEFAULT_EMAIL)
PASSWORD = os.environ.get("E2E_PASSWORD", sea.DEFAULT_PASSWORD)


@pytest.fixture(scope="module")
def ctx():
    """Login + master veri (modül başına bir kez). Erişilemezse skip."""
    try:
        token, tenant_id = sea.login(BASE_URL, EMAIL, PASSWORD)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"Canlı API'ye giriş yapılamadı ({BASE_URL}): {e}")
    api = sea.Api(BASE_URL, token, tenant_id)
    c = sea.Ctx(api)
    try:
        c.resolve_master_data()
    except Exception as e:  # noqa: BLE001
        api.close()
        pytest.skip(f"Master veri çözülemedi: {e}")
    yield c
    api.close()


@pytest.mark.parametrize("sid", list(sea.SCENARIOS.keys()))
def test_sales_scenario(ctx, sid):
    """Her SAT-xx senaryosu: belgeleri oluştur, doğrula, temizle."""
    led = sea.Ledger()
    asserts = sea.Asserts(lambda *_: None)  # pytest çıktısını sessiz tut
    try:
        sea.SCENARIOS[sid](ctx, led, asserts)
    finally:
        led.cleanup(ctx.api, lambda *_: None)
