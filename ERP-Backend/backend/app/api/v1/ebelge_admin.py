"""Admin panel — e-Belge yönetimi.

İki katman:
- Entegratörler (PUBLIC): platformun anlaştığı e-Belge sağlayıcıları (NES, Logo…).
  Birden çok sağlayıcı ve/veya aynı sağlayıcıdan çok hesap tanımlanabilir.
- Şirket atamaları (tenant şeması): her şirket bir entegratör seçer ve gerekirse
  o entegratör için kendi kimliğini girer (entegratör varsayılanını override eder).

NES kimlik bilgileri .env'de tutulmaz; gizli alanlar şifreli saklanır. Tüm uçlar
System API Key (`X-System-API-Key`) ile korunur.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin_permission
from app.core.auth import rbac
from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.ebelge_providers import providers_payload
from app.core.exceptions import ERPException
from app.db.session import get_db_session
from app.models.ebelge_integrator import EBelgeIntegrator
from app.models.tenant import Tenant
from app.schemas.common import APIResponse
from app.schemas.ebelge import (
    EBelgeIntegratorCreate,
    EBelgeIntegratorUpdate,
    EBelgeSettingsUpdate,
)
from app.services.ebelge_connection_service import resolve_effective, test_connection
from app.services.ebelge_integrator_service import EBelgeIntegratorService
from app.services.ebelge_settings_service import EBelgeSettingsService

router = APIRouter()


async def _resolve_schema(session: AsyncSession, tenant_id: uuid.UUID) -> str:
    """Tenant id'yi doğrular ve session'ın search_path'ini o şemaya ayarlar."""
    tenant = (
        await session.execute(select(Tenant).where(Tenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise ERPException(status_code=404, detail="Şirket bulunamadı.")
    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise ERPException(status_code=400, detail="Şirket şeması doğrulanamadı.")
    await session.execute(text(f'SET search_path TO "{tenant.schema_name}", public'))
    return tenant.schema_name


# ─────────────────────────── Sağlayıcı kataloğu ───────────────────────────

@router.get(
    "/ebelge/providers",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def list_ebelge_providers() -> APIResponse:
    return APIResponse(data=providers_payload())


# ─────────────────────────── Entegratörler (public) ───────────────────────────

@router.get(
    "/ebelge/integrators",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def list_integrators(session: AsyncSession = Depends(get_db_session)) -> APIResponse:
    svc = EBelgeIntegratorService(session)
    rows = await svc.list_all()
    return APIResponse(data=[svc.to_response(r) for r in rows])


@router.post(
    "/ebelge/integrators",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_EBELGE_MANAGE))],
)
async def create_integrator(
    body: EBelgeIntegratorCreate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    svc = EBelgeIntegratorService(session)
    row = await svc.create(body)
    return APIResponse(message="Entegratör oluşturuldu.", data=svc.to_response(row))


@router.get(
    "/ebelge/integrators/{integrator_id}",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def get_integrator(
    integrator_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    svc = EBelgeIntegratorService(session)
    row = await svc.get_or_404(integrator_id)
    return APIResponse(data=svc.to_response(row))


@router.put(
    "/ebelge/integrators/{integrator_id}",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_EBELGE_MANAGE))],
)
async def update_integrator(
    integrator_id: uuid.UUID,
    body: EBelgeIntegratorUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    svc = EBelgeIntegratorService(session)
    row = await svc.update(integrator_id, body)
    return APIResponse(message="Entegratör güncellendi.", data=svc.to_response(row))


@router.delete(
    "/ebelge/integrators/{integrator_id}",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_EBELGE_MANAGE))],
)
async def delete_integrator(
    integrator_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    svc = EBelgeIntegratorService(session)
    await svc.delete(integrator_id)
    return APIResponse(message="Entegratör silindi.", data=None)


@router.post(
    "/ebelge/integrators/{integrator_id}/test-connection",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_EBELGE_MANAGE))],
)
async def test_integrator_connection(
    integrator_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Entegratörün kendi (varsayılan) kimliğiyle NES bağlantısını test eder."""
    integrator = await EBelgeIntegratorService(session).get_or_404(integrator_id)
    result = await test_connection(resolve_effective(integrator, None))
    return APIResponse(message=result.message, data=result.as_dict())


# ─────────────────────── Şirket atamaları (tenant şeması) ───────────────────────

@router.get(
    "/tenants/{tenant_id}/ebelge-settings",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_TENANT_VIEW))],
)
async def get_ebelge_settings(
    tenant_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    await _resolve_schema(session, tenant_id)
    svc = EBelgeSettingsService(session)
    row = await svc.get_or_create_defaults()
    return APIResponse(data=svc.to_response(row))


@router.put(
    "/tenants/{tenant_id}/ebelge-settings",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_EBELGE_MANAGE))],
)
async def put_ebelge_settings(
    tenant_id: uuid.UUID,
    body: EBelgeSettingsUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    await _resolve_schema(session, tenant_id)
    # Seçilen entegratörün varlığını doğrula (public.ebelge_integrators).
    if "integrator_id" in body.model_fields_set and body.integrator_id is not None:
        exists = (
            await session.execute(
                select(EBelgeIntegrator.id).where(EBelgeIntegrator.id == body.integrator_id)
            )
        ).scalar_one_or_none()
        if exists is None:
            raise ERPException(status_code=400, detail="Seçilen entegratör bulunamadı.")
    svc = EBelgeSettingsService(session)
    row = await svc.patch(body)
    return APIResponse(message="e-Belge ayarları güncellendi.", data=svc.to_response(row))


@router.post(
    "/tenants/{tenant_id}/ebelge-settings/test-connection",
    response_model=APIResponse,
    dependencies=[Depends(require_admin_permission(rbac.PERM_EBELGE_MANAGE))],
)
async def test_tenant_connection(
    tenant_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Şirketin efektif kimliğiyle (override → entegratör varsayılanı) bağlantıyı test eder."""
    await _resolve_schema(session, tenant_id)
    settings = await EBelgeSettingsService(session).get_or_create_defaults()
    if settings.integrator_id is None:
        return APIResponse(
            message="Bu şirkete entegratör atanmamış.",
            data={"ok": False, "message": "Bu şirkete entegratör atanmamış."},
        )
    integrator = await session.get(EBelgeIntegrator, settings.integrator_id)
    if integrator is None:
        return APIResponse(
            message="Atanan entegratör bulunamadı.",
            data={"ok": False, "message": "Atanan entegratör bulunamadı."},
        )
    result = await test_connection(resolve_effective(integrator, settings))
    return APIResponse(message=result.message, data=result.as_dict())
