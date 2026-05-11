"""SAP MM uyumlu mal hareketi türleri — kod, açıklama, stok etkisi (+/-), iptal eşlemesi."""

from dataclasses import dataclass


@dataclass(frozen=True)
class MovementTypeDef:
    code: str
    label_tr: str
    """+1: eldeki stok artar, -1: eldeki stok azalır."""
    stock_effect: int
    reversal_code: str | None
    is_manual: bool = True
    """True: kullanıcı doğrudan girebilir. False: yalnızca sistem/modül tarafından üretilir."""


# Miktar her zaman pozitif; stok değişimi = quantity * stock_effect
MOVEMENT_TYPE_CATALOG: tuple[MovementTypeDef, ...] = (
    # Satınalma modülünden gelir — is_manual=False
    MovementTypeDef("101", "Satınalma ile mal girişi", 1, "102", is_manual=False),
    MovementTypeDef("102", "101 iptali", -1, None, is_manual=False),
    # Satınalma iadesi (kısmi veya tam): kaynak SAF (101) referansı zorunlu değildir;
    # cap kontrolü PurchaseReceiptService tarafında, kaynak satıra göre yapılır.
    MovementTypeDef("122", "Satınalma iadesi (mal kabul iadesi)", -1, "123", is_manual=False),
    MovementTypeDef("123", "122 iptali", 1, None, is_manual=False),
    # Üretim modülünden gelir — is_manual=False
    MovementTypeDef("131", "Üretimden mal girişi", 1, "132", is_manual=False),
    MovementTypeDef("132", "131 iptali", -1, None, is_manual=False),
    MovementTypeDef("261", "Üretim için malzeme çıkışı", -1, "262", is_manual=False),
    MovementTypeDef("262", "261 iptali", 1, None, is_manual=False),
    # Satış modülünden gelir — is_manual=False
    MovementTypeDef("601", "Satış teslimat çıkışı", -1, "602", is_manual=False),
    MovementTypeDef("602", "601 iptali (iade)", 1, None, is_manual=False),
    MovementTypeDef("603", "Satış iadesi (kısmi/tam) mal girişi", 1, "604", is_manual=False),
    MovementTypeDef("604", "603 iptali", -1, None, is_manual=False),
    # Çok depo — is_manual=False (301 kaynak / 303 hedef; çift hareket servisle)
    MovementTypeDef("301", "Depolar arası transfer (çıkış)", -1, "302", is_manual=False),
    MovementTypeDef("302", "301 iptali", 1, None, is_manual=False),
    MovementTypeDef("303", "Depolar arası transfer (giriş)", 1, "304", is_manual=False),
    MovementTypeDef("304", "303 iptali", -1, None, is_manual=False),
    # Malzeme transferi (sistem tarafından çift-hareket olarak üretilir) — is_manual=False
    MovementTypeDef("711", "Malzeme transferi çıkışı", -1, None, is_manual=False),
    MovementTypeDef("712", "Malzeme transferi girişi", 1, None, is_manual=False),
    # Manuel / referanssız hareketler — is_manual=True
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