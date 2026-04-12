"""Türkiye KDV oranları — malzeme kartında yalnızca bu değerlere izin verilir."""

from dataclasses import dataclass
from decimal import Decimal

# 2023 sonrası yapı: genel %20, indirimli %10, temel gıda/kitap vb. %1; istisna/sıfır %0.
# (Eski %18 / %8 dönemi kapanmıştır.)


@dataclass(frozen=True)
class TurkeyKdvRateOption:
    rate_percent: Decimal
    label: str


TURKEY_KDV_RATE_OPTIONS: tuple[TurkeyKdvRateOption, ...] = (
    TurkeyKdvRateOption(Decimal("0"), "%0 — İstisna / sıfır oran"),
    TurkeyKdvRateOption(Decimal("1"), "%1 — Temel gıda, kitap, bazı mal ve hizmetler"),
    TurkeyKdvRateOption(Decimal("10"), "%10 — İndirimli oran (ör. tekstil, konaklama, bazı teslimler)"),
    TurkeyKdvRateOption(Decimal("20"), "%20 — Genel oran"),
)

ALLOWED_TURKEY_KDV_RATES: frozenset[Decimal] = frozenset(
    o.rate_percent for o in TURKEY_KDV_RATE_OPTIONS
)


def normalize_and_validate_kdv_rate(value: Decimal) -> Decimal:
    q = value.quantize(Decimal("0.01"))
    if q not in ALLOWED_TURKEY_KDV_RATES:
        allowed = ", ".join(f"%{x}" for x in sorted(ALLOWED_TURKEY_KDV_RATES, key=float))
        raise ValueError(f"KDV oranı yalnızca şu değerlerden biri olabilir: {allowed}.")
    return q
