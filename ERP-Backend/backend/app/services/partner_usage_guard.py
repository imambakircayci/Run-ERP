"""Cari (partner) kullanım kapısı (paylaşılan).

Satış / satınalma belgelerinin partner-kabul katmanında çağrılır. Bir cari pasif,
ilgili rolde değil (müşteri/tedarikçi) veya ilgili bağlamda bloklu (`sales_blocked` /
`purchasing_blocked`) ise belgeye eklenmesini reddeder. Malzeme için kurulan
`assert_material_usable`'ın cari karşılığıdır.

Bkz. `docs/qa/surec-entegrasyon-test-raporu.md` (X-1, X-2, X-3).
"""
from __future__ import annotations

from typing import Literal

from app.core.exceptions import ERPException

UsageContext = Literal["sales", "purchase"]


def assert_partner_usable(partner, context: UsageContext, *, line_label: str = "") -> None:
    """Cari ilgili bağlamda kullanılabilir değilse ERPException(400) yükseltir."""
    if partner is None:
        return  # "cari bulunamadı" kontrolü çağıranın sorumluluğunda.

    prefix = f"{line_label}: " if line_label else ""
    name = getattr(partner, "code", None) or getattr(partner, "legal_name", None) or "Cari"

    status = (getattr(partner, "status", "ACTIVE") or "ACTIVE").strip().upper()
    if status != "ACTIVE":
        raise ERPException(status_code=400, detail=f"{prefix}{name} pasif (aktif değil); belgeye eklenemez.")

    if context == "sales":
        if not getattr(partner, "is_customer", False):
            raise ERPException(
                status_code=400,
                detail=f"{prefix}{name} cari kartında müşteri rolü tanımlı değil; satış belgesine eklenemez.",
            )
        if (getattr(partner, "customer_json", None) or {}).get("sales_blocked"):
            raise ERPException(
                status_code=400,
                detail=f"{prefix}{name} satışa kapalı (satış bloğu); belgeye eklenemez.",
            )
    elif context == "purchase":
        if not getattr(partner, "is_supplier", False):
            raise ERPException(
                status_code=400,
                detail=f"{prefix}{name} cari kartında tedarikçi rolü tanımlı değil; satınalma belgesine eklenemez.",
            )
        if (getattr(partner, "supplier_json", None) or {}).get("purchasing_blocked"):
            raise ERPException(
                status_code=400,
                detail=f"{prefix}{name} satınalmaya kapalı (satınalma bloğu); belgeye eklenemez.",
            )
