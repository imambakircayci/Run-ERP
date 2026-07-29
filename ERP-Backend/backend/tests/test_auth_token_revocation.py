"""Aşama 1 — Tenant JWT `jti` + sunucu-tarafı iptal (denylist) birim testleri.

Gerçek Redis gerektirmez: `revocation._client` sahte bir istemciyle değiştirilir.
Bkz. docs/guvenlik/jwt-mimari-gelistirme.md (Aşama 1).
"""

import os

# Settings import anında DB/JWT env değişkenleri ister; testler için sahte değerler.
os.environ.setdefault("POSTGRES_USER", "test")
os.environ.setdefault("POSTGRES_PASSWORD", "test")
os.environ.setdefault("POSTGRES_DB", "test")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-unit-tests")
os.environ.setdefault("SYSTEM_API_KEY", "test-system-api-key")

import uuid  # noqa: E402
from datetime import datetime, timedelta, timezone  # noqa: E402

import jwt  # noqa: E402
import pytest  # noqa: E402

from fastapi import Response  # noqa: E402

from app.api import auth_cookies  # noqa: E402
from app.core import security  # noqa: E402
from app.core.auth import revocation  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.exceptions import (  # noqa: E402
    AccountLockedError,
    ForbiddenError,
    InvalidCredentialsError,
    TokenInvalidError,
)
from app.schemas.auth import TokenResponse  # noqa: E402
from app.services.auth_service import AuthService  # noqa: E402


class _FakeRedis:
    """set/exists destekleyen asenkron sahte Redis. raise_on_op ile kesinti taklidi."""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.raise_on_op = False

    async def set(self, key: str, value: str, ex: int | None = None) -> None:
        if self.raise_on_op:
            raise ConnectionError("redis down")
        self.store[key] = value

    async def exists(self, key: str) -> int:
        if self.raise_on_op:
            raise ConnectionError("redis down")
        return 1 if key in self.store else 0

    # login_rate_limiter / signup_rate_limiter için ek işlemler.
    async def incr(self, key: str) -> int:
        if self.raise_on_op:
            raise ConnectionError("redis down")
        val = int(self.store.get(key, "0")) + 1
        self.store[key] = str(val)
        return val

    async def expire(self, key: str, seconds: int) -> bool:
        return True  # TTL takibi gerekmiyor (testler kalan süreyi doğrulamıyor)

    async def ttl(self, key: str) -> int:
        return 60 if key in self.store else -2  # Redis: -2 = anahtar yok

    async def setex(self, key: str, seconds: int, value: str) -> None:
        self.store[key] = value

    async def delete(self, *keys: str) -> int:
        n = 0
        for k in keys:
            if self.store.pop(k, None) is not None:
                n += 1
        return n

    async def get(self, key: str) -> str | None:
        if self.raise_on_op:
            raise ConnectionError("redis down")
        return self.store.get(key)


@pytest.fixture
def fake_redis(monkeypatch: pytest.MonkeyPatch) -> _FakeRedis:
    fake = _FakeRedis()
    monkeypatch.setattr(revocation, "_client", fake)
    return fake


def _payload() -> dict[str, str]:
    return {"sub": "u1", "tenant_id": "t1", "email": "a@b.com"}


# ── Token üretimi: jti + type ────────────────────────────────────────────────
def test_access_token_has_unique_jti_and_type() -> None:
    p1 = security.decode_token(security.create_access_token(_payload()))
    p2 = security.decode_token(security.create_access_token(_payload()))
    assert p1["type"] == "access"
    assert p1["jti"] and p2["jti"]
    assert p1["jti"] != p2["jti"]  # her token benzersiz


def test_refresh_token_has_jti_and_type() -> None:
    p = security.decode_token(security.create_refresh_token(_payload()))
    assert p["type"] == "refresh"
    assert p["jti"]


def test_ttl_helpers_positive() -> None:
    assert security.user_access_ttl_seconds() > 0
    assert security.user_refresh_ttl_seconds() > 0


# ── Denylist davranışı ───────────────────────────────────────────────────────
async def test_is_user_revoked_none_is_false() -> None:
    # jti taşımayan (geçiş öncesi eski) token kabul edilir → Redis'e hiç gidilmez.
    assert await revocation.is_user_revoked(None) is False


async def test_admin_is_revoked_none_is_true() -> None:
    # Admin fail-closed: jti yoksa reddet (kullanıcı tarafından farklı).
    assert await revocation.is_revoked(None) is True


async def test_revoke_then_is_revoked(fake_redis: _FakeRedis) -> None:
    await revocation.revoke_user_jti("jti-abc", 60)
    assert await revocation.is_user_revoked("jti-abc") is True
    assert await revocation.is_user_revoked("other-jti") is False


async def test_user_revocation_fails_open(fake_redis: _FakeRedis) -> None:
    fake_redis.raise_on_op = True
    # Redis kesintisinde kullanıcı tarafı erişime izin verir (fail-open).
    assert await revocation.is_user_revoked("jti-abc") is False


async def test_admin_revocation_fails_closed(fake_redis: _FakeRedis) -> None:
    fake_redis.raise_on_op = True
    assert await revocation.is_revoked("jti-abc") is True


# ── Logout: access + refresh iptali ──────────────────────────────────────────
async def test_logout_revokes_access_and_refresh(fake_redis: _FakeRedis) -> None:
    refresh = security.create_refresh_token(_payload())
    refresh_jti = security.decode_token(refresh)["jti"]
    access_payload = security.decode_token(security.create_access_token(_payload()))

    await AuthService.logout(access_payload, refresh)

    assert await revocation.is_user_revoked(access_payload["jti"]) is True
    assert await revocation.is_user_revoked(refresh_jti) is True


async def test_logout_without_refresh_revokes_only_access(fake_redis: _FakeRedis) -> None:
    access_payload = security.decode_token(security.create_access_token(_payload()))
    await AuthService.logout(access_payload, None)
    assert await revocation.is_user_revoked(access_payload["jti"]) is True


async def test_logout_never_raises_without_redis(monkeypatch: pytest.MonkeyPatch) -> None:
    # Redis hiç yokken (client kurulamaz) logout istemci tarafında yeter → hata fırlatmaz.
    def _boom() -> None:
        raise ConnectionError("no redis")

    monkeypatch.setattr(revocation, "_redis", _boom)
    access_payload = security.decode_token(security.create_access_token(_payload()))
    await AuthService.logout(access_payload, None)  # sessizce geçmeli


# ── Aşama 2/3: rotation + reuse detection + token_version ─────────────────────
class _FakeUser:
    def __init__(
        self, uid: uuid.UUID, email: str, tv: int = 0, hashed_password: str = "",
    ) -> None:
        self.id = uid
        self.email = email
        self.token_version = tv
        self.is_active = True
        self.must_change_password = False
        self.email_verified = True
        self.hashed_password = hashed_password
        self.failed_attempts = 0
        self.locked_until = None
        self.is_locked = False  # kalıcı DB bloke (Redis progresif kilit → PERMANENT_LOCK)


class _FakeRepo:
    def __init__(self, user: _FakeUser) -> None:
        self._user = user

    async def get_by_id(self, uid: uuid.UUID) -> _FakeUser | None:
        return self._user if uid == self._user.id else None

    async def get_by_email(self, email: str) -> _FakeUser | None:
        return self._user if email == self._user.email else None

    async def update(self, user: _FakeUser, fields: dict) -> _FakeUser:
        for k, v in fields.items():
            setattr(user, k, v)
        return user


class _FakeSession:
    def __init__(self) -> None:
        self.commits = 0

    async def commit(self) -> None:
        self.commits += 1


def _make_service(user: _FakeUser, tenant: uuid.UUID) -> AuthService:
    svc = AuthService(_FakeSession(), tenant, "tenant_x")  # type: ignore[arg-type]
    svc._user_repo = _FakeRepo(user)  # type: ignore[assignment]
    return svc


def _refresh_for(user: _FakeUser, tenant: uuid.UUID, tv: int | None = None) -> str:
    payload = {"sub": str(user.id), "tenant_id": str(tenant), "email": user.email}
    payload["tv"] = user.token_version if tv is None else tv
    return security.create_refresh_token(payload)


def test_token_payload_includes_tv() -> None:
    user = _FakeUser(uuid.uuid4(), "a@b.com", tv=3)
    p = AuthService._token_payload(user, uuid.uuid4())
    assert p["tv"] == 3
    assert p["email"] == "a@b.com"


async def test_rotation_grace_helpers(fake_redis: _FakeRedis) -> None:
    await revocation.mark_rotation_grace("jti-1", 10)
    assert await revocation.in_rotation_grace("jti-1") is True
    assert await revocation.in_rotation_grace("jti-2") is False


async def test_refresh_rotates_old_and_issues_new(fake_redis: _FakeRedis) -> None:
    tenant = uuid.uuid4()
    user = _FakeUser(uuid.uuid4(), "a@b.com", tv=0)
    svc = _make_service(user, tenant)
    old = _refresh_for(user, tenant)
    old_jti = security.decode_token(old)["jti"]

    tokens = await svc.refresh(old)

    # Eski jti artık iptal + grace işaretli; yeni refresh farklı jti taşır.
    assert await revocation.is_user_revoked(old_jti) is True
    assert await revocation.in_rotation_grace(old_jti) is True
    new_jti = security.decode_token(tokens.refresh_token)["jti"]
    assert new_jti != old_jti


async def test_refresh_reuse_outside_grace_bumps_token_version(fake_redis: _FakeRedis) -> None:
    tenant = uuid.uuid4()
    user = _FakeUser(uuid.uuid4(), "a@b.com", tv=0)
    svc = _make_service(user, tenant)
    token = _refresh_for(user, tenant)
    jti = security.decode_token(token)["jti"]
    # Zaten kullanılmış gibi iptal et; grace YOK → hırsızlık sayılmalı.
    await revocation.revoke_user_jti(jti, 60)

    with pytest.raises(TokenInvalidError):
        await svc.refresh(token)

    assert user.token_version == 1  # tüm oturumlar düşürüldü
    assert svc._session.commits == 1  # type: ignore[attr-defined]


async def test_refresh_reuse_within_grace_does_not_bump(fake_redis: _FakeRedis) -> None:
    tenant = uuid.uuid4()
    user = _FakeUser(uuid.uuid4(), "a@b.com", tv=0)
    svc = _make_service(user, tenant)
    token = _refresh_for(user, tenant)
    jti = security.decode_token(token)["jti"]
    await revocation.revoke_user_jti(jti, 60)
    await revocation.mark_rotation_grace(jti, 10)  # eşzamanlı yenileme → benign

    with pytest.raises(TokenInvalidError):
        await svc.refresh(token)

    assert user.token_version == 0  # nuke YOK


async def test_refresh_rejects_token_version_mismatch(fake_redis: _FakeRedis) -> None:
    tenant = uuid.uuid4()
    user = _FakeUser(uuid.uuid4(), "a@b.com", tv=1)  # güncel çağ = 1
    svc = _make_service(user, tenant)
    stale = _refresh_for(user, tenant, tv=0)  # eski çağ = 0

    with pytest.raises(TokenInvalidError):
        await svc.refresh(stale)


# ── Aşama 4: refresh cookie taşıması (web vs mobil/eski) ──────────────────────
class _FakeRequest:
    def __init__(self, headers: dict | None = None, cookies: dict | None = None) -> None:
        self.headers = headers or {}
        self.cookies = cookies or {}


def _tokens() -> TokenResponse:
    return TokenResponse(
        access_token="acc", refresh_token="ref", must_change_password=False,
        email_verified=True,
    )


def test_is_web_client() -> None:
    assert auth_cookies.is_web_client(_FakeRequest({"x-client-type": "web"})) is True
    assert auth_cookies.is_web_client(_FakeRequest({"x-client-type": "mobile"})) is False
    assert auth_cookies.is_web_client(_FakeRequest()) is False


def test_read_refresh_prefers_cookie() -> None:
    req = _FakeRequest(cookies={"refresh_token": "from-cookie"})
    assert auth_cookies.read_refresh_token(req, "from-body") == "from-cookie"
    assert auth_cookies.read_refresh_token(_FakeRequest(), "from-body") == "from-body"
    assert auth_cookies.read_refresh_token(_FakeRequest(), None) is None


def test_finalize_web_sets_cookie_and_blanks_body() -> None:
    req = _FakeRequest({"x-client-type": "web"})
    resp = Response()
    data = auth_cookies.finalize_token_response(req, resp, _tokens())
    assert data["refresh_token"] == ""  # gövdede taşınmaz
    set_cookie = resp.headers.get("set-cookie", "")
    assert "refresh_token=ref" in set_cookie
    assert "httponly" in set_cookie.lower()


def test_finalize_non_web_returns_body_no_cookie() -> None:
    req = _FakeRequest({"x-client-type": "mobile"})
    resp = Response()
    data = auth_cookies.finalize_token_response(req, resp, _tokens())
    assert data["refresh_token"] == "ref"  # mobil: gövdede
    assert resp.headers.get("set-cookie") is None


# ── Brute-force koruması: Redis progresif kilit (endpoint check_email_lockout ile eşleşir) ──
# NOT: Aktif login Redis tabanlı login_rate_limiter kullanır (DB failed_attempts DEĞİL).
#      Bu yüzden login_rate_limiter'ın Redis'i (app.db.redis._redis_pool) sahte istemciyle
#      değiştirilir. Bkz. fix(guvenlik/N2): merge'de oluşan çift login tekleştirildi.
_CORRECT_PW = "Correct1!aA"
_SCHEMA = "tenant_x"
_EMAIL = "a@b.com"
_TEMP_LOCK_1_THRESHOLD = get_settings().LOGIN_FAIL_THRESHOLD_TEMP_LOCK_1


def _login_user() -> _FakeUser:
    return _FakeUser(
        uuid.uuid4(), _EMAIL, hashed_password=security.hash_password(_CORRECT_PW),
    )


@pytest.fixture
def login_rl_redis(monkeypatch: pytest.MonkeyPatch) -> _FakeRedis:
    """login_rate_limiter'ın kullandığı app.db.redis havuzunu sahte Redis ile değiştirir."""
    import app.db.redis as app_redis

    fake = _FakeRedis()
    monkeypatch.setattr(app_redis, "_redis_pool", fake)
    return fake


async def test_login_wrong_password_increments_counter(login_rl_redis: _FakeRedis) -> None:
    user = _login_user()
    svc = _make_service(user, uuid.uuid4())
    with pytest.raises(InvalidCredentialsError):
        await svc.login(_EMAIL, "wrong")
    assert login_rl_redis.store.get(f"rl:fail:{_SCHEMA}:{_EMAIL}") == "1"


async def test_login_locks_after_threshold(login_rl_redis: _FakeRedis) -> None:
    user = _login_user()
    svc = _make_service(user, uuid.uuid4())
    # Eşiğin bir altına kadar sadece geçersiz kimlik.
    for _ in range(_TEMP_LOCK_1_THRESHOLD - 1):
        with pytest.raises(InvalidCredentialsError):
            await svc.login(_EMAIL, "wrong")
    # Eşikte geçici kilit devreye girer.
    with pytest.raises(AccountLockedError):
        await svc.login(_EMAIL, "wrong")


async def test_login_rejects_when_locked_even_with_correct_password(
    login_rl_redis: _FakeRedis,
) -> None:
    user = _login_user()
    user.is_locked = True  # kalıcı DB bloke
    svc = _make_service(user, uuid.uuid4())
    with pytest.raises(AccountLockedError):
        await svc.login(_EMAIL, _CORRECT_PW)  # doğru şifre bile bloke iken reddedilir


async def test_login_success_resets_counter(login_rl_redis: _FakeRedis) -> None:
    user = _login_user()
    svc = _make_service(user, uuid.uuid4())
    with pytest.raises(InvalidCredentialsError):
        await svc.login(_EMAIL, "wrong")  # sayaç = 1
    tokens = await svc.login(_EMAIL, _CORRECT_PW)  # başarı → sayaç sıfırlanır
    assert tokens.access_token
    assert login_rl_redis.store.get(f"rl:fail:{_SCHEMA}:{_EMAIL}") is None


# ── Aşama 5: standart claim sertleştirmesi (iss/aud/iat/nbf) ──────────────────
def _raw_encode(claims: dict) -> str:
    return jwt.encode(
        claims,
        security._settings.JWT_SECRET_KEY,
        algorithm=security._settings.JWT_ALGORITHM,
    )


def test_new_token_has_standard_claims() -> None:
    p = security.decode_token(security.create_access_token(_payload()))
    assert p["iss"] == security._settings.JWT_ISSUER
    assert p["aud"] == security._settings.JWT_AUDIENCE
    assert "iat" in p and "nbf" in p


def test_decode_rejects_wrong_issuer() -> None:
    future = datetime.now(timezone.utc) + timedelta(minutes=5)
    token = _raw_encode({"sub": "u1", "type": "access", "exp": future, "iss": "evil"})
    with pytest.raises(jwt.InvalidIssuerError):
        security.decode_token(token)


def test_decode_rejects_wrong_audience() -> None:
    future = datetime.now(timezone.utc) + timedelta(minutes=5)
    token = _raw_encode({"sub": "u1", "type": "access", "exp": future, "aud": "evil"})
    with pytest.raises(jwt.InvalidAudienceError):
        security.decode_token(token)


def test_decode_accepts_legacy_token_without_iss_aud() -> None:
    # Aşama 5 öncesi token: yalnız exp/type/sub taşır → geçişte kabul edilmeli.
    future = datetime.now(timezone.utc) + timedelta(minutes=5)
    token = _raw_encode({"sub": "u1", "type": "access", "exp": future})
    p = security.decode_token(token)
    assert p["sub"] == "u1"
    assert "iss" not in p and "aud" not in p


def test_decode_rejects_expired_token() -> None:
    past = datetime.now(timezone.utc) - timedelta(hours=1)
    token = _raw_encode({"sub": "u1", "type": "access", "exp": past})
    with pytest.raises(jwt.ExpiredSignatureError):
        security.decode_token(token)


def test_decode_requires_exp() -> None:
    token = _raw_encode({"sub": "u1", "type": "access"})  # exp yok
    with pytest.raises(jwt.MissingRequiredClaimError):
        security.decode_token(token)
