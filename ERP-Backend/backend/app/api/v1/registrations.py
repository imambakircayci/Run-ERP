from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.registration import SignupRequest, SignupResponse, SignupTenantInfo
from app.services.registration_service import RegistrationService

router = APIRouter()


def _client_ip(request: Request) -> str | None:
    """İstemci IP'si — nginx arkasında X-Forwarded-For ilk değeri kullanılır."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64] or None
    return request.client.host if request.client else None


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
