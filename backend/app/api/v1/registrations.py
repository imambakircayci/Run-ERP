import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import verify_system_api_key
from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.registration import (
    RegistrationCreate,
    RegistrationListItem,
    RegistrationResponse,
    RegistrationStatusUpdate,
)
from app.services.registration_service import RegistrationService

router = APIRouter()


@router.post("", response_model=APIResponse)
async def create_registration(
    body: RegistrationCreate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Herkese açık şirket başvuru endpoint'i. Auth gerektirmez."""
    service = RegistrationService(session)
    registration = await service.create_registration(body)
    return APIResponse(
        message="Başvurunuz başarıyla alındı. En kısa sürede sizinle iletişime geçeceğiz.",
        data=RegistrationResponse.model_validate(registration).model_dump(mode="json"),
    )


@router.get(
    "",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def list_registrations(
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Tüm başvuruları listeler. System API Key gerektirir."""
    service = RegistrationService(session)
    registrations = await service.list_registrations()
    return APIResponse(
        data=[
            RegistrationListItem.model_validate(r).model_dump(mode="json")
            for r in registrations
        ],
    )


@router.patch(
    "/{registration_id}",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def update_registration_status(
    registration_id: uuid.UUID,
    body: RegistrationStatusUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Başvuruyu onaylar veya reddeder. System API Key gerektirir."""
    service = RegistrationService(session)
    registration = await service.update_status(registration_id, body)
    status_text = "onaylandı" if registration.status == "approved" else "reddedildi"
    return APIResponse(
        message=f"Başvuru {status_text}.",
        data=RegistrationResponse.model_validate(registration).model_dump(mode="json"),
    )
