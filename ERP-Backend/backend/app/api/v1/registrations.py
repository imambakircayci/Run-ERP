from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.registration import SignupRequest, SignupResponse, SignupTenantInfo
from app.services.registration_service import RegistrationService
from app.services.signup_rate_limiter import check_signup_rate_limit

router = APIRouter()


def _client_ip(request: Request) -> str | None:
    """İstemci IP'si — nginx arkasında X-Forwarded-For ilk değeri kullanılır (audit için)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64] or None
    return request.client.host if request.client else None


def _throttle_ip(request: Request) -> str:
    """Rate-limit anahtarı için GÜVENİLİR IP — nginx'in X-Real-IP'si ($remote_addr).

    X-Forwarded-For istemci tarafından değiştirilebildiğinden throttle'da kullanılmaz.
    """
    return request.headers.get("X-Real-IP") or (
        request.client.host if request.client else "unknown"
    )


@router.post("", response_model=APIResponse)
async def signup(
    body: SignupRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Şirket kaydı: tenant oluşturur; şifre istek gövdesindedir, e-posta gönderilmez.

    KVKK/sözleşme onayları, kayıt anının IP ve tarayıcı bilgisiyle birlikte
    denetlenebilir biçimde saklanır.
    """
    # M1: ağır şema-oluşturma işinden ÖNCE IP bazlı abuse throttle.
    await check_signup_rate_limit(_throttle_ip(request))

    service = RegistrationService(session)
    tenant = await service.signup(
        body,
        ip_address=_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    payload = SignupResponse(
        tenant=SignupTenantInfo.model_validate(tenant),
    )
    return APIResponse(
        message="Hesabınız oluşturuldu. Giriş için belirlediğiniz şifreyi kullanabilirsiniz.",
        data=payload.model_dump(mode="json"),
    )
