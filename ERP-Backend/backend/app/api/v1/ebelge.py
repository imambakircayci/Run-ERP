"""Tenant kullanıcısı için e-Belge uçları (giden liste/detay/HTML).

Oturum açan şirketin atanmış entegratörü + efektif kimliği (override → entegratör
varsayılanı) çözülür ve NES'e Bearer API anahtarıyla istek atılır. Entegratör
atanmamış ya da anahtar yoksa `configured:false` döner (frontend rehber mesaj gösterir).
"""

from __future__ import annotations

import base64
import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from xml.etree import ElementTree as ET

import httpx
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_purchase_receipt_service, get_tenant_session
from app.core.ebelge_providers import get_provider
from app.core.exceptions import ERPException
from app.models.ebelge_integrator import EBelgeIntegrator
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.ebelge import (
    BulkDocumentAnswerRequest,
    DocumentAnswerRequest,
    EBelgeBulkSendRequest,
    EBelgeCreateRequest,
    EBelgeDirectAcceptBulkRequest,
    EBelgeDirectAcceptRequest,
    EBelgeIgnoreRequest,
    EBelgeLineInput,
    EBelgeMatchCreateRequest,
    EBelgeReconcileAdjustRequest,
    EBelgeMatchReconcileRequest,
    EBelgeReturnRefInput,
)
from app.schemas.procurement import PurchaseReturnCreate
from app.services.ebelge_connection_service import EffectiveConn, resolve_effective
from app.services.ebelge_customer_voucher import post_customer_invoice_voucher
from app.services.ebelge_document_service import (
    answer_incoming,
    create_document,
    download_file,
    get_incoming_drawer,
    get_incoming_html,
    get_outgoing_drawer,
    get_outgoing_html,
    get_supplier_info,
    list_drafts,
    list_errors,
    list_incoming,
    list_outgoing,
    overview_metrics,
    preview_document,
    query_taxpayer,
    send_drafts,
)
from app.services.ebelge_sales_service import (
    build_supplier_party,
    list_sendable,
    load_invoice,
    load_line_uom_codes,
    load_return_ref,
    sales_to_ubl,
)
from app.services.accounting_setup_service import AccountingSetupService
from app.core.withholding_codes import WITHHOLDING_CODE_BY_CODE


def _wht_ratio(code: str | None) -> Decimal:
    """Tevkifat kodunun oranı (rate_numerator/10); geçersiz/boşsa 0."""
    cat = WITHHOLDING_CODE_BY_CODE.get((code or "").strip())
    return Decimal(cat.rate_numerator) / Decimal("10") if cat else Decimal("0")
from app.services.ebelge_serial_service import allocate_serial
from app.services.ebelge_settings_service import EBelgeSettingsService
from app.services.ebelge_incoming_parse import parse_incoming_ubl
from app.services.ebelge_match_service import (
    apply_create_from_einvoice,
    apply_direct_accept,
    apply_ignore,
    apply_reconcile_from_einvoice,
    apply_reconcile_with_adjustments,
    build_match_view,
    build_reconcile_preview,
    build_return_einvoice_prefill,
    build_supplier_prefill,
    get_match_by_receipt_id,
    list_matches,
    undo_ignore,
)
from app.services.purchase_receipt_service import PurchaseReceiptService
from app.services.ebelge_ubl import UblInvoice, UblLine, UblParty, UblReturnRef, build_invoice_ubl

router = APIRouter()


class _NotConfigured(Exception):
    def __init__(self, message: str) -> None:
        self.message = message


async def _resolve_conn(session: AsyncSession) -> EffectiveConn:
    """Oturum açık şirketin efektif e-Belge bağlantı kimliğini çözer."""
    settings = await EBelgeSettingsService(session).get_or_create_defaults()
    if settings.integrator_id is None:
        raise _NotConfigured("Bu şirkete e-Belge entegratörü atanmamış. Admin → e-Belge Yönetimi → Şirket Atamaları.")
    integrator = await session.get(EBelgeIntegrator, settings.integrator_id)
    if integrator is None:
        raise _NotConfigured("Atanan entegratör bulunamadı. Lütfen admin panelinden kontrol edin.")
    if not integrator.is_active:
        raise _NotConfigured("Atanan entegratör pasif durumda.")
    provider = get_provider(integrator.provider_code)
    if provider is None or not provider.ready:
        raise _NotConfigured(f"'{integrator.provider_code}' sağlayıcısı için bağlantı henüz hazır değil.")
    conn = resolve_effective(integrator, settings)
    if not conn.api_key:
        raise _NotConfigured("e-Belge API anahtarı tanımlı değil (entegratör ya da şirket kimliğinde).")
    return conn


def _not_configured_payload(message: str) -> dict:
    return {"configured": False, "message": message, "items": [], "total": 0, "page": 1, "pageSize": 0}


def _http_error_message(exc: httpx.HTTPStatusError) -> str:
    status = exc.response.status_code
    if status == 401:
        return "API anahtarı geçersiz veya yetkisiz (401)."
    return f"NES isteği başarısız (HTTP {status})."


@router.get("/outgoing", response_model=APIResponse)
async def list_outgoing_documents(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100, alias="pageSize"),
    search: str | None = Query(default=None),
    document_number: str | None = Query(default=None, alias="documentNumber"),
    start_date: str | None = Query(default=None, alias="startDate", description="YYYY-AA-GG (dahil)"),
    end_date: str | None = Query(default=None, alias="endDate", description="YYYY-AA-GG (dahil)"),
    invoice_status: str | None = Query(default=None, alias="invoiceStatus"),
    sort: str | None = Query(default=None, description="date_desc | date_asc | issue_desc | no_asc"),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data=_not_configured_payload(exc.message))
    try:
        result = await list_outgoing(
            base_url=conn.base_url,
            api_key=conn.api_key,
            page=page,
            page_size=page_size,
            search=search,
            document_number=document_number,
            start_date=start_date,
            end_date=end_date,
            invoice_status=invoice_status,
            sort=sort,
        )
    except httpx.HTTPStatusError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": _http_error_message(exc), "items": [], "total": 0, "page": page, "pageSize": page_size})
    except httpx.HTTPError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": f"NES'e ulaşılamadı: {exc}", "items": [], "total": 0, "page": page, "pageSize": page_size})
    return APIResponse(data={"configured": True, "ok": True, **result})


@router.get("/incoming", response_model=APIResponse)
async def list_incoming_documents(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100, alias="pageSize"),
    search: str | None = Query(default=None),
    document_number: str | None = Query(default=None, alias="documentNumber"),
    start_date: str | None = Query(default=None, alias="startDate", description="YYYY-AA-GG (dahil)"),
    end_date: str | None = Query(default=None, alias="endDate", description="YYYY-AA-GG (dahil)"),
    sort: str | None = Query(default=None, description="date_desc | date_asc | issue_desc | no_asc"),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data=_not_configured_payload(exc.message))
    try:
        result = await list_incoming(
            base_url=conn.base_url,
            api_key=conn.api_key,
            page=page,
            page_size=page_size,
            search=search,
            document_number=document_number,
            start_date=start_date,
            end_date=end_date,
            sort=sort,
        )
    except httpx.HTTPStatusError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": _http_error_message(exc), "items": [], "total": 0, "page": page, "pageSize": page_size})
    except httpx.HTTPError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": f"NES'e ulaşılamadı: {exc}", "items": [], "total": 0, "page": page, "pageSize": page_size})
    return APIResponse(data={"configured": True, "ok": True, **result})


@router.get("/outgoing/drafts", response_model=APIResponse)
async def list_outgoing_drafts(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100, alias="pageSize"),
    search: str | None = Query(default=None),
    document_number: str | None = Query(default=None, alias="documentNumber"),
    start_date: str | None = Query(default=None, alias="startDate", description="YYYY-AA-GG (dahil)"),
    end_date: str | None = Query(default=None, alias="endDate", description="YYYY-AA-GG (dahil)"),
    sort: str | None = Query(default=None, description="date_desc | date_asc | issue_desc | no_asc"),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """GİB'e gönderilmemiş taslaklar.

    NOT: Bu yol `/outgoing/{uuid}`'den ÖNCE tanımlı olmalı; aksi halde FastAPI
    'drafts' değerini uuid parametresi sanar.
    """
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data=_not_configured_payload(exc.message))
    try:
        result = await list_drafts(
            base_url=conn.base_url,
            api_key=conn.api_key,
            page=page,
            page_size=page_size,
            search=search,
            document_number=document_number,
            start_date=start_date,
            end_date=end_date,
            sort=sort,
        )
    except httpx.HTTPStatusError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": _http_error_message(exc), "items": [], "total": 0, "page": page, "pageSize": page_size})
    except httpx.HTTPError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": f"NES'e ulaşılamadı: {exc}", "items": [], "total": 0, "page": page, "pageSize": page_size})
    return APIResponse(data={"configured": True, "ok": True, **result})


@router.post("/outgoing/send", response_model=APIResponse)
async def send_outgoing_drafts_bulk(
    req: EBelgeBulkSendRequest,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Seçilen taslakları toplu olarak GİB'e gönderir (resmileştirir)."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        res = await send_drafts(base_url=conn.base_url, api_key=conn.api_key, uuids=req.uuids)
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    if res["status"] >= 300:
        raise ERPException(status_code=502, detail=f"Gönderim hatası (HTTP {res['status']}): {str(res['body'])[:240]}")
    succeeded, failed = _draft_send_outcome(res["body"], req.uuids)
    if not succeeded:
        detail = failed[0]["error"] if failed else "Belge gönderilemedi."
        raise ERPException(status_code=502, detail=f"Hiçbir taslak gönderilemedi. {detail}")
    msg = f"{len(succeeded)} taslak GİB'e gönderildi."
    if failed:
        msg += f" {len(failed)} belge gönderilemedi."
    return APIResponse(message=msg, data={"sent": len(succeeded), "succeeded": succeeded, "failed": failed})


_MAX_SERIAL_RETRIES = 5
_SEARCH_PATH_RE = re.compile(r"^[A-Za-z0-9_, \"]+$")


async def _commit_keeping_schema(session: AsyncSession) -> None:
    """Commit atar ve tenant search_path'ini geri yükler.

    DİKKAT: `commit()` bağlantıyı havuza bırakır; havuzun connect event'i
    `SET search_path TO public` uygular. Bu yüzden istek ortasında yapılan bir
    commit'ten sonra tenant şeması KAYBOLUR ve sonraki sorgular
    'relation ... does not exist' ile patlar. Commit'i bu sarmalayıcı ile atın.
    """
    search_path = (await session.execute(text("SHOW search_path"))).scalar() or ""
    await session.commit()
    if search_path and _SEARCH_PATH_RE.match(search_path):
        await session.execute(text(f"SET search_path TO {search_path}"))


def _draft_send_outcome(body: object, uuids: list[str]) -> tuple[list[str], list[dict[str, str]]]:
    """NES taslak-gönderme yanıtını uuid bazında sonuçlandırır.

    DİKKAT: NES HTTP 200 dönse bile belgeyi GÖNDERMEMİŞ olabilir — tanımadığı
    uuid'leri yanıt dizisinden sessizce düşürür (boş dizi bile dönebilir). Bu
    yüzden başarı, HTTP durumundan DEĞİL, satır sonuçlarından (`succeeded`)
    okunur; aksi hâlde kullanıcıya "gönderildi" denip belge taslakta kalırdı.
    """
    rows = body if isinstance(body, list) else []
    by_uuid: dict[str, dict] = {
        str(r["uuid"]): r for r in rows if isinstance(r, dict) and r.get("uuid")
    }
    succeeded: list[str] = []
    failed: list[dict[str, str]] = []
    for u in uuids:
        row = by_uuid.get(u)
        if row is None:
            failed.append({"uuid": u, "error": "NES bu belgeyi tanımadı (yanıtta yer almadı)."})
        elif row.get("succeeded"):
            succeeded.append(u)
        else:
            detail = row.get("message") or row.get("unProcessableEntityDetail") or row.get("validationProblemDetail")
            failed.append({"uuid": u, "error": str(detail or "Gönderilemedi.")[:200]})
    return succeeded, failed


def _is_record_exists(body: object) -> bool:
    """NES 422-15 / RECORD_EXISTS — bu belge numarası entegratörde zaten kayıtlı."""
    if not isinstance(body, dict):
        return False
    for err in body.get("errors") or []:
        if isinstance(err, dict) and (err.get("code") == "422-15" or err.get("description") == "RECORD_EXISTS"):
            return True
    return False


async def _create_with_serial_retry(
    session: AsyncSession,
    *,
    conn: EffectiveConn,
    inv: UblInvoice,
    sender_alias: str,
    is_direct_send: bool,
    prefix: str,
    year: int,
    auto_serial: bool,
) -> dict:
    """Belgeyi NES'e yükler; belge numarası çakışırsa sıradaki numarayla yeniden dener.

    NES'te bir belge numarası bir kez tüketildiyse tekrar kullanılamaz — belge
    giden/taslak listelerinde GÖRÜNMESE bile. Sayaç NES'in gerisine düşerse
    (numara başka bir istemciden ya da kalıcılaşmamış bir denemeden tüketilmişse)
    her istek aynı numarayı deneyip sonsuza dek 422 alır ve fatura kesilemez hâle
    gelir. Bu yüzden çakışan numara `commit` ile KALICI olarak yakılır ve sıradaki
    numara denenir. Numara boşluğu, kesilemeyen faturaya yeğdir.
    """
    res: dict = {}
    for _ in range(_MAX_SERIAL_RETRIES):
        res = await create_document(
            base_url=conn.base_url,
            api_key=conn.api_key,
            xml=build_invoice_ubl(inv),
            sender_alias=sender_alias,
            is_direct_send=is_direct_send,
        )
        if res["status"] < 300:
            return res
        if not (auto_serial and _is_record_exists(res["body"])):
            return res
        await _commit_keeping_schema(session)  # çakışan numarayı kalıcı olarak tüket
        inv.invoice_id = await allocate_serial(session, prefix=prefix, year=year)
    return res


async def _prepare_invoice(
    session: AsyncSession, req: EBelgeCreateRequest, *, allocate: bool
) -> tuple[EffectiveConn, UblInvoice, str, str, int]:
    conn = await _resolve_conn(session)
    if not conn.vkn:
        raise _NotConfigured("Gönderici VKN tanımlı değil. Şirket Atamaları'nda VKN girin.")
    sup = await get_supplier_info(base_url=conn.base_url, api_key=conn.api_key, vkn=conn.vkn)
    branch = await AccountingSetupService(session).get_default_branch()
    supplier_party = build_supplier_party(vkn=conn.vkn, branch=branch, fallback_name=sup.get("title") or "Şirket")
    prefix = (conn.earchive_prefix if req.profile == "EARSIVFATURA" else conn.einvoice_prefix) or "AAA"
    year = datetime.now().year
    if req.invoice_id:
        invoice_id = req.invoice_id
    elif allocate:
        invoice_id = await allocate_serial(session, prefix=prefix, year=year)
    else:
        # Önizleme: numara tüketme (geçici, sıfırlı).
        invoice_id = f"{prefix[:3]}{year}000000000"
    inv = UblInvoice(
        invoice_id=invoice_id,
        profile_id=req.profile,
        invoice_type_code=req.invoice_type_code,
        currency=(req.currency or "TRY").upper(),
        exchange_rate=Decimal(str(req.exchange_rate)) if req.exchange_rate else None,
        issue_date=req.issue_date or datetime.now().strftime("%Y-%m-%d"),
        due_date=req.due_date or "",
        notes=[n for n in (req.notes or []) if n and n.strip()],
        return_refs=[UblReturnRef(invoice_id=r.invoice_id, issue_date=r.issue_date) for r in (req.return_refs or [])],
        supplier=supplier_party,
        customer=UblParty(
            vkn=req.customer_vkn,
            name=req.customer_name,
            tax_office=req.customer_tax_office or "",
            city=req.customer_city or "",
            district=req.customer_district or "",
            street=req.customer_street or "",
            building_number=req.customer_building_number or "",
            postal_zone=req.customer_postal_zone or "",
            phone=req.customer_phone or "",
            email=req.customer_email or "",
        ),
        lines=[
            UblLine(
                name=ln.name,
                quantity=Decimal(str(ln.quantity)),
                unit_code=ln.unit_code,
                unit_price=Decimal(str(ln.unit_price)),
                vat_rate=Decimal(str(ln.vat_rate)),
                discount_rate=Decimal(str(ln.discount_rate or 0)),
                note=ln.note or "",
                otv_rate=Decimal(str(ln.otv_rate or 0)),
                otv_tax_type_code=(ln.otv_tax_type_code or "").strip(),
                withholding_tax_code=(ln.withholding_tax_code or "").strip(),
                withholding_ratio=_wht_ratio(ln.withholding_tax_code),
            )
            for ln in req.lines
        ],
    )
    sender_alias = conn.sender_alias or sup.get("gb_alias") or ""
    return conn, inv, sender_alias, prefix, year


@router.post("/preview", response_model=APIResponse)
async def create_invoice_preview(
    body: EBelgeCreateRequest,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """UBL-TR üretip NES'e ÖNİZLEME gönderir (kaydetmez/göndermez)."""
    try:
        conn, inv, _, _, _ = await _prepare_invoice(session, body, allocate=False)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        res = await preview_document(base_url=conn.base_url, api_key=conn.api_key, xml=build_invoice_ubl(inv))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    if res["status"] >= 300:
        errors = res["body"].get("errors") if isinstance(res["body"], dict) else None
        return APIResponse(data={"ok": False, "invoice_id": inv.invoice_id, "errors": errors or res["body"]})
    content = res["body"].get("content") if isinstance(res["body"], dict) else None
    html = base64.b64decode(content).decode("utf-8", "ignore") if content else None
    return APIResponse(data={"ok": True, "invoice_id": inv.invoice_id, "html": html})


@router.post("/outgoing", response_model=APIResponse)
async def create_outgoing_document(
    body: EBelgeCreateRequest,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """UBL-TR üretip NES'e yükler. as_draft=true → TASLAK (GİB'e gitmez), false → GÖNDER."""
    try:
        conn, inv, sender_alias, prefix, year = await _prepare_invoice(session, body, allocate=True)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        res = await _create_with_serial_retry(
            session,
            conn=conn,
            inv=inv,
            sender_alias=sender_alias,
            is_direct_send=not body.as_draft,
            prefix=prefix,
            year=year,
            auto_serial=not body.invoice_id,
        )
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    if res["status"] >= 300:
        raise ERPException(status_code=502, detail=f"NES belge hatası (HTTP {res['status']}): {str(res['body'])[:240]}")
    # GİB'e gönderildiyse (taslak DEĞİL) müşteriye satış faturası cari fişi (borç) at.
    # Best-effort: fiş hatası e-fatura gönderimini geri almaz (belge GİB'e gitti).
    voucher: dict | None = None
    if not body.as_draft:
        voucher = await post_customer_invoice_voucher(
            session, body, nes_uuid=res["uuid"] or inv.invoice_id, invoice_no=inv.invoice_id, user_id=_user.id
        )
    msg = "Taslak oluşturuldu." if body.as_draft else "Fatura GİB'e gönderildi."
    if voucher and voucher.get("posted"):
        msg += " " + voucher["message"]
    elif voucher and not voucher.get("posted"):
        msg += " UYARI: " + voucher["message"]
    return APIResponse(
        message=msg,
        data={"uuid": res["uuid"], "invoice_id": inv.invoice_id, "sent": not body.as_draft, "voucher": voucher},
    )


def _partner_e_invoice_status(partner: object) -> str:
    """G3 — Cari'nin e-Fatura mükellef durumu (customer_json.e_invoice_status): UNKNOWN|YES|NO."""
    cj = getattr(partner, "customer_json", None)
    if isinstance(cj, dict):
        return str(cj.get("e_invoice_status") or "UNKNOWN").strip().upper()
    return "UNKNOWN"


async def _profile_for(conn: EffectiveConn, vkn: str | None, *, e_invoice_status: str | None = None) -> str:
    """Profil kararı: önce cari'deki mükellef durumu, UNKNOWN ise NES canlı sorgusu.

    - Cari YES → TEMELFATURA (e-Fatura), NO → EARSIVFATURA (e-Arşiv).
    - UNKNOWN → GİB mükellef sorgusu (bulunur+e-Fatura ise TEMEL, aksi halde EARSIV).
    """
    status = (e_invoice_status or "").strip().upper()
    if status == "YES":
        return "TEMELFATURA"
    if status == "NO":
        return "EARSIVFATURA"
    if not vkn or vkn == "—":
        return "EARSIVFATURA"
    try:
        info = await query_taxpayer(base_url=conn.base_url, api_key=conn.api_key, identifier=vkn)
        return "TEMELFATURA" if (info.get("found") and info.get("isEInvoice")) else "EARSIVFATURA"
    except httpx.HTTPError:
        return "EARSIVFATURA"


@router.get("/sales/sendable", response_model=APIResponse)
async def sales_sendable(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """e-Belge'ye gönderilmeye uygun (kesilmiş, henüz e-faturalanmamış) satış faturaları."""
    items = await list_sendable(session)
    return APIResponse(data={"items": items})


@router.post("/sales/{invoice_id}/preview", response_model=APIResponse)
async def sales_invoice_preview(
    invoice_id: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    loaded = await load_invoice(session, invoice_id)
    if loaded is None:
        raise ERPException(status_code=404, detail="Satış faturası bulunamadı.")
    header, partner = loaded
    if not conn.vkn:
        raise ERPException(status_code=409, detail="Gönderici VKN tanımlı değil.")
    sup = await get_supplier_info(base_url=conn.base_url, api_key=conn.api_key, vkn=conn.vkn)
    profile = await _profile_for(
        conn, partner.tax_id if partner else None,
        e_invoice_status=_partner_e_invoice_status(partner),
    )
    prefix = (conn.earchive_prefix if profile == "EARSIVFATURA" else conn.einvoice_prefix) or "AAA"
    branch = await AccountingSetupService(session).get_default_branch()
    supplier_party = build_supplier_party(vkn=conn.vkn, branch=branch, fallback_name=sup.get("title") or "Şirket")
    uom_codes = await load_line_uom_codes(session, header)
    return_ref = await load_return_ref(session, header)
    inv = sales_to_ubl(
        header=header, partner=partner, supplier=supplier_party,
        profile=profile, invoice_id=f"{prefix[:3]}{datetime.now().year}000000000",
        uom_codes=uom_codes, return_ref=return_ref,
    )
    try:
        res = await preview_document(base_url=conn.base_url, api_key=conn.api_key, xml=build_invoice_ubl(inv))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    if res["status"] >= 300:
        errors = res["body"].get("errors") if isinstance(res["body"], dict) else None
        return APIResponse(data={"ok": False, "profile": profile, "errors": errors or res["body"]})
    content = res["body"].get("content") if isinstance(res["body"], dict) else None
    html = base64.b64decode(content).decode("utf-8", "ignore") if content else None
    return APIResponse(data={"ok": True, "profile": profile, "html": html})


@router.post("/sales/{invoice_id}/send", response_model=APIResponse)
async def sales_invoice_send(
    invoice_id: str,
    as_draft: bool = Query(default=True),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Satış faturasını NES'e gönderir (as_draft=true→TASLAK). Sonuç e_invoice_* alanlarına yazılır."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    if not conn.vkn:
        raise ERPException(status_code=409, detail="Gönderici VKN tanımlı değil.")
    loaded = await load_invoice(session, invoice_id)
    if loaded is None:
        raise ERPException(status_code=404, detail="Satış faturası bulunamadı.")
    header, partner = loaded
    if header.e_invoice_uuid:
        raise ERPException(status_code=409, detail="Bu fatura zaten e-Belge'ye gönderilmiş.")
    sup = await get_supplier_info(base_url=conn.base_url, api_key=conn.api_key, vkn=conn.vkn)
    profile = await _profile_for(
        conn, partner.tax_id if partner else None,
        e_invoice_status=_partner_e_invoice_status(partner),
    )
    prefix = (conn.earchive_prefix if profile == "EARSIVFATURA" else conn.einvoice_prefix) or "AAA"
    no = await allocate_serial(session, prefix=prefix, year=datetime.now().year)
    branch = await AccountingSetupService(session).get_default_branch()
    supplier_party = build_supplier_party(vkn=conn.vkn, branch=branch, fallback_name=sup.get("title") or "Şirket")
    uom_codes = await load_line_uom_codes(session, header)
    return_ref = await load_return_ref(session, header)
    inv = sales_to_ubl(
        header=header, partner=partner, supplier=supplier_party,
        profile=profile, invoice_id=no,
        uom_codes=uom_codes, return_ref=return_ref,
    )
    sender_alias = conn.sender_alias or sup.get("gb_alias") or ""
    try:
        res = await _create_with_serial_retry(
            session,
            conn=conn,
            inv=inv,
            sender_alias=sender_alias,
            is_direct_send=not as_draft,
            prefix=prefix,
            year=datetime.now().year,
            auto_serial=True,
        )
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    if res["status"] >= 300:
        raise ERPException(status_code=502, detail=f"NES belge hatası (HTTP {res['status']}): {str(res['body'])[:240]}")
    # Sonucu satış faturasına yaz (geri yazım). Numara retry ile değişmiş olabilir.
    final_no = inv.invoice_id
    header.e_invoice_uuid = res["uuid"]
    header.e_invoice_status = "DRAFT" if as_draft else "SENT"
    header.e_invoice_sent_at = datetime.now(timezone.utc)
    header.e_invoice_type = profile
    if not header.document_no:
        header.document_no = final_no
    await session.flush()
    return APIResponse(
        message="Taslak oluşturuldu." if as_draft else "Fatura GİB'e gönderildi.",
        data={"uuid": res["uuid"], "invoice_no": final_no, "profile": profile, "sent": not as_draft},
    )


@router.post("/outgoing/{uuid}/send", response_model=APIResponse)
async def send_outgoing_draft(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Taslak belgeyi GİB'e gönderir (resmileştirir)."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        res = await send_drafts(base_url=conn.base_url, api_key=conn.api_key, uuids=[uuid])
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    if res["status"] >= 300:
        raise ERPException(status_code=502, detail=f"Gönderim hatası (HTTP {res['status']}): {str(res['body'])[:240]}")
    succeeded, failed = _draft_send_outcome(res["body"], [uuid])
    if not succeeded:
        detail = failed[0]["error"] if failed else "Belge gönderilemedi."
        raise ERPException(status_code=502, detail=f"Taslak gönderilemedi. {detail}")
    return APIResponse(message="Taslak GİB'e gönderildi.", data=res["body"])


@router.get("/{direction}/{uuid}/file/{kind}")
async def download_document_file(
    direction: str,
    uuid: str,
    kind: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> Response:
    """Belge dosyasını (pdf/xml/envelope) indirir."""
    if direction not in ("outgoing", "incoming"):
        raise ERPException(status_code=400, detail="Geçersiz yön.")
    if kind not in ("pdf", "xml", "envelope"):
        raise ERPException(status_code=400, detail="Geçersiz dosya türü.")
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        content, content_type = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction=direction, uuid=uuid, kind=kind,
        )
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    ext = "pdf" if kind == "pdf" else "xml"
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{uuid}.{ext}"'},
    )


@router.get("/incoming/{uuid}", response_model=APIResponse)
async def incoming_document_detail(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        data = await get_incoming_drawer(base_url=conn.base_url, api_key=conn.api_key, uuid=uuid)
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    return APIResponse(data=data)


@router.get("/incoming/{uuid}/html", response_model=APIResponse)
async def incoming_document_html(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        html = await get_incoming_html(base_url=conn.base_url, api_key=conn.api_key, uuid=uuid)
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    return APIResponse(data={"html": html})


@router.get("/matches", response_model=APIResponse)
async def list_incoming_match_records(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """İşlenmiş (eşleştirilmiş / oluşturulmuş) gelen e-fatura kayıtları."""
    items = await list_matches(session)
    return APIResponse(data={"items": items})


@router.get("/match-by-receipt/{receipt_id}", response_model=APIResponse)
async def match_by_receipt(
    receipt_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Mal kabul ID'sinden eşleştirme kaydını sorgula (iade akışı için)."""
    from app.services.ebelge_match_service import _to_dict
    match = await get_match_by_receipt_id(session, receipt_id)
    if match is None:
        return APIResponse(data={"found": False})
    return APIResponse(data={"found": True, **_to_dict(match)})


@router.post("/incoming/{uuid}/direct-accept", response_model=APIResponse)
async def direct_accept_incoming(
    uuid: str,
    body: EBelgeDirectAcceptRequest,
    session: AsyncSession = Depends(get_tenant_session),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """Doğrudan kabul: stok hareketi olmadan gelen e-faturayı cariye borç olarak kaydeder."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message})
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    result = await apply_direct_accept(
        session,
        parsed=parsed,
        partner_id=body.partner_id,
        note=body.note,
        user_id=user.id,
    )
    return APIResponse(data=result)


@router.post("/incoming/direct-accept-bulk", response_model=APIResponse)
async def direct_accept_incoming_bulk(
    body: EBelgeDirectAcceptBulkRequest,
    session: AsyncSession = Depends(get_tenant_session),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """Birden fazla gelen e-faturayı toplu doğrudan kabul et."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message})
    succeeded: list[str] = []
    failed: list[dict] = []
    for uid in body.uuids:
        try:
            content, _ct = await download_file(
                base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uid, kind="xml"
            )
            parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
            await apply_direct_accept(
                session,
                parsed=parsed,
                partner_id=None,
                note=body.note,
                user_id=user.id,
            )
            succeeded.append(uid)
        except Exception as exc:
            detail = getattr(exc, "detail", None) or str(exc)
            failed.append({"uuid": uid, "error": detail})
    if not succeeded and failed:
        raise ERPException(status_code=400, detail=f"Tüm faturalar başarısız: {failed[0]['error']}")
    return APIResponse(data={"succeeded": succeeded, "failed": failed})


@router.post("/incoming/{uuid}/ignore", response_model=APIResponse)
async def ignore_incoming(
    uuid: str,
    body: EBelgeIgnoreRequest,
    session: AsyncSession = Depends(get_tenant_session),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """Gelen e-faturayı bilinçli olarak görmezden gel."""
    result = await apply_ignore(
        session,
        incoming_uuid=uuid,
        note=body.note,
        user_id=user.id,
    )
    await session.commit()
    return APIResponse(data=result)


@router.delete("/incoming/{uuid}/ignore", response_model=APIResponse)
async def undo_ignore_incoming(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Görmezden gelme işlemini geri al — fatura tekrar eşleşmemiş olur."""
    result = await undo_ignore(session, incoming_uuid=uuid)
    await session.commit()
    return APIResponse(data=result)


@router.get("/return-prefill/{receipt_id}", response_model=APIResponse)
async def return_einvoice_prefill(
    receipt_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """İade mal kabulünden (RETURN_INV) tedarikçiye kesilecek giden IADE e-faturası prefill'i."""
    data = await build_return_einvoice_prefill(session, receipt_id)
    return APIResponse(data=data)


@router.get("/incoming/{uuid}/lines", response_model=APIResponse)
async def incoming_document_lines(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Gelen e-faturanın UBL XML'inden başlık + kalemleri ayrıştırır (eşleştirme için)."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message})
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    return APIResponse(data={"configured": True, "ok": True, **parsed})


@router.get("/incoming/{uuid}/supplier-prefill", response_model=APIResponse)
async def incoming_supplier_prefill(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Gelen e-faturanın satıcısı için cari kartı ön-dolgusu.

    Cari zaten varsa `already_exists=true` + partner_id döner (popup açılmaz).
    Yoksa `suggested` içinde POST /api/v1/partners'a gönderilebilir bir taslak
    ve UBL'de eksik kalan zorunlu alanların listesi (`missing`) döner.
    """
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message})
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    data = await build_supplier_prefill(session, parsed)
    return APIResponse(data={"configured": True, "ok": True, **data})


@router.get("/incoming/{uuid}/match", response_model=APIResponse)
async def incoming_match_view(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Eşleştirme görünümü: gelen fatura kalemleri + tedarikçi + aday MAK'lar + otomatik öneri."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message})
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    view = await build_match_view(session, parsed)
    return APIResponse(data={"configured": True, "ok": True, **view})


@router.post("/incoming/{uuid}/create", response_model=APIResponse)
async def create_from_incoming_einvoice(
    uuid: str,
    body: EBelgeMatchCreateRequest,
    session: AsyncSession = Depends(get_tenant_session),
    receipt_svc: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """Senaryo B: gelen e-faturadan mal kabul (stok) + tedarikçi faturası (cari) oluşturur."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    line_inputs = [
        {
            "incoming_index": li.incoming_index,
            "mode": li.mode,
            "material_id": li.material_id,
            "warehouse_id": li.warehouse_id,
            "quantity_override": li.quantity_override,
            "unit_price_override": li.unit_price_override,
        }
        for li in body.lines
    ]
    result = await apply_create_from_einvoice(
        session, receipt_svc, parsed=parsed, partner_id=body.partner_id, line_inputs=line_inputs, user_id=user.id
    )
    return APIResponse(message="Mal kabul + tedarikçi faturası oluşturuldu.", data=result)


@router.post("/incoming/{uuid}/reconcile", response_model=APIResponse)
async def reconcile_from_incoming_einvoice(
    uuid: str,
    body: EBelgeMatchReconcileRequest,
    session: AsyncSession = Depends(get_tenant_session),
    receipt_svc: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """Senaryo A: faturalanmamış mal kabulü gelen e-fatura değerleriyle SAF olarak kaydeder."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    match_inputs = [{"incoming_index": m.incoming_index, "receipt_line_id": m.receipt_line_id} for m in body.matches]
    extra_inputs = [
        {"incoming_index": el.incoming_index, "mode": el.mode, "material_id": el.material_id, "warehouse_id": el.warehouse_id}
        for el in body.extra_lines
    ]
    result = await apply_reconcile_from_einvoice(
        session, receipt_svc, parsed=parsed, receipt_id=body.receipt_id,
        matches=match_inputs, extra_lines=extra_inputs, user_id=user.id,
    )
    return APIResponse(message="Mal kabul e-faturaya göre faturalandı.", data=result)


@router.post("/incoming/{uuid}/reconcile-preview", response_model=APIResponse)
async def reconcile_adjust_preview(
    uuid: str,
    body: EBelgeReconcileAdjustRequest,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Senaryo A2: faturalanmış MAK+SAF ile gelen e-fatura mutabakatının ÖNİZLEMESİ (DB'ye yazmaz)."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    match_inputs = [{"incoming_index": m.incoming_index, "receipt_line_id": m.receipt_line_id} for m in body.matches]
    missing_modes = {m.incoming_index: m.mode for m in body.missing}
    preview = await build_reconcile_preview(
        session, parsed=parsed, receipt_id=body.receipt_id, matches=match_inputs, missing_modes=missing_modes
    )
    return APIResponse(data=preview)


@router.post("/incoming/{uuid}/reconcile-adjust", response_model=APIResponse)
async def reconcile_adjust_apply(
    uuid: str,
    body: EBelgeReconcileAdjustRequest,
    session: AsyncSession = Depends(get_tenant_session),
    receipt_svc: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """Senaryo A2 uygula: fazla MAK satırlarını geri al (stok 122 + cari ters) + e-faturayı eşleştir."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        content, _ct = await download_file(
            base_url=conn.base_url, api_key=conn.api_key, direction="incoming", uuid=uuid, kind="xml"
        )
        parsed = parse_incoming_ubl(content.decode("utf-8", "ignore"))
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    except ET.ParseError as exc:
        raise ERPException(status_code=502, detail=f"e-Fatura XML ayrıştırılamadı: {exc}")
    match_inputs = [{"incoming_index": m.incoming_index, "receipt_line_id": m.receipt_line_id} for m in body.matches]
    missing_inputs = [
        {"incoming_index": m.incoming_index, "mode": m.mode, "material_id": m.material_id, "warehouse_id": m.warehouse_id}
        for m in body.missing
    ]
    result = await apply_reconcile_with_adjustments(
        session,
        receipt_svc,
        parsed=parsed,
        receipt_id=body.receipt_id,
        matches=match_inputs,
        missing_lines=missing_inputs,
        user_id=user.id,
    )
    return APIResponse(message="Mutabakat uygulandı.", data=result)


@router.post("/returns/create-with-einvoice", response_model=APIResponse)
async def create_return_with_einvoice(
    body: PurchaseReturnCreate,
    einvoice: bool = Query(True, description="Tedarikçiye giden IADE e-faturasını da oluştur."),
    as_draft: bool = Query(True, description="e-Fatura taslak (true) ya da doğrudan GİB'e gönder (false)."),
    session: AsyncSession = Depends(get_tenant_session),
    receipt_svc: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """TEK İŞLEM: satınalma iadesi (stok 122 + cari ters / SAFI) + tedarikçiye IADE e-faturası.

    e-Fatura best-effort'tur: NES yapılandırılmamışsa ya da gönderim başarısızsa **iade yine kaydedilir**,
    e-fatura durumu yanıtta raporlanır (kullanıcı sonra tekrar deneyebilir). Varsayılan: e-fatura TASLAK.
    """
    ret = await receipt_svc.create_and_post_return(body, user_id=user.id)
    result: dict = {
        "return_receipt_id": str(ret.id),
        "document_no": ret.purchase_invoice_document_no or ret.document_no,
    }
    if not einvoice:
        result["einvoice"] = {"created": False, "skipped": True}
        return APIResponse(message="İade kaydedildi.", data=result)

    # e-Fatura adımı best-effort: hata olursa iade kaydı korunur (broad except — re-raise yok).
    try:
        prefill = await build_return_einvoice_prefill(session, ret.id)
        vkn = (prefill.get("customer_vkn") or "").strip()
        if len(vkn) not in (10, 11):
            result["einvoice"] = {"created": False, "message": "Tedarikçi VKN/TCKN eksik; iade e-faturası kesilemedi."}
            return APIResponse(message="İade kaydedildi (e-fatura atlandı).", data=result)
        refs = [
            EBelgeReturnRefInput(invoice_id=inv, issue_date=dt[:10])
            for r in prefill.get("return_refs", [])
            for inv in [(r.get("invoice_id") or "").strip()]
            for dt in [(r.get("issue_date") or "")]
            if 1 <= len(inv) <= 16 and len(dt) >= 10
        ]
        lines = [
            EBelgeLineInput(
                name=(ln.get("name") or "Kalem")[:500],
                quantity=float(ln.get("quantity") or 1),
                unit_code=ln.get("unit_code") or "C62",
                unit_price=float(ln.get("unit_price") or 0),
                vat_rate=float(ln.get("vat_rate") or 0),
                discount_rate=float(ln.get("discount_rate") or 0),
            )
            for ln in prefill.get("lines", [])
        ]
        if not lines:
            result["einvoice"] = {"created": False, "message": "İade kaleminden e-fatura satırı üretilemedi."}
            return APIResponse(message="İade kaydedildi (e-fatura atlandı).", data=result)
        create_req = EBelgeCreateRequest(
            profile="TEMELFATURA",
            invoice_type_code="IADE",
            customer_vkn=vkn,
            customer_name=prefill.get("customer_name") or "—",
            customer_tax_office=prefill.get("customer_tax_office") or None,
            customer_city=prefill.get("customer_city") or None,
            customer_district=prefill.get("customer_district") or None,
            customer_street=prefill.get("customer_street") or None,
            customer_building_number=prefill.get("customer_building_number") or None,
            customer_postal_zone=prefill.get("customer_postal_zone") or None,
            customer_phone=prefill.get("customer_phone") or None,
            customer_email=prefill.get("customer_email") or None,
            currency=prefill.get("currency") or "TRY",
            return_refs=refs,
            lines=lines,
            as_draft=as_draft,
        )
        conn, inv_ubl, sender_alias, prefix, year = await _prepare_invoice(session, create_req, allocate=True)
        # Not: retry içindeki commit, zaten kalıcı olması istenen iade kaydını da
        # kalıcılaştırır — e-fatura best-effort olduğu için bu istenen davranış.
        res = await _create_with_serial_retry(
            session,
            conn=conn,
            inv=inv_ubl,
            sender_alias=sender_alias,
            is_direct_send=not as_draft,
            prefix=prefix,
            year=year,
            auto_serial=True,
        )
        if res["status"] >= 300:
            result["einvoice"] = {"created": False, "error": str(res["body"])[:200]}
        else:
            result["einvoice"] = {
                "created": True,
                "uuid": res["uuid"],
                "invoice_id": inv_ubl.invoice_id,
                "sent": not as_draft,
            }
    except _NotConfigured as exc:
        result["einvoice"] = {"created": False, "message": exc.message}
    except httpx.HTTPError as exc:
        result["einvoice"] = {"created": False, "message": f"NES'e ulaşılamadı: {exc}"}
    except Exception as exc:  # noqa: BLE001 — e-fatura best-effort; iade kaydı korunmalı
        result["einvoice"] = {"created": False, "message": f"İade e-faturası oluşturulamadı: {str(exc)[:160]}"}

    ev = result.get("einvoice", {})
    if ev.get("created") and ev.get("sent"):
        msg = "İade kaydedildi ve iade e-faturası GİB'e gönderildi."
    elif ev.get("created"):
        msg = "İade kaydedildi ve iade e-faturası taslağı oluşturuldu."
    else:
        msg = "İade kaydedildi; iade e-faturası oluşturulamadı (ayrıca deneyebilirsiniz)."
    return APIResponse(message=msg, data=result)


@router.post("/incoming/{uuid}/answer", response_model=APIResponse)
async def answer_incoming_document(
    uuid: str,
    body: DocumentAnswerRequest,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Gelen ticari faturaya KABUL/RED yanıtı gönderir (GİB sistem yanıtı)."""
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        result = await answer_incoming(
            base_url=conn.base_url,
            api_key=conn.api_key,
            uuid=uuid,
            decision=body.decision,
            note=body.note,
        )
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    msg = "Fatura kabul edildi." if body.decision == "KABUL" else "Fatura reddedildi."
    return APIResponse(message=msg, data=result)


@router.post("/incoming/answer", response_model=APIResponse)
async def answer_incoming_documents_bulk(
    body: BulkDocumentAnswerRequest,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Seçilen gelen faturalara toplu KABUL/RED yanıtı gönderir.

    Kısmi başarı normaldir (ör. bir belge aradan yanıtlanmış olabilir): her
    belge tek tek denenir, tümü başarısız olmadıkça 200 döner ve satır bazında
    sonuç raporlanır. Yanıtlar GİB'e gider ve geri alınamaz.
    """
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)

    succeeded: list[str] = []
    failed: list[dict[str, str]] = []
    for doc_uuid in body.uuids:
        try:
            await answer_incoming(
                base_url=conn.base_url,
                api_key=conn.api_key,
                uuid=doc_uuid,
                decision=body.decision,
                note=body.note,
            )
            succeeded.append(doc_uuid)
        except httpx.HTTPStatusError as exc:
            failed.append({"uuid": doc_uuid, "error": _http_error_message(exc)})
        except httpx.HTTPError as exc:
            failed.append({"uuid": doc_uuid, "error": f"NES'e ulaşılamadı: {exc}"})

    if not succeeded:
        detail = failed[0]["error"] if failed else "Yanıt gönderilemedi."
        raise ERPException(status_code=502, detail=f"Hiçbir belge yanıtlanamadı. {detail}")

    verb = "kabul edildi" if body.decision == "KABUL" else "reddedildi"
    msg = f"{len(succeeded)} fatura {verb}."
    if failed:
        msg += f" {len(failed)} belge yanıtlanamadı."
    return APIResponse(
        message=msg,
        data={"succeeded": succeeded, "failed": failed, "decision": body.decision},
    )


@router.get("/overview", response_model=APIResponse)
async def overview(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message})
    try:
        data = await overview_metrics(base_url=conn.base_url, api_key=conn.api_key)
    except httpx.HTTPStatusError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": _http_error_message(exc)})
    except httpx.HTTPError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": f"NES'e ulaşılamadı: {exc}"})
    return APIResponse(data={"configured": True, "ok": True, **data})


@router.get("/errors", response_model=APIResponse)
async def errors_queue(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message, "items": []})
    try:
        data = await list_errors(base_url=conn.base_url, api_key=conn.api_key)
    except httpx.HTTPStatusError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": _http_error_message(exc), "items": []})
    except httpx.HTTPError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": f"NES'e ulaşılamadı: {exc}", "items": []})
    return APIResponse(data={"configured": True, "ok": True, **data})


@router.get("/taxpayer/{identifier}", response_model=APIResponse)
async def taxpayer_query(
    identifier: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    ident = identifier.strip()
    if not ident.isdigit() or len(ident) not in (10, 11):
        raise ERPException(status_code=400, detail="VKN (10) veya TCKN (11) haneli olmalı.")
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        return APIResponse(data={"configured": False, "message": exc.message})
    try:
        result = await query_taxpayer(base_url=conn.base_url, api_key=conn.api_key, identifier=ident)
    except httpx.HTTPStatusError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": _http_error_message(exc)})
    except httpx.HTTPError as exc:
        return APIResponse(data={"configured": True, "ok": False, "message": f"NES'e ulaşılamadı: {exc}"})
    return APIResponse(data={"configured": True, "ok": True, **result})


@router.get("/outgoing/{uuid}", response_model=APIResponse)
async def outgoing_document_detail(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        data = await get_outgoing_drawer(base_url=conn.base_url, api_key=conn.api_key, uuid=uuid)
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    return APIResponse(data=data)


@router.get("/outgoing/{uuid}/html", response_model=APIResponse)
async def outgoing_document_html(
    uuid: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        conn = await _resolve_conn(session)
    except _NotConfigured as exc:
        raise ERPException(status_code=409, detail=exc.message)
    try:
        html = await get_outgoing_html(base_url=conn.base_url, api_key=conn.api_key, uuid=uuid)
    except httpx.HTTPStatusError as exc:
        raise ERPException(status_code=502, detail=_http_error_message(exc))
    except httpx.HTTPError as exc:
        raise ERPException(status_code=502, detail=f"NES'e ulaşılamadı: {exc}")
    return APIResponse(data={"html": html})


# ═══════════════════ Malzeme Eşleştirme Log ═══════════════════

from app.models.material_mapping_log import MaterialMappingLog  # noqa: E402
from sqlalchemy import or_ as sa_or  # noqa: E402


@router.get("/material-mappings", response_model=APIResponse)
async def list_material_mappings(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    result = await session.execute(
        select(MaterialMappingLog).order_by(MaterialMappingLog.updated_at.desc())
    )
    items = result.scalars().all()
    return APIResponse(data={"items": [
        {
            "id": str(m.id),
            "supplier_material_code": m.supplier_material_code,
            "supplier_material_name": m.supplier_material_name,
            "our_material_id": str(m.our_material_id) if m.our_material_id else None,
            "our_material_code": m.our_material_code,
            "our_material_name": m.our_material_name,
            "partner_id": str(m.partner_id) if m.partner_id else None,
            "partner_name": m.partner_name,
            "created_at": m.created_at.isoformat() if m.created_at else None,
            "updated_at": m.updated_at.isoformat() if m.updated_at else None,
        }
        for m in items
    ]})


@router.post("/material-mappings", response_model=APIResponse)
async def save_material_mapping(
    body: dict,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    supplier_code = (body.get("supplier_material_code") or "").strip() or None
    supplier_name = (body.get("supplier_material_name") or "").strip() or None
    our_material_id = body.get("our_material_id")
    our_material_code = body.get("our_material_code")
    our_material_name = body.get("our_material_name")
    partner_id = body.get("partner_id")
    partner_name = body.get("partner_name")

    if not our_material_id:
        raise ERPException(status_code=400, detail="our_material_id zorunludur.")

    existing = None
    if supplier_code:
        result = await session.execute(
            select(MaterialMappingLog).where(
                MaterialMappingLog.supplier_material_code == supplier_code,
                MaterialMappingLog.our_material_id == uuid.UUID(our_material_id),
            )
        )
        existing = result.scalar_one_or_none()

    if existing:
        existing.supplier_material_name = supplier_name
        existing.our_material_code = our_material_code
        existing.our_material_name = our_material_name
        if partner_id:
            existing.partner_id = uuid.UUID(partner_id)
        if partner_name:
            existing.partner_name = partner_name
        await session.flush()
        return APIResponse(data={"id": str(existing.id), "updated": True})

    mapping = MaterialMappingLog(
        supplier_material_code=supplier_code,
        supplier_material_name=supplier_name,
        our_material_id=uuid.UUID(our_material_id) if our_material_id else None,
        our_material_code=our_material_code,
        our_material_name=our_material_name,
        partner_id=uuid.UUID(partner_id) if partner_id else None,
        partner_name=partner_name,
    )
    session.add(mapping)
    await session.flush()
    return APIResponse(data={"id": str(mapping.id), "created": True})


@router.delete("/material-mappings/{mapping_id}", response_model=APIResponse)
async def delete_material_mapping(
    mapping_id: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    result = await session.execute(
        select(MaterialMappingLog).where(MaterialMappingLog.id == uuid.UUID(mapping_id))
    )
    mapping = result.scalar_one_or_none()
    if not mapping:
        raise ERPException(status_code=404, detail="Eşleştirme kaydı bulunamadı.")
    await session.delete(mapping)
    await session.flush()
    return APIResponse(data={"ok": True})


@router.get("/material-mappings/suggest", response_model=APIResponse)
async def suggest_material_mapping(
    code: str = Query(default=""),
    name: str = Query(default=""),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    code = code.strip()
    name = name.strip()

    if not code and not name:
        return APIResponse(data={"suggestions": []})

    conditions = []
    if code:
        conditions.append(MaterialMappingLog.supplier_material_code == code)
    if name:
        conditions.append(MaterialMappingLog.supplier_material_name.ilike(f"%{name}%"))

    result = await session.execute(
        select(MaterialMappingLog)
        .where(sa_or(*conditions))
        .order_by(MaterialMappingLog.updated_at.desc())
        .limit(5)
    )
    items = result.scalars().all()

    return APIResponse(data={"suggestions": [
        {
            "id": str(m.id),
            "supplier_material_code": m.supplier_material_code,
            "supplier_material_name": m.supplier_material_name,
            "our_material_id": str(m.our_material_id) if m.our_material_id else None,
            "our_material_code": m.our_material_code,
            "our_material_name": m.our_material_name,
            "partner_id": str(m.partner_id) if m.partner_id else None,
            "partner_name": m.partner_name,
        }
        for m in items
    ]})
