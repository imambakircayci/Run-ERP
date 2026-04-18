from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.registration import SignupRequest, SignupResponse, SignupTenantInfo
from app.services.registration_service import RegistrationService

router = APIRouter()


@router.post("", response_model=APIResponse)
async def signup(
    body: SignupRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Şirket kaydı: tenant oluşturur; şifre istek gövdesindedir, e-posta gönderilmez."""
    service = RegistrationService(session)
    tenant = await service.signup(body)
    payload = SignupResponse(
        tenant=SignupTenantInfo.model_validate(tenant),
    )
    return APIResponse(
        message="Hesabınız oluşturuldu. Giriş için belirlediğiniz şifreyi kullanabilirsiniz.",
        data=payload.model_dump(mode="json"),
    )
