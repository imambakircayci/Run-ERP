"""Türkiye KDV tevkifat kodu kataloğu (KDVGUT Tablo III)."""
from dataclasses import dataclass


@dataclass(frozen=True)
class WithholdingCode:
    code: str
    name: str
    rate_numerator: int  # oran payı (pay/10 = oran)
    rate_label: str      # örn. "4/10"


WITHHOLDING_CODE_CATALOG: tuple[WithholdingCode, ...] = (
    WithholdingCode("601", "Yapım işleri ile birlikte ifa edilen mühendislik-mimarlık ve etüt-proje hizmetleri", 4, "4/10"),
    WithholdingCode("602", "Etüt, plan-proje, danışmanlık, denetim ve benzeri hizmetler", 9, "9/10"),
    WithholdingCode("603", "Makine, teçhizat, demirbaş ve taşıtlara ait tadil, bakım ve onarım hizmetleri", 7, "7/10"),
    WithholdingCode("604", "Yemek servis hizmeti", 5, "5/10"),
    WithholdingCode("605", "Organizasyon hizmeti", 5, "5/10"),
    WithholdingCode("606", "İşgücü temin hizmetleri", 9, "9/10"),
    WithholdingCode("607", "Özel güvenlik hizmeti", 9, "9/10"),
    WithholdingCode("608", "Yapı denetim hizmetleri", 9, "9/10"),
    WithholdingCode("609", "Fason olarak yaptırılan tekstil ve konfeksiyon işleri, çanta ve ayakkabı dikim işleri ve bu işlere aracılık hizmetleri", 7, "7/10"),
    WithholdingCode("610", "Turistik mağazalara verilen müşteri bulma / götürme hizmetleri", 9, "9/10"),
    WithholdingCode("611", "Spor kulüplerinin yayın, reklâm ve isim hakkı gelirlerine konu işlemleri", 9, "9/10"),
    WithholdingCode("612", "Temizlik hizmeti", 9, "9/10"),
    WithholdingCode("613", "Çevre ve bahçe bakım hizmetleri", 9, "9/10"),
    WithholdingCode("614", "Servis taşımacılığı hizmeti", 5, "5/10"),
    WithholdingCode("615", "Her türlü baskı ve basım hizmetleri", 7, "7/10"),
    WithholdingCode("616", "5018 sayılı kanuna ekli cetvellerdeki idare, kurum ve kuruluşlara yapılan diğer hizmetler", 5, "5/10"),
    WithholdingCode("617", "Hurda metalden elde edilen külçe teslimleri", 7, "7/10"),
    WithholdingCode("618", "Hurda metalden elde edilenler dışındaki bakır, çinko ve alüminyum külçe teslimleri", 7, "7/10"),
    WithholdingCode("619", "Bakır, çinko ve alüminyum ürünlerinin teslimi", 7, "7/10"),
    WithholdingCode("620", "İstisnadan vazgeçenlerin hurda ve atık teslimi", 7, "7/10"),
    WithholdingCode("621", "Metal, plastik, lastik, kauçuk, kâğıt ve cam hurda ve atıklardan elde edilen hammadde teslimi", 9, "9/10"),
    WithholdingCode("622", "Pamuk, tiftik, yün ve yapağı ile ham post ve deri teslimleri", 9, "9/10"),
    WithholdingCode("623", "Ağaç ve orman ürünleri teslimi", 5, "5/10"),
    WithholdingCode("624", "Yük taşımacılığı hizmeti", 2, "2/10"),
    WithholdingCode("625", "Ticari reklam hizmetleri", 3, "3/10"),
)

WITHHOLDING_CODE_BY_CODE: dict[str, WithholdingCode] = {
    c.code: c for c in WITHHOLDING_CODE_CATALOG
}
