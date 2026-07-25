import uuid
from datetime import date
from pydantic import BaseModel
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin_permission
from app.core.auth import rbac
from app.core.exceptions import ERPException
from app.core.navigation_catalog import get_all_route_ids
from app.core.security import create_access_token
from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.general_bank_code import (
    GeneralBankCodeCreate,
    GeneralBankCodeDeleteQuery,
    GeneralBankCodePutBody,
    GeneralBankCodeUpdate,
)
from app.schemas.exchange_rate import (
    ExchangeRateDateResponse,
    ExchangeRateListQuery,
    ExchangeRatePullRequest,
)
from app.schemas.partner_code_setting import PartnerCodeSettingsUpdateRequest
from app.schemas.tenant import (
    TenantCreate,
    TenantResponse,
    TenantScreenOverrideResponse,
    TenantScreenOverrideUpdate,
)
from app.services.general_bank_code_service import GeneralBankCodeService
from app.services.partner_code_setting_service import PartnerCodeSettingService
from app.services.tcmb_exchange_rate_service import TcmbExchangeRateService
from app.services.tenant_service import TenantService

router = APIRouter()


class AdminLoginRequest(BaseModel):
    system_key: str


async def _get_default_route_ids_for_tenant(
    tenant_id: uuid.UUID,
    session: AsyncSession,
) -> list[str]:
    del tenant_id, session
    return sorted(get_all_route_ids())


@router.post("/login", response_model=APIResponse)
async def admin_login(body: AdminLoginRequest) -> APIResponse:
    """System API Key ile admin girişi. Doğruysa admin JWT döndürür."""
    from app.core.config import get_settings
    settings = get_settings()

    if body.system_key.strip() != settings.SYSTEM_API_KEY:
        from app.core.exceptions import SystemAPIKeyError
        raise SystemAPIKeyError()

    token = create_access_token(
        payload={"sub": "system-admin", "role": "admin"},
    )
    return APIResponse(
        message="Admin girişi başarılı.",
        data={"access_token": token, "token_type": "bearer"},
    )


@router.post(
    "/tenants",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_MANAGE))],
)
async def admin_create_tenant(
    body: TenantCreate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Admin panelinden tenant oluşturur. System API Key gerektirir."""
    service = TenantService(session)
    tenant = await service.create_tenant(body)
    return APIResponse(
        message="Tenant başarıyla oluşturuldu.",
        data=TenantResponse.model_validate(tenant).model_dump(mode="json"),
    )


@router.get(
    "/tenants/{tenant_id}/screen-overrides",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def get_tenant_screen_overrides(
    tenant_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = TenantService(session)
    route_ids = await service.get_screen_override_route_ids(tenant_id)
    if route_ids is None:
        raise ERPException(status_code=404, detail="Tenant bulunamadı.")
    default_route_ids = await _get_default_route_ids_for_tenant(tenant_id, session)
    uses_package_defaults = len(route_ids) == 0
    effective_route_ids = default_route_ids if uses_package_defaults else route_ids
    return APIResponse(
        data=TenantScreenOverrideResponse(
            tenant_id=tenant_id,
            screen_override_route_ids=route_ids,
            default_route_ids=default_route_ids,
            effective_route_ids=effective_route_ids,
            uses_package_defaults=uses_package_defaults,
        ).model_dump(mode="json"),
    )


@router.patch(
    "/tenants/{tenant_id}/screen-overrides",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_SETTINGS_MANAGE))],
)
async def patch_tenant_screen_overrides(
    tenant_id: uuid.UUID,
    body: TenantScreenOverrideUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    allowed_route_ids = get_all_route_ids()
    invalid_route_ids = [
        route_id for route_id in body.screen_override_route_ids if route_id not in allowed_route_ids
    ]
    if invalid_route_ids:
        raise ERPException(
            status_code=400,
            detail=f"Geçersiz route id: {', '.join(invalid_route_ids[:5])}",
        )

    service = TenantService(session)
    tenant = await service.update_screen_override_route_ids(
        tenant_id,
        body.screen_override_route_ids,
    )
    if tenant is None:
        raise ERPException(status_code=404, detail="Tenant bulunamadı.")
    default_route_ids = await _get_default_route_ids_for_tenant(tenant.id, session)
    configured_route_ids = list(tenant.screen_override_route_ids or [])
    uses_package_defaults = len(configured_route_ids) == 0
    effective_route_ids = default_route_ids if uses_package_defaults else configured_route_ids
    return APIResponse(
        message="Şirket ekran override ayarları güncellendi.",
        data=TenantScreenOverrideResponse(
            tenant_id=tenant.id,
            screen_override_route_ids=configured_route_ids,
            default_route_ids=default_route_ids,
            effective_route_ids=effective_route_ids,
            uses_package_defaults=uses_package_defaults,
        ).model_dump(mode="json"),
    )


@router.get(
    "/partner-code-settings",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def list_partner_code_settings(
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    rows = await PartnerCodeSettingService(session).list_settings()
    return APIResponse(data=[row.model_dump(mode="json") for row in rows])


@router.put(
    "/partner-code-settings",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_SETTINGS_MANAGE))],
)
async def save_partner_code_settings(
    body: PartnerCodeSettingsUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    rows = await PartnerCodeSettingService(session).save_settings(body.items)
    return APIResponse(
        message="Partner kodu uyarlamaları güncellendi.",
        data=[row.model_dump(mode="json") for row in rows],
    )


@router.get(
    "/general-bank-codes",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def list_general_bank_codes(
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    rows = await GeneralBankCodeService(session).list_all()
    return APIResponse(data=[row.model_dump(mode="json") for row in rows])


@router.post(
    "/general-bank-codes",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_SETTINGS_MANAGE))],
)
async def create_general_bank_code(
    body: GeneralBankCodeCreate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    row = await GeneralBankCodeService(session).create(body)
    return APIResponse(message="Banka kodu kaydı oluşturuldu.", data=row.model_dump(mode="json"))


@router.put(
    "/general-bank-codes",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_SETTINGS_MANAGE))],
)
async def update_general_bank_code(
    body: GeneralBankCodePutBody,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    patch = GeneralBankCodeUpdate.model_validate(
        body.model_dump(exclude={"bankcode", "bank"}, exclude_unset=True),
    )
    row = await GeneralBankCodeService(session).update(body.bankcode, body.bank, patch)
    return APIResponse(message="Banka kodu güncellendi.", data=row.model_dump(mode="json"))


@router.delete(
    "/general-bank-codes",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_SETTINGS_MANAGE))],
)
async def delete_general_bank_code(
    bankcode: str = Query(..., min_length=1, max_length=5),
    bank: str = Query(..., min_length=1, max_length=4),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    key = GeneralBankCodeDeleteQuery(bankcode=bankcode, bank=bank)
    await GeneralBankCodeService(session).delete(key.bankcode, key.bank)
    return APIResponse(message="Banka kodu silindi.", data=None)


@router.get(
    "/exchange-rates",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def list_admin_exchange_rates(
    report_date: date = Query(..., alias="date"),
    currency_code: str | None = Query(default=None, min_length=3, max_length=3),
    max_fallback_days: int = Query(default=7, ge=0, le=14),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    query = ExchangeRateListQuery(
        date=report_date,
        currency_code=currency_code,
        max_fallback_days=max_fallback_days,
    )
    result = await TcmbExchangeRateService(session).get_rates_by_date(
        requested_date=query.date,
        currency_code=query.currency_code,
        max_fallback_days=query.max_fallback_days,
    )
    payload = ExchangeRateDateResponse(
        requested_date=result.requested_date,
        resolved_date=result.resolved_date,
        used_fallback=result.used_fallback,
        rates=result.rates,
    ).model_dump(mode="json")
    return APIResponse(data=payload)


@router.post(
    "/exchange-rates/pull",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_SETTINGS_MANAGE))],
)
async def pull_admin_exchange_rates(
    body: ExchangeRatePullRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    result = await TcmbExchangeRateService(session).pull_and_upsert_for_date(
        requested_date=body.date,
        max_fallback_days=body.max_fallback_days,
    )
    payload = ExchangeRateDateResponse(
        requested_date=result.requested_date,
        resolved_date=result.resolved_date,
        used_fallback=result.used_fallback,
        rates=result.rates,
    ).model_dump(mode="json")
    message = "TCMB kurları başarıyla güncellendi."
    return APIResponse(message=message, data=payload)


