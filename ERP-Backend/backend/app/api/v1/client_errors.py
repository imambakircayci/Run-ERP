"""Ön yüz hata bildirimi — `POST /api/v1/client-errors`.

Tarayıcıda patlayan bir React hatası bugüne kadar yalnız kullanıcının konsolunda
kalıyordu. Bu uç, ön yüz hatalarını da `error_log`'a taşır; `request_id` verilirse hata
ilgili sunucu isteğiyle aynı zaman çizelgesinde görünür.

Kimlik doğrulaması zorunludur (kim, hangi tenant) ve kullanıcı başına dakikalık kota
uygulanır — hatalı bir bileşen sonsuz döngüye girip tabloyu şişirmemeli.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.exceptions import RateLimitExceededError
from app.db.redis import get_redis
from app.models.user import User
from app.schemas.common import APIResponse
from app.services.error_log_service import record_client_error

router = APIRouter()
_settings = get_settings()


class ClientErrorRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    stack: str | None = Field(default=None, max_length=20_000)
    path: str | None = Field(default=None, max_length=512)
    #: İlgili sunucu isteğinin korelasyon kimliği (varsa).
    request_id: str | None = Field(default=None, max_length=32)
    #: Hatanın çıktığı bileşen/ekran — gruplamayı anlamlı kılar.
    component: str | None = Field(default=None, max_length=128)
    #: Kullanıcının bulunduğu ekran yolu; verilmezse `path` kullanılır.
    screen_path: str | None = Field(default=None, max_length=512)
    extra: dict | None = None


async def _check_quota(user_id: str) -> None:
    """Kullanıcı başına dakikalık bildirim kotası (sonsuz döngü koruması)."""
    redis = get_redis()
    key = f"rl:client-errors:{user_id}"
    count = await redis.incr(key)
    if count == 1:
        await redis.expire(key, 60)
    if count > _settings.CLIENT_ERROR_RATE_LIMIT_PER_MINUTE:
        raise RateLimitExceededError(retry_after=max(await redis.ttl(key), 1))


@router.post("", response_model=APIResponse)
async def report_client_error(
    request: Request,
    body: ClientErrorRequest,
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    await _check_quota(str(current_user.id))

    state = request.scope.get("state") or {}
    await record_client_error(
        message=body.message,
        stack=body.stack,
        path=body.path,
        request_id=body.request_id,
        component=body.component,
        tenant_id=state.get("tenant_id"),
        user_id=current_user.id,
        user_email=current_user.email,
        user_agent=request.headers.get("user-agent"),
        screen_path=body.screen_path,
        extra=body.extra,
    )
    return APIResponse(success=True, message="Hata kaydı alındı.")
