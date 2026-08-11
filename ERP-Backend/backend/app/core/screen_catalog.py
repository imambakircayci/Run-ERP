"""Ekran yolundan süreç ve ekran adını çözer (destek portalı için).

Sorun: bir arka uç hatası yalnız API yolunu bilir (`/api/v1/sales/orders`). Destek
personelinin sorusu ise "kullanıcı HANGİ EKRANDA, hangi süreçteydi". Tarayıcı bunu bilir;
bu yüzden ön yüz her isteğe `X-Screen-Path` başlığını ekler, biz de burada insan
okunur karşılığına çeviririz.

Kaynak `app.core.navigation_catalog` — menünün tek doğruluk kaynağı. Etiketler kayda
YAZILMAZ, okuma anında çözülür: menü etiketi değişince eski kayıtlar da yeni adı gösterir.

    /dashboard/cari/detay  →  süreç: "Cari", ekran: "Cari Detayı"

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 8.
"""

from __future__ import annotations

from functools import lru_cache

from app.core.masking import MASK, is_sensitive_key
from app.core.navigation_catalog import CATALOG_ROUTES, CatalogRouteItem


@lru_cache(maxsize=1)
def _routes_by_href() -> dict[str, CatalogRouteItem]:
    return {item.href: item for item in CATALOG_ROUTES}


@lru_cache(maxsize=1)
def _routes_longest_first() -> tuple[CatalogRouteItem, ...]:
    """Önek eşleşmesi için uzun href'ler önce.

    `/dashboard` kök rotası DIŞARIDA bırakılır: aksi halde katalogda olmayan her yol
    ona takılıp yanlışlıkla "Genel Bakış" olarak raporlanırdı (bilmemek, yanlış
    bilgilendirmekten iyidir).
    """
    return tuple(
        sorted(
            (item for item in CATALOG_ROUTES if item.href != _ROOT_HREF),
            key=lambda item: len(item.href),
            reverse=True,
        ),
    )


_ROOT_HREF = "/dashboard"

#: Modül segmenti → süreç adı.
#:
#: Neden `section_root` etiketi kullanılmıyor: o etiketler ekran adıdır ve süreç adı
#: olarak tutarsız ("Cari Listesi", "Satış Kokpiti", "Fatura"). Destek personeli
#: "hangi süreç" sorusunda modül adı bekler. Katalogdaki gerçek segmentlerden üretildi.
_PROCESS_BY_MODULE: dict[str, str] = {
    "sales": "Satış",
    "procurement": "Satınalma",
    "materials": "Malzeme",
    "stock": "Stok",
    "production": "Üretim",
    "cari": "Cari",
    "finance-management": "Finans",
    "fis-giris": "Finans",
    "cek": "Finans",
    "accounting": "Muhasebe",
    "e-belge": "e-Belge",
    "bom": "Reçete",
    "settings": "Ayarlar",
    "security": "Güvenlik",
}


def _normalize(path: str) -> str:
    path = (path or "").strip()
    if not path:
        return ""
    # Sorgu/çapa ve sondaki eğik çizgi menü eşleşmesinde anlam taşımaz.
    for sep in ("?", "#"):
        if sep in path:
            path = path.split(sep, 1)[0]
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    return path


def _match(path: str) -> CatalogRouteItem | None:
    exact = _routes_by_href().get(path)
    if exact is not None:
        return exact

    # Dinamik segmentli yollar (`/dashboard/sales/packages/<id>`) en uzun önekle eşleşir.
    for item in _routes_longest_first():
        if path.startswith(item.href + "/"):
            return item
    return None


def _process_of(path: str) -> str | None:
    """Yolun modül segmentinden süreç adı (`/dashboard/sales/...` → "Satış")."""
    parts = [p for p in path.split("/") if p]
    if len(parts) < 2:
        return None
    return _PROCESS_BY_MODULE.get(parts[1])


@lru_cache(maxsize=512)
def resolve_screen(path: str | None) -> tuple[str | None, str | None]:
    """(süreç adı, ekran adı) döndürür. Çözülemeyen taraf None kalır.

    Ekran adı menü kataloğundan, süreç adı modül segmentinden gelir. İkisi bağımsızdır:
    katalogda olmayan yeni bir ekranda bile süreç bilinebilir (ör. "Satış") — destek
    personeli için kısmi bilgi, hiç bilgi olmamasından iyidir.
    """
    normalized = _normalize(path or "")
    if not normalized:
        return None, None

    if normalized == _ROOT_HREF:
        root = _routes_by_href().get(_ROOT_HREF)
        label = root.label if root else None
        return label, label

    item = _match(normalized)
    return _process_of(normalized), item.label if item else None


#: Ekran yolunun kayda geçen azami uzunluğu (kolon sınırı).
_MAX_SCREEN_PATH = 512


def sanitize_screen_path(value: str | None) -> str | None:
    """İstemciden gelen ekran yolunu kayda uygun ve güvenli hale getirir.

    Query parametreleri KORUNUR: destek personeli hatanın alındığı ekrana aynı
    parametrelerle gitmelidir (`/dashboard/cari/detay?id=…` olmadan boş ekran açılır).
    Buna karşılık:
      * yalnız tek `/` ile başlayan uygulama-içi yollar kabul edilir
        (`https://…`, `//host` → açık yönlendirme riski, reddedilir),
      * query'deki hassas anahtarların değeri maskelenir (token, parola vb.).
    """
    raw = (value or "").strip()
    if not raw.startswith("/") or raw.startswith("//"):
        return None

    path, sep, query = raw.partition("?")
    if not sep or not query:
        return path[:_MAX_SCREEN_PATH] or None

    parts: list[str] = []
    for pair in query.split("&"):
        if not pair:
            continue
        key, eq, val = pair.partition("=")
        parts.append(f"{key}={MASK}" if eq and is_sensitive_key(key) else pair)

    rebuilt = f"{path}?{'&'.join(parts)}" if parts else path
    return rebuilt[:_MAX_SCREEN_PATH] or None


def describe_screen(path: str | None) -> dict[str, str | None]:
    """Destek API yanıtlarına eklenen ekran künyesi."""
    process, screen = resolve_screen(path)
    return {
        "screen_path": _normalize(path or "") or None,
        "screen_name": screen,
        "process_name": process,
    }
