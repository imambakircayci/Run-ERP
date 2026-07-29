"""e-Fatura gönderim akışı — profil kararı cari mükellef durumundan (GİB'e gönderme mantığı).

_profile_for: cari e_invoice_status YES→e-Fatura(TEMEL), NO→e-Arşiv(EARSIV), UNKNOWN→NES sorgusu.
Bu, "gibe gönderme" akışında hangi belge tipinin seçileceğini belirleyen kritik karardır.
"""

from __future__ import annotations

import os
from types import SimpleNamespace

import pytest

# app.core.config gerçek env bekler; testte eksikse güvenli varsayılan ver (yalnız import için).
for _k in ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB", "JWT_SECRET_KEY", "SYSTEM_API_KEY"):
    os.environ.setdefault(_k, "test")

from app.api.v1.ebelge import _partner_e_invoice_status, _profile_for  # noqa: E402

_CONN = SimpleNamespace(base_url=None, api_key="k", vkn="9999999999")


def test_partner_status_customer_jsondan_okunur():
    p = SimpleNamespace(customer_json={"e_invoice_status": "YES"})
    assert _partner_e_invoice_status(p) == "YES"
    assert _partner_e_invoice_status(SimpleNamespace(customer_json={"e_invoice_status": "no"})) == "NO"
    assert _partner_e_invoice_status(SimpleNamespace(customer_json=None)) == "UNKNOWN"
    assert _partner_e_invoice_status(SimpleNamespace(customer_json={})) == "UNKNOWN"


@pytest.mark.asyncio
async def test_profile_cari_yes_temel_fatura_nes_sorgusuz():
    # YES → TEMELFATURA; NES'e canlı sorgu yapılmadan
    prof = await _profile_for(_CONN, "1234567890", e_invoice_status="YES")
    assert prof == "TEMELFATURA"


@pytest.mark.asyncio
async def test_profile_cari_no_earsiv():
    prof = await _profile_for(_CONN, "1234567890", e_invoice_status="NO")
    assert prof == "EARSIVFATURA"


@pytest.mark.asyncio
async def test_profile_vkn_yoksa_earsiv():
    prof = await _profile_for(_CONN, None, e_invoice_status="UNKNOWN")
    assert prof == "EARSIVFATURA"
