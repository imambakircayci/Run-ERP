"""Ekran yolu → süreç/ekran adı çözümü (destek portalı).

Destek personelinin "hangi ekranda, hangi süreçte hata aldı" sorusunu bu çözüm
cevaplar. Kritik davranış: **bilmediğini uydurmamak** — katalogda olmayan bir yol
yanlış bir ekran adıyla raporlanmamalı.
"""

from __future__ import annotations

import pytest

from app.core.screen_catalog import describe_screen, resolve_screen, sanitize_screen_path


@pytest.mark.parametrize(
    ("path", "process", "screen"),
    [
        ("/dashboard/cari/detay", "Cari", "Cari Detayı"),
        ("/dashboard/sales/siparis", "Satış", "Sipariş"),
        ("/dashboard/materials/malzemeler", "Malzeme", "Malzemeler"),
        ("/dashboard/procurement/listeler", "Satınalma", "Satınalma süreçleri"),
    ],
)
def test_bilinen_ekranlar_cozulur(path: str, process: str, screen: str) -> None:
    assert resolve_screen(path) == (process, screen)


def test_dinamik_segmentli_yol_ust_ekrana_eslesir() -> None:
    """`/dashboard/sales/packages/<uuid>` gibi yollar katalogda birebir bulunmaz."""
    process, screen = resolve_screen("/dashboard/sales/packages/9eab07f1-ff01-4de4")

    assert process == "Satış"
    assert screen == "Paketler"


def test_sorgu_ve_sondaki_egik_cizgi_yok_sayilir() -> None:
    assert resolve_screen("/dashboard/sales/siparis?context=cari") == ("Satış", "Sipariş")
    assert resolve_screen("/dashboard/sales/siparis/") == ("Satış", "Sipariş")


def test_bilinmeyen_modul_uydurulmaz() -> None:
    """En önemli garanti: eşleşme yoksa yanlış ekran adı DÖNDÜRÜLMEZ.

    `/dashboard` kök rotası önek eşleşmesinden çıkarılmasaydı, katalogda olmayan
    her yol "Genel Bakış" olarak raporlanırdı — destek personelini yanlış yönlendirir.
    """
    assert resolve_screen("/dashboard/bilinmeyen-modul") == (None, None)


def test_bilinen_modulde_bilinmeyen_ekran_surec_bilgisini_korur() -> None:
    """Kısmi bilgi, hiç bilgi olmamasından iyidir: süreç bilinir, ekran tahminidir."""
    process, screen = resolve_screen("/dashboard/sales/henuz-katalogda-olmayan")

    assert process == "Satış"
    assert screen is not None  # üst bölümün adı — ham yol arayüzde ayrıca gösterilir


def test_uygulama_disi_yollar_cozulmez() -> None:
    assert resolve_screen("/admin/support") == (None, None)
    assert resolve_screen("/login") == (None, None)


@pytest.mark.parametrize("path", ["", None, "   ", "olmayan-bir-sey"])
def test_bos_ve_gecersiz_girdi(path: str | None) -> None:
    assert resolve_screen(path) == (None, None)


def test_kok_ekran() -> None:
    assert resolve_screen("/dashboard") == ("Genel Bakış", "Genel Bakış")


# ── Ekran yolunun temizlenmesi (query parametreleri dahil) ──────────────────
def test_query_parametreleri_korunur() -> None:
    """Ekran durumu query'de taşınır; düşürülürse destek personeli BOŞ ekrana gider."""
    assert (
        sanitize_screen_path("/dashboard/cari/detay?id=42&tab=hareketler")
        == "/dashboard/cari/detay?id=42&tab=hareketler"
    )


def test_query_icindeki_hassas_deger_maskelenir() -> None:
    temiz = sanitize_screen_path("/dashboard/x?id=42&token=gizli-deger&password=abc")

    assert "gizli-deger" not in temiz
    assert "abc" not in temiz
    assert "id=42" in temiz
    assert temiz.count("***") == 2


@pytest.mark.parametrize(
    "kotu",
    [
        "https://kotu-site.example/calinti",
        "//kotu-site.example",
        "javascript:alert(1)",
        "dashboard/sales",
        "",
        None,
    ],
)
def test_uygulama_disi_yollar_reddedilir(kotu: str | None) -> None:
    """Başlık istemciden gelir; açık yönlendirme (open redirect) riski taşır."""
    assert sanitize_screen_path(kotu) is None


def test_query_li_yol_yine_dogru_ekrana_cozulur() -> None:
    """Temizlenmiş yol query taşısa da süreç/ekran çözümü bozulmamalı."""
    assert resolve_screen("/dashboard/cari/detay?id=42") == ("Cari", "Cari Detayı")


def test_describe_screen_kunye_dondurur() -> None:
    kunye = describe_screen("/dashboard/sales/siparis/")

    assert kunye == {
        "screen_path": "/dashboard/sales/siparis",
        "screen_name": "Sipariş",
        "process_name": "Satış",
    }
