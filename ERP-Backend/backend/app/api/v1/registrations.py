import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import verify_system_api_key
from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.registration import (
    RegistrationApprovalResponse,
    RegistrationCreate,
    RegistrationListItem,
    RegistrationResponse,
    RegistrationStatusUpdate,
    TenantInfo,
)
from app.schemas.permission_package import PackageQuoteRequest, PackageQuoteResponse
from app.services.license_pricing_service import LicensePricingService
from app.services.permission_package_service import PermissionPackageService
from app.services.registration_service import RegistrationService
from app.services.tenant_license_service import TenantLicenseService

router = APIRouter()


def _build_registration_response(
    registration,
    quote,
) -> RegistrationResponse:
    payload = RegistrationResponse.model_validate(registration).model_dump()
    payload["package_selection"] = (
        PackageQuoteResponse.model_validate(quote) if quote else None
    )
    return RegistrationResponse(**payload)


def _build_registration_list_item(
    registration,
    quote,
) -> RegistrationListItem:
    payload = RegistrationListItem.model_validate(registration).model_dump()
    payload["package_selection"] = (
        PackageQuoteResponse.model_validate(quote) if quote else None
    )
    return RegistrationListItem(**payload)


def _build_tenant_info(tenant) -> TenantInfo | None:
    if not tenant:
        return None
    return TenantInfo(
        id=tenant.id,
        name=tenant.name,
        slug=tenant.slug,
        schema_name=tenant.schema_name,
        api_key=tenant.api_key,
        is_active=tenant.is_active,
        created_at=tenant.created_at,
        updated_at=tenant.updated_at,
    )


@router.get("/package-options", response_model=APIResponse)
async def list_registration_packages(
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    rows = await PermissionPackageService(session).list_packages(active_only=True)
    return APIResponse(data=[row.model_dump(mode="json") for row in rows])


@router.post("/price-preview", response_model=APIResponse)
async def preview_registration_package_price(
    body: PackageQuoteRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    quote = await LicensePricingService(session).preview_registration_quote(body)
    return APIResponse(data=quote.model_dump(mode="json"))


@router.post("", response_model=APIResponse)
async def create_registration(
    body: RegistrationCreate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Herkese açık şirket başvuru endpoint'i. Auth gerektirmez."""
    service = RegistrationService(session)
    registration = await service.create_registration(body)
    quote = await TenantLicenseService(session).get_registration_quote(registration.id)
    return APIResponse(
        message="Başvurunuz başarıyla alındı. En kısa sürede sizinle iletişime geçeceğiz.",
        data=_build_registration_response(registration, quote).model_dump(mode="json"),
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
    license_service = TenantLicenseService(session)
    rows = []
    for r in registrations:
        quote = await license_service.get_registration_quote(r.id)
        rows.append(
            _build_registration_list_item(r, quote).model_dump(mode="json"),
        )
    return APIResponse(
        data=rows,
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
    """Başvuruyu onaylar veya reddeder.

    Onay durumunda otomatik tenant oluşturulur ve geçici şifre döndürülür.
    System API Key gerektirir.
    """
    service = RegistrationService(session)
    result = await service.update_status(registration_id, body)
    license_service = TenantLicenseService(session)
    if result.tenant:
        await session.refresh(result.tenant)

    status_text = "onaylandı" if result.registration.status == "approved" else "reddedildi"

    registration_quote = await license_service.get_registration_quote(result.registration.id)
    response_data = RegistrationApprovalResponse(
        registration=_build_registration_response(result.registration, registration_quote),
        tenant=_build_tenant_info(result.tenant),
        generated_password=result.generated_password,
    )

    return APIResponse(
        message=f"Başvuru {status_text}.",
        data=response_data.model_dump(mode="json"),
    )
