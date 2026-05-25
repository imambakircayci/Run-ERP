import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, get_tenant_uuid
from app.core.exceptions import ERPException
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import (
    SalesOrderCreate,
    SalesOrderCreateFromQuote,
    SalesOrderUpdate,
    SalesReturnOrderDraftCreate,
)
from app.services.sales_order_service import SalesOrderService
from app.services.sales_return_order_service import SalesReturnOrderService
from app.services.sales_requirement_plan_service import SalesRequirementPlanService
from app.schemas.sales_requirement_plan import SalesRequirementPlanLinesPatch

router = APIRouter()


def get_sales_requirement_plan_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesRequirementPlanService:
    return SalesRequirementPlanService(session, tenant_id=get_tenant_uuid(request))


def get_sales_order_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesOrderService:
    return SalesOrderService(session, tenant_id=get_tenant_uuid(request))


def get_sales_return_order_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesReturnOrderService:
    return SalesReturnOrderService(session, tenant_id=get_tenant_uuid(request))


async def _order_api_dict(
    svc: SalesOrderService,
    h: SalesOrderHeader,
    *,
    enrich_return_caps: bool = True,
) -> dict:
    return await svc.to_header_response_dict(h, enrich_return_caps=enrich_return_caps)


@router.get("", response_model=APIResponse)
async def list_sales_orders(
    skip: int = 0,
    limit: int = 100,
    status: str | None = Query(
        default=None,
        description="Virgülle ayrılmış durumlar: DRAFT,CONFIRMED,...",
    ),
    partner_id: uuid.UUID | None = None,
    order_date_from: date | None = None,
    order_date_to: date | None = None,
    created_at_from: date | None = Query(None, description="Sistem kayıt tarihi (başlangıç, UTC gün başı)"),
    created_at_to: date | None = Query(None, description="Sistem kayıt tarihi (bitiş, UTC gün sonu)"),
    document_no: str | None = None,
    currency_code: str | None = None,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    statuses: list[str] | None = None
    if status and status.strip():
        statuses = [s.strip() for s in status.split(",") if s.strip()]
    rows = await svc.list_orders(
        skip=skip,
        limit=limit,
        statuses=statuses,
        partner_id=partner_id,
        order_date_from=order_date_from,
        order_date_to=order_date_to,
        created_at_from=created_at_from,
        created_at_to=created_at_to,
        document_no=document_no,
        currency_code=currency_code,
    )
    payload = [
        await _order_api_dict(
            svc,
            r,
            enrich_return_caps=(getattr(r, "order_kind", None) or "").strip().upper() == "RETURN",
        )
        for r in rows
    ]
    return APIResponse(data=payload)


@router.get("/flow-summary", response_model=APIResponse)
async def list_sales_orders_flow_summary(
    skip: int = 0,
    limit: int = 100,
    status: str | None = Query(
        default=None,
        description="Virgülle ayrılmış durumlar: DRAFT,CONFIRMED,...",
    ),
    partner_id: uuid.UUID | None = None,
    order_date_from: date | None = None,
    order_date_to: date | None = None,
    document_no: str | None = None,
    currency_code: str | None = None,
    delivery_note_policy: str | None = Query(
        default=None,
        description="REQUIRED veya NOT_USED",
    ),
    quote_reference: str | None = Query(None, description="Teklif referansı (içerir)"),
    order_kind: str | None = Query(
        default=None,
        description="NORMAL, RETURN veya boş (her ikisi)",
    ),
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Liste ekranı: sipariş + teslimat/fatura/e-fatura akış özeti."""
    statuses: list[str] | None = None
    if status and status.strip():
        statuses = [s.strip() for s in status.split(",") if s.strip()]
    rows = await svc.list_orders_flow_summary(
        skip=skip,
        limit=limit,
        statuses=statuses,
        partner_id=partner_id,
        order_date_from=order_date_from,
        order_date_to=order_date_to,
        document_no=document_no,
        currency_code=currency_code,
        delivery_note_policy=delivery_note_policy,
        quote_reference=quote_reference,
        order_kind=order_kind,
    )
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/{order_id}/return-credit-context", response_model=APIResponse)
async def get_sales_order_return_credit_context(
    order_id: uuid.UUID,
    credit_note_id: uuid.UUID | None = Query(
        default=None,
        description="Düzenlenen iade faturası taslağı (idr); açık miktar bu taslak hariç hesaplanır.",
    ),
    svc: SalesReturnOrderService = Depends(get_sales_return_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    payload = await svc.get_return_credit_context(order_id, exclude_credit_note_id=credit_note_id)
    return APIResponse(data=payload.model_dump(mode="json"))


@router.get("/{order_id}/requirement-plan", response_model=APIResponse)
async def get_sales_order_requirement_plan(
    order_id: uuid.UUID,
    refresh: bool = Query(default=False, description="Taslak planı BOM/stok yeniden hesaplar."),
    svc: SalesRequirementPlanService = Depends(get_sales_requirement_plan_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    data = await svc.detail(order_id, refresh=refresh)
    return APIResponse(data=data.model_dump(mode="json"))


@router.put("/{order_id}/requirement-plan/lines", response_model=APIResponse)
async def patch_sales_order_requirement_plan_lines(
    order_id: uuid.UUID,
    body: SalesRequirementPlanLinesPatch,
    svc: SalesRequirementPlanService = Depends(get_sales_requirement_plan_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    data = await svc.patch_lines(order_id, body)
    return APIResponse(message="Plan satırı güncellendi.", data=data.model_dump(mode="json"))


@router.post("/{order_id}/requirement-plan/approve", response_model=APIResponse)
async def approve_sales_order_requirement_plan(
    order_id: uuid.UUID,
    svc: SalesRequirementPlanService = Depends(get_sales_requirement_plan_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    data = await svc.approve(order_id, user_id=current_user.id)
    return APIResponse(message="İhtiyaç planı onaylandı.", data=data.model_dump(mode="json"))


@router.get("/{order_id}", response_model=APIResponse)
async def get_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.get(order_id)
    if not row:
        raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
    return APIResponse(data=await _order_api_dict(svc, row))


@router.post("", response_model=APIResponse)
async def create_sales_order(
    body: SalesOrderCreate,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create(body, user_id=current_user.id)
    return APIResponse(message="Satış siparişi oluşturuldu.", data=await _order_api_dict(svc, row))


@router.put("/{order_id}", response_model=APIResponse)
async def update_sales_order(
    order_id: uuid.UUID,
    body: SalesOrderUpdate,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.update(order_id, body, user_id=current_user.id)
    return APIResponse(message="Satış siparişi güncellendi.", data=await _order_api_dict(svc, row))


@router.post("/from-quote", response_model=APIResponse)
async def create_sales_order_from_quote(
    body: SalesOrderCreateFromQuote,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create_from_quote(body, user_id=current_user.id)
    return APIResponse(message="Tekliften satış siparişi oluşturuldu.", data=await _order_api_dict(svc, row))


@router.post("/return-draft", response_model=APIResponse)
async def create_return_sales_order_draft(
    body: SalesReturnOrderDraftCreate,
    svc: SalesReturnOrderService = Depends(get_sales_return_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create_return_order_draft_from_invoice(body, user_id=current_user.id)
    return APIResponse(message="İade siparişi taslağı oluşturuldu.", data=await _order_api_dict(svc, row))


@router.post("/{order_id}/confirm", response_model=APIResponse)
async def confirm_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.confirm(order_id, user_id=current_user.id)
    return APIResponse(
        message="Sipariş onaylandı; stok rezervasyonu, SAT ve planlı üretim emirleri otomatik işlendi.",
        data=await _order_api_dict(svc, row),
    )


@router.post("/{order_id}/cancel", response_model=APIResponse)
async def cancel_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.revoke_confirmation(order_id, user_id=current_user.id)
    return APIResponse(
        message=(
            "Onay iptal edildi; sipariş taslak durumuna döndü. "
            "Satın alma talepleri (SAS bağlantısı olmayanlar), planlı üretim emirleri ve ihtiyaç planı taslağı sıfırlandı; "
            "rezervasyonlar güncellendi."
        ),
        data=await _order_api_dict(svc, row),
    )


@router.delete("/{order_id}", response_model=APIResponse)
async def delete_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.delete_uninvoiced(order_id)
    return APIResponse(
        message="Satış siparişi silindi. Bağlı SAT (SAS dönüşmemiş olanlar), planlı üretim ve rezervasyonlar temizlenmiş olabilir.",
    )
