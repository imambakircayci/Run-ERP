"""SAP MM uyumlu mal hareketi türleri — kod, açıklama, stok etkisi (+/-), iptal eşlemesi."""

from dataclasses import dataclass


@dataclass(frozen=True)
class MovementTypeDef:
    code: str
    label_tr: str
    """+1: eldeki stok artar, -1: eldeki stok azalır."""
    stock_effect: int
    reversal_code: str | None


# Miktar her zaman pozitif; stok değişimi = quantity * stock_effect
MOVEMENT_TYPE_CATALOG: tuple[MovementTypeDef, ...] = (
    MovementTypeDef("101", "Satınalma ile mal girişi", 1, "102"),
    MovementTypeDef("102", "101 iptali", -1, None),
    MovementTypeDef("131", "Üretimden mal girişi", 1, "132"),
    MovementTypeDef("132", "131 iptali", -1, None),
    MovementTypeDef("261", "Üretim için malzeme çıkışı", -1, "262"),
    MovementTypeDef("262", "261 iptali", 1, None),
    MovementTypeDef("601", "Satış teslimat çıkışı", -1, "602"),
    MovementTypeDef("602", "601 iptali (iade)", 1, None),
    MovementTypeDef("301", "Depolar arası transfer (çıkış)", -1, "302"),
    MovementTypeDef("302", "301 iptali", 1, None),
    MovementTypeDef("501", "Siparişsiz mal girişi", 1, "502"),
    MovementTypeDef("502", "501 iptali", -1, None),
    MovementTypeDef("561", "Açılış stoku / sayım düzeltme (+)", 1, "562"),
    MovementTypeDef("562", "561 iptali / sayım düzeltme (-)", -1, None),
    MovementTypeDef("551", "Hurda / fire çıkışı", -1, "552"),
    MovementTypeDef("552", "551 iptali", 1, None),
    MovementTypeDef("201", "Maliyet merkezine malzeme çıkışı", -1, "202"),
    MovementTypeDef("202", "201 iptali", 1, None),
)

MOVEMENT_CODES: frozenset[str] = frozenset(d.code for d in MOVEMENT_TYPE_CATALOG)
MOVEMENT_BY_CODE: dict[str, MovementTypeDef] = {d.code: d for d in MOVEMENT_TYPE_CATALOG}


def get_movement_def(code: str) -> MovementTypeDef | None:
    return MOVEMENT_BY_CODE.get(code.strip())
