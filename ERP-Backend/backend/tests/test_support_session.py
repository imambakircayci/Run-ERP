"""Aşama 4 — destek oturumu (impersonation) güvenlik garantileri.

Buradaki testler "tam yetki" kararının etrafına çizilen sınırları korur:
  * destek token'ı normal kullanıcı token'ından AYIRT EDİLEBİLİR olmalı (`act` claim'i),
  * kimlik/kimlik-bilgisi uçları destek oturumuna KAPALI olmalı,
  * oturum sonlandığında/süresi dolduğunda erişim ANINDA kesilmeli,
  * `read_only` rolü destek oturumu açamamalı, açma işlemi step-up istemeli.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest

from app.core.auth import rbac
from app.core.auth.support_tokens import (
    SUPPORT_FORBIDDEN_PATHS,
    TYPE_SUPPORT_ACCESS,
    create_support_access_token,
    is_forbidden_for_support,
)
from app.core.security import decode_token
from app.models.support_session import END_REASON_MANUAL, SupportSession
from app.services.support_session_service import MIN_REASON_LENGTH, is_session_active


def _token(**overrides: object) -> tuple[str, str, datetime]:
    params = {
        "session_id": uuid.uuid4(),
        "tenant_id": uuid.uuid4(),
        "target_user_id": uuid.uuid4(),
        "target_email": "ayse@musteri.com",
        "token_version": 3,
        "admin_id": str(uuid.uuid4()),
        "admin_email": "destek@run-erp.com",
    }
    params.update(overrides)
    return create_support_access_token(**params)  # type: ignore[arg-type]


# ── Token yapısı ─────────────────────────────────────────────────────────────
def test_destek_tokeni_normal_kullanici_tokeninden_ayirt_edilebilir() -> None:
    """Denetim izinin temeli: admin'in yaptığı işlem kullanıcınınkiyle karışmamalı."""
    admin_id = str(uuid.uuid4())
    token, _jti, _exp = _token(admin_id=admin_id, admin_email="destek@run-erp.com")

    payload = decode_token(token)

    assert payload["type"] == TYPE_SUPPORT_ACCESS
    assert payload["type"] != "access"
    # `act` = gerçek aktör (RFC 8693 deseni)
    assert payload["act"]["sub"] == admin_id
    assert payload["act"]["email"] == "destek@run-erp.com"
    assert payload["sid"]


def test_destek_tokeni_hedef_kullaniciyi_ve_tenanti_tasir() -> None:
    tenant_id, user_id = uuid.uuid4(), uuid.uuid4()

    token, _jti, _exp = _token(tenant_id=tenant_id, target_user_id=user_id)
    payload = decode_token(token)

    assert payload["sub"] == str(user_id)
    assert payload["tenant_id"] == str(tenant_id)
    assert payload["tv"] == 3  # kullanıcının oturum çağı → parola değişince token düşer


def test_destek_tokeni_standart_dogrulamadan_gecer() -> None:
    """Aynı `decode_token` yolunu kullanır: iss/aud/exp tek yerde doğrulanır."""
    token, _jti, _exp = _token()

    payload = decode_token(token)

    assert payload["iss"]
    assert payload["aud"]
    assert payload["exp"]


def test_destek_tokeninin_omru_sinirlidir() -> None:
    _token_str, _jti, expires_at = _token()

    kalan = expires_at - datetime.now(timezone.utc)
    assert timedelta(minutes=0) < kalan <= timedelta(minutes=60)


def test_suresi_dolmus_destek_tokeni_reddedilir() -> None:
    from app.core.config import get_settings

    settings = get_settings()
    expired = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "type": TYPE_SUPPORT_ACCESS,
            "exp": datetime.now(timezone.utc) - timedelta(minutes=1),
            "iss": settings.JWT_ISSUER,
            "aud": settings.JWT_AUDIENCE,
        },
        settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )

    with pytest.raises(jwt.ExpiredSignatureError):
        decode_token(expired)


# ── Yasaklı uçlar ────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/users/me/change-password",
        "/api/v1/users/me/email-change/send-verification",
        "/api/v1/users/me/email-change/confirm",
        "/api/v1/users/me/logout-all-sessions",
        "/api/v1/auth/reset-password",
        "/api/v1/auth/forgot-password",
        "/api/v1/auth/refresh",
    ],
)
def test_kimlik_uclari_destek_oturumuna_kapali(path: str) -> None:
    """Destek personeli müşterinin hesabını KALICI olarak devralamamalı."""
    assert is_forbidden_for_support(path)


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/sales/orders",
        "/api/v1/materials",
        "/api/v1/stock/movements",
        "/api/v1/users/me",
        "/api/v1/users/me/notes",
    ],
)
def test_is_uclari_destek_oturumunda_serbest(path: str) -> None:
    """Karar: iş işlemlerinde TAM yetki — müdahale edebilmek için."""
    assert not is_forbidden_for_support(path)


def test_yasakli_yol_listesi_bos_degil() -> None:
    assert len(SUPPORT_FORBIDDEN_PATHS) >= 5


# ── Oturum yaşam döngüsü ─────────────────────────────────────────────────────
def _session(**overrides: object) -> SupportSession:
    defaults: dict[str, object] = {
        "id": uuid.uuid4(),
        "admin_id": uuid.uuid4(),
        "admin_email": "destek@run-erp.com",
        "tenant_id": uuid.uuid4(),
        "target_user_id": uuid.uuid4(),
        "target_email": "ayse@musteri.com",
        "reason": "Kullanıcı fatura kesemiyor, hata inceleniyor.",
        "started_at": datetime.now(timezone.utc),
        "expires_at": datetime.now(timezone.utc) + timedelta(minutes=30),
        "write_count": 0,
    }
    defaults.update(overrides)
    return SupportSession(**defaults)


def test_acik_oturum_aktiftir() -> None:
    assert is_session_active(_session())


def test_sonlandirilmis_oturum_aninda_gecersizdir() -> None:
    """'Oturumu bitir' düğmesi token süresini beklemeden erişimi kesmeli."""
    ended = _session(
        ended_at=datetime.now(timezone.utc),
        end_reason=END_REASON_MANUAL,
        # Süresi HENÜZ dolmamış olmasına rağmen geçersiz olmalı.
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=25),
    )

    assert not is_session_active(ended)


def test_suresi_dolmus_oturum_gecersizdir() -> None:
    assert not is_session_active(
        _session(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)),
    )


def test_naive_tarihli_kayit_utc_varsayilir() -> None:
    """Test/eski kayıtlarda tz bilgisi olmayabilir; karşılaştırma patlamamalı."""
    naive = _session(expires_at=datetime.utcnow() + timedelta(minutes=10))

    assert is_session_active(naive)


# ── Yetki ────────────────────────────────────────────────────────────────────
def test_destek_oturumu_acma_yetkisi_dogru_rollerde() -> None:
    assert rbac.has_permission(rbac.ROLE_SUPER_ADMIN, rbac.PERM_SUPPORT_IMPERSONATE)
    assert rbac.has_permission(rbac.ROLE_SUPPORT_ADMIN, rbac.PERM_SUPPORT_IMPERSONATE)
    assert not rbac.has_permission(rbac.ROLE_READ_ONLY, rbac.PERM_SUPPORT_IMPERSONATE)


def test_destek_oturumu_acmak_step_up_ister() -> None:
    """Müşteri verisine tam yetkiyle girmeden önce TOTP yeniden doğrulanmalı."""
    assert rbac.requires_step_up(rbac.PERM_SUPPORT_IMPERSONATE)


def test_destek_oturumu_kendi_detayli_audit_kaydini_yazar() -> None:
    assert rbac.PERM_SUPPORT_IMPERSONATE in rbac.SELF_AUDITED_PERMISSIONS
    assert not rbac.auto_audit(rbac.PERM_SUPPORT_IMPERSONATE)
    # Salt-okuma değil: mutlaka denetim izi bırakır.
    assert rbac.is_mutating(rbac.PERM_SUPPORT_IMPERSONATE)


def test_sebep_asgari_uzunlugu_zorunlu() -> None:
    assert MIN_REASON_LENGTH >= 10
