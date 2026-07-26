"""Güvenlik regresyon testleri — 2026-07-26 turu.

Bu turda kapatılan/doğrulanan güvenlik özelliklerini kilitler:
  - O3  : audit istemci IP'si güvenilir `X-Real-IP`'den alınır, sahte `X-Forwarded-For`'dan DEĞİL.
  - RBAC : admin rol→izin matrisi + step-up gerektiren izinler.
  - Admin token izolasyonu: kullanıcı access token'ı admin uçlarında geçmez; ham anahtar
           kill-switch (`ADMIN_ACCEPT_RAW_KEY`) ve sabit-zamanlı (constant-time) karşılaştırma.
  - N-1  : admin `search_lookup` gizli sistem tablolarını (users/tenants) listelemez.
  - M4   : veri şifreleme anahtarı JWT sırrından ayrık (MultiFernet geriye uyumu).

Canlı DB/Redis gerektirmez; sahte istemci + monkeypatch kullanılır (mevcut suite deseni).
Bkz. docs/guvenlik/guvenlik-analizi-2026-07-26.md
"""

import base64
import hashlib
import os
import types

# Settings import anında zorunlu env değişkenleri ister; testler için sahte değerler.
os.environ.setdefault("POSTGRES_USER", "test")
os.environ.setdefault("POSTGRES_PASSWORD", "test")
os.environ.setdefault("POSTGRES_DB", "test")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-unit-tests")
os.environ.setdefault("SYSTEM_API_KEY", "test-system-api-key")

import pytest  # noqa: E402
from cryptography.fernet import Fernet, InvalidToken  # noqa: E402

from app.api import deps  # noqa: E402
from app.core import encryption  # noqa: E402
from app.core.auth import rbac, tokens as admin_tokens  # noqa: E402
from app.core.auth import revocation  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.exceptions import SystemAPIKeyError  # noqa: E402
from app.core.security import create_access_token  # noqa: E402


# ── Test yardımcıları ────────────────────────────────────────────────────────
def _fake_request(headers: dict[str, str] | None = None, client_host: str | None = None):
    """Starlette Request taklidi: headers.get (küçük harf) + client.host + mutable state."""
    lower = {k.lower(): v for k, v in (headers or {}).items()}
    client = types.SimpleNamespace(host=client_host) if client_host else None
    return types.SimpleNamespace(
        headers=types.SimpleNamespace(get=lower.get),
        client=client,
        state=types.SimpleNamespace(),
    )


class _FakeRedis:
    """revocation için minimal async sahte istemci (exists/set/get)."""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}

    async def exists(self, key: str) -> int:
        return 1 if key in self.store else 0

    async def set(self, key: str, value: str, ex: int | None = None) -> None:
        self.store[key] = value

    async def get(self, key: str) -> str | None:
        return self.store.get(key)


@pytest.fixture
def fake_redis(monkeypatch: pytest.MonkeyPatch) -> _FakeRedis:
    fake = _FakeRedis()
    monkeypatch.setattr(revocation, "_client", fake)
    return fake


# ── O3: audit IP sahteciliğine kapalı ────────────────────────────────────────
def test_client_ip_prefers_trusted_x_real_ip() -> None:
    req = _fake_request({"X-Real-IP": "203.0.113.9"}, client_host="10.0.0.1")
    assert deps._client_ip(req) == "203.0.113.9"


def test_client_ip_ignores_spoofable_x_forwarded_for() -> None:
    # Saldırgan X-Forwarded-For'a istediğini yazsa bile audit IP'si buradan ALINMAZ.
    req = _fake_request(
        {"X-Forwarded-For": "6.6.6.6, 7.7.7.7"}, client_host="198.51.100.2",
    )
    assert deps._client_ip(req) == "198.51.100.2"  # gerçek bağlantı IP'sine düşer


def test_client_ip_falls_back_to_client_host_without_headers() -> None:
    req = _fake_request({}, client_host="192.0.2.5")
    assert deps._client_ip(req) == "192.0.2.5"


def test_client_ip_truncates_overlong_value() -> None:
    req = _fake_request({"X-Real-IP": "a" * 500}, client_host="1.1.1.1")
    assert len(deps._client_ip(req)) <= 64


# ── RBAC: rol → izin matrisi ─────────────────────────────────────────────────
def test_read_only_cannot_write_or_manage() -> None:
    assert rbac.has_permission(rbac.ROLE_READ_ONLY, rbac.PERM_TABLE_READ)
    assert not rbac.has_permission(rbac.ROLE_READ_ONLY, rbac.PERM_TABLE_WRITE)
    assert not rbac.has_permission(rbac.ROLE_READ_ONLY, rbac.PERM_TENANT_MANAGE)
    assert not rbac.has_permission(rbac.ROLE_READ_ONLY, rbac.PERM_ADMIN_MANAGE)


def test_support_admin_cannot_manage_tenants_or_admins() -> None:
    assert rbac.has_permission(rbac.ROLE_SUPPORT_ADMIN, rbac.PERM_TABLE_WRITE)
    # Tenant oluştur/sil ve admin yönetimi yalnız super_admin.
    assert not rbac.has_permission(rbac.ROLE_SUPPORT_ADMIN, rbac.PERM_TENANT_MANAGE)
    assert not rbac.has_permission(rbac.ROLE_SUPPORT_ADMIN, rbac.PERM_ADMIN_MANAGE)


def test_super_admin_has_all_permissions() -> None:
    all_perms = {
        rbac.PERM_TENANT_MANAGE, rbac.PERM_TABLE_WRITE,
        rbac.PERM_ADMIN_MANAGE, rbac.PERM_SETTINGS_MANAGE,
    }
    for perm in all_perms:
        assert rbac.has_permission(rbac.ROLE_SUPER_ADMIN, perm)


def test_unknown_role_has_no_permissions() -> None:
    assert rbac.permissions_for("attacker") == frozenset()
    assert not rbac.has_permission("attacker", rbac.PERM_TABLE_READ)


def test_sensitive_permissions_require_step_up() -> None:
    for perm in (rbac.PERM_TABLE_WRITE, rbac.PERM_TENANT_MANAGE, rbac.PERM_ADMIN_MANAGE):
        assert rbac.requires_step_up(perm)
    # Salt okuma step-up istemez.
    assert not rbac.requires_step_up(rbac.PERM_TABLE_READ)


def test_read_permissions_are_not_audited() -> None:
    assert not rbac.auto_audit(rbac.PERM_TABLE_READ)
    assert rbac.auto_audit(rbac.PERM_TABLE_WRITE)  # değişiklik → audit


# ── Admin token izolasyonu + ham anahtar kill-switch ─────────────────────────
async def test_user_access_token_rejected_on_admin_endpoint() -> None:
    # Normal kullanıcı access token'ı (type="access") admin principal üretmez.
    user_token = create_access_token({"sub": "u1", "tenant_id": "t1", "email": "u@x.com"})
    principal = await deps._principal_from_admin_token(user_token)
    assert principal is None


async def test_valid_admin_token_yields_principal(fake_redis: _FakeRedis) -> None:
    token, _jti = admin_tokens.create_access_token("admin-1", rbac.ROLE_SUPPORT_ADMIN, "a@x.com")
    principal = await deps._principal_from_admin_token(token)
    assert principal is not None
    assert principal.role == rbac.ROLE_SUPPORT_ADMIN
    assert principal.id == "admin-1"


async def test_garbage_token_yields_no_principal() -> None:
    assert await deps._principal_from_admin_token("not-a-jwt") is None


async def test_raw_system_key_accepted_only_when_switch_on(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    raw = get_settings().SYSTEM_API_KEY
    req = _fake_request({"X-System-API-Key": raw})

    monkeypatch.setattr(deps._settings, "ADMIN_ACCEPT_RAW_KEY", True)
    # Ham anahtar kabul → break-glass; principal None (rol yok) ama hata YOK.
    assert await deps.verify_system_api_key(req) is None
    assert req.state.admin_principal is None


async def test_raw_system_key_rejected_when_switch_off(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    raw = get_settings().SYSTEM_API_KEY
    req = _fake_request({"X-System-API-Key": raw})
    monkeypatch.setattr(deps._settings, "ADMIN_ACCEPT_RAW_KEY", False)
    # Aşama 5: kill-switch kapalı → ham anahtar artık geçmez.
    with pytest.raises(SystemAPIKeyError):
        await deps.verify_system_api_key(req)


async def test_wrong_system_key_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    req = _fake_request({"X-System-API-Key": "definitely-wrong-key"})
    monkeypatch.setattr(deps._settings, "ADMIN_ACCEPT_RAW_KEY", True)
    with pytest.raises(SystemAPIKeyError):
        await deps.verify_system_api_key(req)


async def test_no_credentials_rejected() -> None:
    with pytest.raises(SystemAPIKeyError):
        await deps.verify_system_api_key(_fake_request({}))


# ── N-1: admin lookup gizli tabloları listelemez ─────────────────────────────
def test_hidden_tables_include_users_and_tenants() -> None:
    from app.api.v1 import admin_tables

    # search_lookup artık bu tabloları reddeder (kod içi HIDDEN_TABLES guard'ı).
    assert "users" in admin_tables.HIDDEN_TABLES
    assert "tenants" in admin_tables.HIDDEN_TABLES
    assert "registration_requests" in admin_tables.HIDDEN_TABLES


def test_users_table_is_registered_but_hidden() -> None:
    # users gerçek bir tenant tablosu (_ALL_TABLES'ta) → guard olmasa lookup ederdi.
    from app.api.v1 import admin_tables

    assert "users" in admin_tables._ALL_TABLES  # kayıtlı
    assert "users" in admin_tables.HIDDEN_TABLES  # ama gizli → lookup reddeder


# ── M4: veri şifreleme anahtarı JWT'den ayrık ────────────────────────────────
@pytest.fixture
def _reset_cipher_cache():
    encryption._cipher.cache_clear()
    yield
    encryption._cipher.cache_clear()


def test_encrypt_decrypt_roundtrip_with_separate_data_key(
    monkeypatch: pytest.MonkeyPatch, _reset_cipher_cache,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "DATA_ENCRYPTION_KEY", "unit-test-data-key-strong-xyz")
    encryption._cipher.cache_clear()

    token = encryption.encrypt_secret("nes-api-key-secret")
    assert encryption.decrypt_secret(token) == "nes-api-key-secret"


def test_legacy_jwt_encrypted_ciphertext_still_decrypts(
    monkeypatch: pytest.MonkeyPatch, _reset_cipher_cache,
) -> None:
    """DATA_ENCRYPTION_KEY tanımlıyken bile ESKİ (JWT türevli) ciphertext çözülebilmeli."""
    settings = get_settings()
    jwt_fernet = Fernet(
        base64.urlsafe_b64encode(
            hashlib.sha256(settings.JWT_SECRET_KEY.encode("utf-8")).digest(),
        ),
    )
    legacy = jwt_fernet.encrypt(b"eski-sifreli-veri").decode("utf-8")

    monkeypatch.setattr(settings, "DATA_ENCRYPTION_KEY", "unit-test-data-key-strong-xyz")
    encryption._cipher.cache_clear()

    assert encryption.decrypt_secret(legacy) == "eski-sifreli-veri"


def test_new_writes_not_decryptable_by_jwt_key_alone(
    monkeypatch: pytest.MonkeyPatch, _reset_cipher_cache,
) -> None:
    """Yeni yazımlar DATA anahtarıyla şifrelenir → JWT sırrı bağımsız döndürülebilir (ayrışma)."""
    settings = get_settings()
    monkeypatch.setattr(settings, "DATA_ENCRYPTION_KEY", "unit-test-data-key-strong-xyz")
    encryption._cipher.cache_clear()

    token = encryption.encrypt_secret("yeni-veri")
    jwt_fernet = Fernet(
        base64.urlsafe_b64encode(
            hashlib.sha256(settings.JWT_SECRET_KEY.encode("utf-8")).digest(),
        ),
    )
    with pytest.raises(InvalidToken):
        jwt_fernet.decrypt(token.encode("utf-8"))  # JWT anahtarı yeni ciphertext'i açamaz


def test_decrypt_returns_none_for_garbage() -> None:
    assert encryption.decrypt_secret("not-a-valid-token") is None
    assert encryption.decrypt_secret(None) is None
