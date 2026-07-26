"""GİB ÖTV (Özel Tüketim Vergisi) vergi türü kodu kataloğu.

Kaynak: GİB UBL-TR Kod Listeleri — "Vergi Kodları Listesi" (TaxTypeCode).
Bu kodlar e-Fatura/e-Arşiv UBL'inde ÖTV `TaxSubtotal` altında
`cac:TaxScheme/cbc:TaxTypeCode` olarak kullanılır. KDV kodu 0015'tir.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class OtvCode:
    code: str
    name: str
    list_label: str  # ÖTV liste etiketi (kılavuzdaki)


# GİB Vergi Kodları Listesi — ÖTV satırları.
OTV_CODE_CATALOG: tuple[OtvCode, ...] = (
    OtvCode("0071", "Petrol ve doğalgaz ürünlerine ilişkin ÖTV", "ÖTV 1. Liste"),
    OtvCode("9077", "Motorlu taşıt araçlarına ilişkin ÖTV (tescile tabi olanlar)", "ÖTV 2. Liste"),
    OtvCode("0073", "Kolalı gazoz, alkollü içecekler ve tütün mamüllerine ilişkin ÖTV", "ÖTV 3. Liste"),
    OtvCode("0075", "Alkollü içeceklere ilişkin ÖTV", "ÖTV 3A Liste"),
    OtvCode("0076", "Tütün mamüllerine ilişkin ÖTV", "ÖTV 3B Liste"),
    OtvCode("0077", "Kolalı gazozlara ilişkin ÖTV", "ÖTV 3C Liste"),
    OtvCode("0074", "Dayanıklı tüketim ve diğer mallara ilişkin ÖTV", "ÖTV 4. Liste"),
)

OTV_CODE_BY_CODE: dict[str, OtvCode] = {c.code: c for c in OTV_CODE_CATALOG}
OTV_CODES: frozenset[str] = frozenset(c.code for c in OTV_CODE_CATALOG)


def is_valid_otv_code(code: str | None) -> bool:
    return bool(code) and code in OTV_CODES
