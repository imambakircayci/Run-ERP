"""bcrypt 72 BAYT sınırı — uzun parolalar 500 üretmemeli.

Canlı testte tespit edildi: `MAX_PASSWORD_LENGTH` 128 KARAKTER kabul ediyordu ama
bcrypt 72 BAYT ile sınırlı. Aradaki fark Türkçe için kritik — ş/ğ/ü/ö/ç/İ harfleri
UTF-8'de 2 bayt tuttuğundan 45 karakterlik bir Türkçe parola 87 bayt eder. Sonuç:
kimlik doğrulaması gerektirmeyen giriş uçları 500 döndürüyordu ve Türkçe parola
kullanan kullanıcı kayıt olamıyordu.
"""

from __future__ import annotations

import pytest

from app.core.exceptions import PasswordTooLongError
from app.core.security import (
    BCRYPT_MAX_PASSWORD_BYTES,
    exceeds_bcrypt_limit,
    hash_password,
    validate_password_strength,
    verify_password,
)

GECERLI = "Gecerli!Parola2026"
UZUN_ASCII = "A1!aaaaaa" * 12  # 108 bayt
UZUN_TURKCE = "Şğüöçİ" * 7 + "A1!"  # 45 karakter ama 87 bayt


def test_turkce_parola_karakter_degil_bayt_ile_sinirlanir() -> None:
    """Asıl tuzak: karakter sayısı sınırın altında ama bayt sayısı üstünde."""
    assert len(UZUN_TURKCE) < 72, "karakter olarak sınırın altında"
    assert len(UZUN_TURKCE.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES
    assert exceeds_bcrypt_limit(UZUN_TURKCE)


def test_normal_parola_sinira_takilmaz() -> None:
    assert not exceeds_bcrypt_limit(GECERLI)
    assert validate_password_strength(GECERLI)


# ── Giriş yolu: ASLA 500 üretmemeli ─────────────────────────────────────────
@pytest.mark.parametrize("parola", [UZUN_ASCII, UZUN_TURKCE])
def test_uzun_parolayla_dogrulama_patlamaz(parola: str) -> None:
    """Kimlik doğrulaması gerektirmeyen giriş ucu → herkes 500 tetikleyebiliyordu."""
    hashed = hash_password(GECERLI)

    assert verify_password(parola, hashed) is False


def test_bozuk_hash_ile_dogrulama_patlamaz() -> None:
    assert verify_password(GECERLI, "bu-bir-bcrypt-hash-degil") is False


def test_dogru_parola_hala_dogrulanir() -> None:
    assert verify_password(GECERLI, hash_password(GECERLI)) is True


# ── Kayıt / parola değiştirme yolu: temiz doğrulama hatası ──────────────────
@pytest.mark.parametrize("parola", [UZUN_ASCII, UZUN_TURKCE])
def test_guc_kontrolu_uzun_parolayi_reddeder(parola: str) -> None:
    """Kullanıcı 'geçerli' sanıp belirlediği parolayla sonradan 500 almamalı."""
    assert validate_password_strength(parola) is False


@pytest.mark.parametrize("parola", [UZUN_ASCII, UZUN_TURKCE])
def test_hashleme_tipli_hata_verir(parola: str) -> None:
    """Ham ValueError 500'e dönüşüyordu; artık 400 + anlaşılır mesaj."""
    with pytest.raises(PasswordTooLongError) as hata:
        hash_password(parola)

    assert hata.value.status_code == 400
    assert hata.value.error_code == "PASSWORD_TOO_LONG"


def test_tam_sinirdaki_parola_kabul_edilir() -> None:
    """Sınır kapsayıcı: tam 72 bayt çalışmalı, 73 bayt çalışmamalı."""
    tam = "a" * 71 + "1"
    assert len(tam.encode("utf-8")) == BCRYPT_MAX_PASSWORD_BYTES
    assert not exceeds_bcrypt_limit(tam)
    assert verify_password(tam, hash_password(tam)) is True

    bir_fazla = tam + "x"
    assert exceeds_bcrypt_limit(bir_fazla)
