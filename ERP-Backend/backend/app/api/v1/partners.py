"""Partner (iş ortağı / cari) uçları.

Tenant verisi ``X-Tenant-ID`` başlığı ile seçilir; ``get_tenant_session`` ilgili
PostgreSQL ``search_path`` değerini tenant şemasına ayarlar. Böylece sorgular
yalnızca o şirketin ``partners`` tablosuna gider — başka tenant kayıtları
erişilemez. Silme yok; pasifleştirme ``PATCH`` ile ``status=PASSIVE`` yapılır.
"""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_any_permission, require_permission
from app.core.permissions import (
    CARI_CREATE,
    CARI_STATUS,
    CARI_UPDATE,
    CARI_VIEW,
    VOUCHER_ENTRY_VIEW,
)
from app.core.exceptions import DuplicateRecordError, ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.partner import PartnerCreate, PartnerPatch, PartnerResponse
from app.services.partner_code_setting_service import PartnerCodeSettingService
from app.services.partner_service import PartnerService
from app.services.voucher_entry_service import VoucherEntryService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_partners(
    skip: int = 0,
    limit: int = 200,
    status: str | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(CARI_VIEW)),
) -> APIResponse:
    service = PartnerService(session)
    rows = await service.list_partners(skip=skip, limit=limit, status=status)
    return APIResponse(
        data=[r.model_dump(mode="json") for r in rows],
    )


@router.get("/next-code", response_model=APIResponse)
async def get_next_partner_code(
    group_code: str | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(CARI_VIEW)),
) -> APIResponse:
    preview = await PartnerCodeSettingService(session).preview_next_code(group_code)
    return APIResponse(data=preview.model_dump(mode="json"))


@router.get("/voucher-balance-summary", response_model=APIResponse)
async def partner_voucher_balance_summary(
    partner_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_any_permission(CARI_VIEW, VOUCHER_ENTRY_VIEW)),
) -> APIResponse:
    """Onaylı fişler üzerinden cari bazında borç / alacak / net bakiye özetleri."""
    raw = await VoucherEntryService(session).partner_voucher_balance_rows(partner_id=partner_id)
    data = [
        {
            "partner_id": str(r["partner_id"]),
            "borc_total": str(r["borc_total"]),
            "alacak_total": str(r["alacak_total"]),
            "bakiye": str(r["bakiye"]),
        }
        for r in raw
    ]
    return APIResponse(data=data)


@router.get("/{partner_id}/voucher-balance-lines", response_model=APIResponse)
async def partner_voucher_balance_lines(
    partner_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Onaylı fişlerde seçili carinin borç/alacak/net dağılımı (fiş listesi)."""
    raw = await VoucherEntryService(session).partner_voucher_balance_lines(partner_id=partner_id)
    data = [
        {
            "voucher_id": str(r["voucher_id"]),
            "document_date": r["document_date"].isoformat(),
            "fiscal_year": r["fiscal_year"],
            "series_code": r["series_code"],
            "document_number_10": r["document_number_10"],
            "voucher_type": r["voucher_type"],
            "header_text": r["header_text"],
            "currency_code": r["currency_code"],
            "amount_local": str(r["amount_local"]),
            "borc_local": str(r["borc_local"]),
            "alacak_local": str(r["alacak_local"]),
            "net_local": str(r["net_local"]),
        }
        for r in raw
    ]
    return APIResponse(data=data)


@router.get("/{partner_id}", response_model=APIResponse)
async def get_partner(
    partner_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(CARI_VIEW)),
) -> APIResponse:
    service = PartnerService(session)
    row = await service.get_partner(partner_id)
    if not row:
        raise ERPException(status_code=404, detail="Partner bulunamadı.")
    return APIResponse(data=row.model_dump(mode="json"))


@router.post("", response_model=APIResponse)
async def create_partner(
    body: PartnerCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(CARI_CREATE)),
) -> APIResponse:
    service = PartnerService(session)
    try:
        row = await service.create_partner(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    except DuplicateRecordError:
        raise
    return APIResponse(
        message="Partner kaydı oluşturuldu.",
        data=row.model_dump(mode="json"),
    )


@router.put("/{partner_id}", response_model=APIResponse)
async def replace_partner(
    partner_id: uuid.UUID,
    body: PartnerCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(CARI_UPDATE)),
) -> APIResponse:
    """Cari kartının tamamını günceller (oluşturma ile aynı doğrulama kuralları)."""
    service = PartnerService(session)
    try:
        row = await service.replace_partner(partner_id, body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    except DuplicateRecordError:
        raise
    if not row:
        raise ERPException(status_code=404, detail="Partner bulunamadı.")
    return APIResponse(
        message="Partner kaydı güncellendi.",
        data=row.model_dump(mode="json"),
    )


@router.patch("/{partner_id}", response_model=APIResponse)
async def patch_partner(
    partner_id: uuid.UUID,
    body: PartnerPatch,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(
        require_permission(CARI_STATUS),
    ),
) -> APIResponse:
    service = PartnerService(session)
    try:
        row = await service.patch_partner(partner_id, body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    if not row:
        raise ERPException(status_code=404, detail="Partner bulunamadı.")
    return APIResponse(
        message="Partner güncellendi.",
        data=row.model_dump(mode="json"),
    )
