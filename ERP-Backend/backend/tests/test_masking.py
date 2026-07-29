"""Aşama 1-2 — hassas alan maskeleme.

Denetim ve hata kayıtları kullanıcı gövdelerini diske yazar; bu testler parolanın
hiçbir yoldan kayda geçmemesini ve ERP'de yaygın alan adlarının YANLIŞLIKLA
maskelenmemesini korur.
"""

from __future__ import annotations

from app.core.masking import MASK, body_snapshot, is_sensitive_key, mask_sensitive


# ── Maskelenmesi ZORUNLU alanlar ────────────────────────────────────────────
def test_kimlik_bilgisi_alanlari_maskelenir() -> None:
    for key in (
        "password", "Password", "new_password", "hashed_password",
        "access_token", "refresh_token", "api_key", "apiKey",
        "totp", "otp", "pin", "client_secret", "authorization",
        "iban", "card_number", "cvv",
    ):
        assert is_sensitive_key(key), key


def test_ic_ice_sozluk_ve_listelerde_de_maskelenir() -> None:
    masked = mask_sensitive(
        {
            "user": {"email": "ayse@musteri.com", "password": "gizli"},
            "items": [{"access_token": "abc"}, {"refresh_token": "def"}],
        },
    )

    assert masked["user"]["email"] == "ayse@musteri.com"
    assert masked["user"]["password"] == MASK
    # Liste elemanlarının içindeki hassas alanlar da maskelenmeli.
    assert masked["items"][0]["access_token"] == MASK
    assert masked["items"][1]["refresh_token"] == MASK


def test_hassas_anahtarin_tasidigi_alt_agac_tamamen_maskelenir() -> None:
    """Anahtarın kendisi hassassa değeri ne olursa olsun (dict/list) tümü gider."""
    masked = mask_sensitive({"tokens": [{"access_token": "abc"}], "credentials": {"u": "a"}})

    assert masked["tokens"] == MASK
    assert masked["credentials"] == MASK


# ── Maskelenmemesi gereken (yanlış pozitif) alanlar ─────────────────────────
def test_erp_alan_adlari_yanlislikla_maskelenmez() -> None:
    """`code` gibi adlar ERP'de her yerde geçer; maskelenirse kayıt işe yaramaz hale gelir."""
    for key in (
        "material_code", "code", "partner_code", "currency_code", "tax_code",
        "otv_code", "withholding_code", "document_no", "email", "full_name",
    ):
        assert not is_sensitive_key(key), key


def test_is_verisi_oldugu_gibi_kalir() -> None:
    payload = {"material_code": "MLZ-001", "quantity": 12.5, "warehouse": "MERKEZ"}

    assert mask_sensitive(payload) == payload


# ── Boyut sınırları ─────────────────────────────────────────────────────────
def test_asiri_uzun_metin_kirpilir() -> None:
    masked = mask_sensitive({"note": "x" * 5_000})

    assert len(masked["note"]) < 600
    assert masked["note"].endswith("<kırpıldı>")


def test_cok_elemanli_liste_kirpilir() -> None:
    masked = mask_sensitive({"lines": [{"i": i} for i in range(500)]})

    assert len(masked["lines"]) == 51  # 50 kayıt + "daha var" işareti
    assert "daha" in str(masked["lines"][-1])


def test_donguSel_derinlik_sinirlanir() -> None:
    derin: dict = {}
    current = derin
    for _ in range(30):
        current["next"] = {}
        current = current["next"]

    masked = mask_sensitive(derin)

    assert "derinlik sınırı" in str(masked)


# ── body_snapshot ───────────────────────────────────────────────────────────
def test_bos_govde_none_dondurur() -> None:
    assert body_snapshot(b"", 0) is None


def test_kirpilmis_govde_isaretlenir() -> None:
    snapshot = body_snapshot(b'{"a":1', 4096)

    assert snapshot == {"_truncated": True, "_bytes": 4096}


def test_ayristirilamayan_govde_isaretlenir() -> None:
    snapshot = body_snapshot(b"<xml/>", 6)

    assert snapshot == {"_unparsable": True, "_bytes": 6}


def test_ust_duzey_dizi_sarmalanir() -> None:
    """JSONB sütunu sözlük bekler; dizi gövdeler kaybolmadan sarmalanmalı."""
    snapshot = body_snapshot(b'[{"id":1}]', 10)

    assert snapshot == {"_body": [{"id": 1}]}


def test_govde_maskeli_donusturulur() -> None:
    snapshot = body_snapshot(b'{"email":"a@b.c","password":"gizli"}', 36)

    assert snapshot == {"email": "a@b.c", "password": MASK}
