"""Pasif / bloklu malzeme kullanım kapısı (paylaşılan).

Satış / satınalma / üretim belgelerinin SATIR-KABUL katmanında çağrılır. Bir malzeme
pasif (`is_active=false`), kullanımdan kaldırılmış (`discontinuation_date` geçmişte) veya
ilgili bağlamda bloklu (`sales_blocked` / `purchase_blocked` / `production_blocked`) ise
belgeye eklenmesini reddeder. Ön yüz seçici filtresi atlatılsa bile (doğrudan API çağrısı)
bu kapı tutar.

Bkz. `docs/qa/malzeme-test-analiz-2026-06-27.md` (P1-A) ve E2E senaryoları MAL-11 / MAL-12.
"""
from __future__ import annotations

from datetime import date
from typing import Literal

from app.core.exceptions import ERPException

UsageContext = Literal["sales", "purchase", "production"]

_BLOCK_FLAG = {
    "sales": ("sales_blocked", "satışa kapalı (satış bloğu)"),
    "purchase": ("purchase_blocked", "satınalmaya kapalı (satınalma bloğu)"),
    "production": ("production_blocked", "üretime kapalı (üretim bloğu)"),
}


def assert_material_usable(mat, context: UsageContext, *, line_label: str = "") -> None:
    """Malzeme ilgili bağlamda kullanılabilir değilse ERPException(400) yükseltir.

    Args:
        mat: Malzeme ORM nesnesi (is_active / *_blocked / discontinuation_date alanları).
        context: "sales" | "purchase" | "production".
        line_label: Hata mesajına eklenecek satır etiketi (ör. "Satır 3").
    """
    if mat is None:
        return  # "malzeme bulunamadı" kontrolü çağıranın sorumluluğunda.

    prefix = f"{line_label}: " if line_label else ""
    name = getattr(mat, "material_number", None) or getattr(mat, "name", None) or "Malzeme"

    if not getattr(mat, "is_active", True):
        raise ERPException(
            status_code=400,
            detail=f"{prefix}{name} pasif (aktif değil); belgeye eklenemez.",
        )

    disc = getattr(mat, "discontinuation_date", None)
    if disc is not None and disc <= date.today():
        raise ERPException(
            status_code=400,
            detail=f"{prefix}{name} {disc.isoformat()} tarihinde kullanımdan kaldırılmış; belgeye eklenemez.",
        )

    flag_attr, label = _BLOCK_FLAG[context]
    if getattr(mat, flag_attr, False):
        raise ERPException(
            status_code=400,
            detail=f"{prefix}{name} {label}; belgeye eklenemez.",
        )


def assert_uom_for_material(mat, uom_id, *, line_label: str = "") -> None:
    """Satır ölçü biriminin malzemenin TANIMLI birimlerinden (base/sales/purchase/stock)
    biri olduğunu doğrular. Aksi halde ERPException(400) — boyut-uyumsuz birim (ör. KG
    malzemeyi LT ile) belgeye girmesin (bkz. X-5)."""
    if mat is None or uom_id is None:
        return
    valid = {
        getattr(mat, "base_unit_of_measure_id", None),
        getattr(mat, "sales_unit_of_measure_id", None),
        getattr(mat, "purchase_unit_of_measure_id", None),
        getattr(mat, "stock_unit_of_measure_id", None),
    }
    valid.discard(None)
    if valid and uom_id not in valid:
        prefix = f"{line_label}: " if line_label else ""
        name = getattr(mat, "material_number", None) or getattr(mat, "name", None) or "Malzeme"
        raise ERPException(
            status_code=400,
            detail=f"{prefix}{name} için seçilen ölçü birimi malzemenin tanımlı birimlerinden (temel/satış/"
                   f"satınalma/stok) biri değil.",
        )
