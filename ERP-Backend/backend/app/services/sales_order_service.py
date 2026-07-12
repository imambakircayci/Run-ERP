"""Satış siparişi — paket snapshot, onayda rezervasyon."""

from __future__ import annotations

import math
import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.exc import MissingGreenlet
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.services.material_usage_guard import assert_material_usable, assert_uom_for_material
from app.services.partner_usage_guard import assert_partner_usable
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.warehouse import Warehouse
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_invoice_line import SalesInvoiceLine
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.models.procurement.purchase_requisition_line import PurchaseRequisitionLine
from app.models.sales.sales_requirement_plan_header import SalesRequirementPlanHeader
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.repositories.production_order_repository import ProductionOrderRepository
from app.repositories.purchase_order_repository import PurchaseOrderRepository
from app.repositories.sales_order_repository import SalesOrderRepository
from app.repositories.sales_stock_reservation_repository import SalesStockReservationRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.sales import (
    FlowPostedDocumentRef,
    FlowReturnOrderRef,
    SalesOrderCreate,
    SalesOrderCreateFromQuote,
    ReturnCreditContextInvoice,
    ReturnCreditContextLine,
    SalesOrderFlowSummaryItem,
    SalesOrderHeaderResponse,
    SalesOrderLineResponse,
    SalesOrderReturnCreditContext,
    SalesOrderUpdate,
    SalesReturnOrderDraftCreate,
)
from app.services.bom_service import BomService
from app.services.sales_requirement_plan_service import SalesRequirementPlanService
from app.services.sales_invoice_service import SalesInvoiceService
from app.services.sales_order_money import header_grand_total_inc_vat
from app.services.sales_settings_service import SalesSettingsService
from app.services.stock_service import StockService
from app.services.production_service import ProductionService
from app.services.purchase_requisition_service import PurchaseRequisitionService


def _money_decimal(val: object) -> Decimal:
    if val is None:
        return Decimal("0")
    if isinstance(val, Decimal):
        return val
    try:
        return Decimal(str(val))
    except Exception:
        return Decimal("0")


def _optional_header_str(value: str | None, *, max_len: int, label: str) -> str | None:
    """DB varchar sınırı — taşarsa commit öncesi IntegrityError (500) yerine anlamlı 400."""
    if value is None:
        return None
    s = value.strip()
    if not s:
        return None
    if len(s) > max_len:
        raise ERPException(status_code=400, detail=f"{label} en fazla {max_len} karakter olabilir.")
    return s


class SalesOrderService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._order_repo = SalesOrderRepository(session)
        self._partner_repo = PartnerRepository(session)
        self._res_repo = SalesStockReservationRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._stock = StockService(session, tenant_id=tenant_id)
        self._bom = BomService(session, tenant_id=tenant_id)
        self._settings = SalesSettingsService(session)

    @staticmethod
    def header_hard_delete_allowed(header: SalesOrderHeader) -> bool:
        """`delete_uninvoiced` ile aynı önkoşullar (kalıcı silme yapılmadan)."""
        invoices = getattr(header, "invoices", None) or []
        if len(invoices) > 0:
            return False
        for line in header.lines:
            if _money_decimal(line.delivered_quantity) > 0 or _money_decimal(line.invoiced_quantity) > 0:
                return False
        for d in getattr(header, "deliveries", None) or []:
            if (d.status or "").strip().upper() == "POSTED":
                return False
        return True

    async def _direct_credit_note_qty_by_source_line(
        self,
        source_invoice_id: uuid.UUID,
    ) -> dict[uuid.UUID, Decimal]:
        """Kaynak faturadan direkt açılmış iade faturaları; iade siparişine bağlı credit note'lar ayrıca sayılmaz."""
        stmt = (
            select(SalesInvoiceLine.source_invoice_line_id, func.sum(SalesInvoiceLine.quantity))
            .join(SalesInvoiceHeader, SalesInvoiceLine.header_id == SalesInvoiceHeader.id)
            .outerjoin(SalesOrderHeader, SalesInvoiceHeader.sales_order_id == SalesOrderHeader.id)
            .where(
                SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
                SalesInvoiceHeader.status.in_(("DRAFT", "POSTING", "POSTED")),
                SalesInvoiceHeader.source_invoice_id == source_invoice_id,
                SalesInvoiceLine.source_invoice_line_id.is_not(None),
                or_(
                    SalesInvoiceHeader.sales_order_id.is_(None),
                    SalesOrderHeader.id.is_(None),
                    SalesOrderHeader.order_kind != "RETURN",
                ),
            )
            .group_by(SalesInvoiceLine.source_invoice_line_id)
        )
        rows = (await self._session.execute(stmt)).all()
        return {sid: Decimal(str(qty or 0)) for sid, qty in rows if sid is not None}

    async def _allocated_return_order_qty_by_source_line(
        self,
        source_invoice_id: uuid.UUID,
        *,
        exclude_order_id: uuid.UUID | None = None,
    ) -> dict[uuid.UUID, Decimal]:
        """Aktif iade siparişlerinin kaynak fatura satırını tüketen miktarı."""
        stmt = (
            select(SalesOrderLine.source_invoice_line_id, func.sum(SalesOrderLine.quantity))
            .join(SalesOrderHeader, SalesOrderLine.header_id == SalesOrderHeader.id)
            .where(
                SalesOrderHeader.order_kind == "RETURN",
                SalesOrderHeader.status != "CANCELLED",
                SalesOrderHeader.source_invoice_id == source_invoice_id,
                SalesOrderLine.source_invoice_line_id.is_not(None),
            )
            .group_by(SalesOrderLine.source_invoice_line_id)
        )
        if exclude_order_id is not None:
            stmt = stmt.where(SalesOrderHeader.id != exclude_order_id)
        rows = (await self._session.execute(stmt)).all()
        return {sid: Decimal(str(qty or 0)) for sid, qty in rows if sid is not None}

    async def _source_invoice_return_caps_by_line(
        self,
        source_invoice_id: uuid.UUID,
        *,
        exclude_return_order_id: uuid.UUID | None = None,
    ) -> dict[uuid.UUID, tuple[Decimal, Decimal, Decimal]]:
        """Kaynak fatura satırı id -> (fatura miktarı, ayrılmış iade toplamı, kalan iade tavanı).

        Ayrılmış toplam = direkt iade faturaları + aktif iade siparişleri. İade siparişine bağlı
        credit note'lar sipariş miktarı içinde sayıldığı için ayrıca eklenmez.
        """
        direct_credit = await self._direct_credit_note_qty_by_source_line(source_invoice_id)
        return_orders = await self._allocated_return_order_qty_by_source_line(
            source_invoice_id,
            exclude_order_id=exclude_return_order_id,
        )
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == source_invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            return {}
        out: dict[uuid.UUID, tuple[Decimal, Decimal, Decimal]] = {}
        for ln in inv.lines:
            if ln.material_id is None:
                continue
            inv_q = Decimal(str(ln.quantity or 0))
            allocated = direct_credit.get(ln.id, Decimal("0")) + return_orders.get(ln.id, Decimal("0"))
            max_r = inv_q - allocated
            if max_r < 0:
                max_r = Decimal("0")
            out[ln.id] = (inv_q, allocated, max_r)
        return out

    async def _validate_return_order_lines_against_source(self, header: SalesOrderHeader) -> None:
        if (header.order_kind or "").strip().upper() != "RETURN" or header.source_invoice_id is None:
            return
        caps = await self._source_invoice_return_caps_by_line(
            header.source_invoice_id,
            exclude_return_order_id=getattr(header, "id", None),
        )
        package_roots_with_children = {
            ln.parent_line_id
            for ln in header.lines
            if ln.parent_line_id is not None and ln.line_kind == "PACKAGE_COMPONENT"
        }
        for ln in header.lines:
            if ln.line_kind == "PACKAGE_ROOT" and ln.id in package_roots_with_children:
                continue
            if ln.line_kind not in ("NORMAL", "PACKAGE_COMPONENT", "PACKAGE_ROOT"):
                continue
            if ln.source_invoice_line_id is None:
                raise ERPException(
                    status_code=400,
                    detail=f"İade siparişi satır {ln.line_no}: kaynak fatura satırı (source_invoice_line_id) zorunludur.",
                )
            tup = caps.get(ln.source_invoice_line_id)
            if tup is None:
                raise ERPException(
                    status_code=400,
                    detail=f"İade siparişi satır {ln.line_no}: kaynak fatura satırı geçersiz veya malzemesiz.",
                )
            _, _, max_r = tup
            q = _money_decimal(ln.quantity)
            if q > max_r + Decimal("0.0000001"):
                raise ERPException(
                    status_code=400,
                    detail=(
                        f"İade siparişi satır {ln.line_no}: miktar ({q}) kaynak fatura için kalan iade "
                        f"tavanını ({max_r}) aşıyor."
                    ),
                )

    async def to_header_response_dict(
        self,
        h: SalesOrderHeader,
        *,
        enrich_return_caps: bool = True,
    ) -> dict:
        lines_sorted = sorted(h.lines, key=lambda x: x.line_no)
        cap_by_src: dict[uuid.UUID, tuple[Decimal, Decimal, Decimal]] = {}
        if (
            enrich_return_caps
            and (getattr(h, "order_kind", None) or "").strip().upper() == "RETURN"
            and h.source_invoice_id is not None
        ):
            cap_by_src = await self._source_invoice_return_caps_by_line(
                h.source_invoice_id,
                exclude_return_order_id=h.id,
            )

        proc_map: dict[uuid.UUID, str | None] = {}
        if lines_sorted:
            mids = {ln.material_id for ln in lines_sorted}
            stmt_m = (
                select(MaterialMaster.id, MaterialMaster.procurement_type).where(MaterialMaster.id.in_(mids))
            )
            res_m = await self._session.execute(stmt_m)
            proc_map = {}
            for mid, pt in res_m.all():
                raw = (pt or "").strip().lower()
                proc_map[mid] = raw if raw else None

        line_models: list[SalesOrderLineResponse] = []
        for x in lines_sorted:
            row = SalesOrderLineResponse.model_validate(x)
            pt = proc_map.get(x.material_id)
            row = row.model_copy(update={"material_procurement_type": pt})
            sid = x.source_invoice_line_id
            if sid and cap_by_src:
                tup = cap_by_src.get(sid)
                if tup:
                    inv_q, done, max_r = tup
                    row = row.model_copy(
                        update={
                            "return_source_invoice_quantity": inv_q,
                            "return_already_returned_quantity": done,
                            "return_max_returnable_quantity": max_r,
                        },
                    )
                else:
                    # Kaynak faturada bu satır yok / tavan hesaplanamadı — iade faturası ile uyum için 0
                    row = row.model_copy(
                        update={"return_max_returnable_quantity": Decimal("0")},
                    )
            line_models.append(row)

        payload = SalesOrderHeaderResponse(
            id=h.id,
            partner_id=h.partner_id,
            order_date=h.order_date,
            due_date=h.due_date,
            document_no=h.document_no,
            reference_no=h.reference_no,
            order_kind=(getattr(h, "order_kind", None) or "NORMAL").strip().upper(),
            source_invoice_id=getattr(h, "source_invoice_id", None),
            status=h.status,
            currency_code=h.currency_code,
            exchange_rate=h.exchange_rate,
            exchange_rate_date=h.exchange_rate_date,
            quote_reference=h.quote_reference,
            quote_date=h.quote_date,
            delivery_note_policy=h.delivery_note_policy,
            warehouse_id=h.warehouse_id,
            header_discount_type=h.header_discount_type,
            header_discount_value=h.header_discount_value,
            show_package_components_on_order_screen=h.show_package_components_on_order_screen,
            show_package_components_on_order_output=h.show_package_components_on_order_output,
            show_package_components_on_invoice=h.show_package_components_on_invoice,
            allow_package_component_price_edit=h.allow_package_component_price_edit,
            allow_cumulative_package_price_edit=h.allow_cumulative_package_price_edit,
            notes=h.notes,
            ship_to_address_snapshot=getattr(h, "ship_to_address_snapshot", None),
            order_title=getattr(h, "order_title", None),
            special_case_code=getattr(h, "special_case_code", None),
            special_case_note=getattr(h, "special_case_note", None),
            created_by=h.created_by,
            created_at=h.created_at,
            updated_at=h.updated_at,
            lines=line_models,
            hard_delete_allowed=SalesOrderService.header_hard_delete_allowed(h),
        )
        return payload.model_dump(mode="json")

    def _vat_for_line(self, mat, override: Decimal | None) -> Decimal:
        if override is not None:
            return Decimal(str(override))
        if mat.sales_vat_rate is not None:
            return Decimal(str(mat.sales_vat_rate))
        vat_raw = getattr(mat, "vat_rate", None)
        if vat_raw is None:
            return Decimal("0")
        return Decimal(str(vat_raw))

    def _otv_for_line(self, mat, override: Decimal | None) -> Decimal:
        if override is not None:
            return Decimal(str(override))
        return Decimal(str(getattr(mat, "special_consumption_tax_rate", 0) or 0))

    async def create(self, data: SalesOrderCreate, *, user_id: uuid.UUID | None = None) -> SalesOrderHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir satır girilmelidir.")

        partner = await self._partner_repo.get_by_id(data.partner_id)
        if not partner:
            raise ERPException(status_code=400, detail="İş ortağı bulunamadı.")
        assert_partner_usable(partner, "sales")
        if data.warehouse_id is not None:
            wh = await self._session.get(Warehouse, data.warehouse_id)
            if wh is None:
                raise ERPException(status_code=400, detail="Depo bulunamadı.")
            if not wh.is_active:
                raise ERPException(status_code=400, detail="Depo pasif; siparişte kullanılamaz.")

        settings = await self._settings.get_or_create_defaults()

        cc = data.currency_code.strip().upper()[:3]
        if cc != "TRY":
            if data.exchange_rate is None or Decimal(str(data.exchange_rate)) <= 0:
                raise ERPException(
                    status_code=400,
                    detail="TRY dışı para biriminde kur (1 birim döviz = ? TRY) ve kur tarihi zorunludur.",
                )
            if data.exchange_rate_date is None:
                raise ERPException(status_code=400, detail="Kur tarihi zorunludur.")

        header = SalesOrderHeader(
            partner_id=data.partner_id,
            order_date=data.order_date,
            due_date=data.due_date,
            document_no=_optional_header_str(data.document_no, max_len=64, label="Belge numarası"),
            reference_no=_optional_header_str(data.reference_no, max_len=128, label="Referans"),
            status="DRAFT",
            currency_code=cc,
            exchange_rate=Decimal(str(data.exchange_rate)) if data.exchange_rate is not None else None,
            exchange_rate_date=data.exchange_rate_date,
            delivery_note_policy=data.delivery_note_policy,
            warehouse_id=data.warehouse_id,
            header_discount_type=data.header_discount_type,
            header_discount_value=Decimal(str(data.header_discount_value)) if data.header_discount_value is not None else None,
            show_package_components_on_order_screen=settings.show_package_components_on_order_screen,
            show_package_components_on_order_output=settings.show_package_components_on_order_output,
            show_package_components_on_invoice=settings.show_package_components_on_invoice,
            allow_package_component_price_edit=settings.allow_package_component_price_edit,
            allow_cumulative_package_price_edit=settings.allow_cumulative_package_price_edit,
            notes=data.notes.strip() if data.notes else None,
            ship_to_address_snapshot=data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None,
            order_title=(data.order_title.strip()[:200] or None) if data.order_title else None,
            special_case_code=(data.special_case_code.strip()[:50] or None) if data.special_case_code else None,
            special_case_note=data.special_case_note.strip() if data.special_case_note else None,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()

        line_no = 1
        for line_in in data.lines:
            mat = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat:
                raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
            assert_material_usable(mat, "sales")
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")
            assert_uom_for_material(mat, line_in.unit_of_measure_id)

            vat = self._vat_for_line(mat, line_in.vat_rate)
            otv = self._otv_for_line(mat, line_in.otv_rate)

            if getattr(mat, "bundle_type", None) == "DYNAMIC":
                _bom_id, leaves = await self._bom.compute_dynamic_bundle_leaf_needs(
                    material_id=mat.id,
                    quantity=line_in.quantity,
                )
                root = SalesOrderLine(
                    header_id=header.id,
                    line_no=line_no,
                    parent_line_id=None,
                    line_kind="PACKAGE_ROOT",
                    material_id=mat.id,
                    material_number_snapshot=mat.material_number,
                    material_name_snapshot=mat.name,
                    material_type_snapshot=mat.material_type,
                    unit_of_measure_id=line_in.unit_of_measure_id,
                    quantity=line_in.quantity,
                    unit_price=None,
                    line_discount_percent=line_in.line_discount_percent,
                    line_discount_amount=Decimal(str(line_in.line_discount_amount))
                    if line_in.line_discount_amount is not None
                    else None,
                    vat_rate=vat,
                    otv_rate=otv,
                    bom_header_id_snapshot=_bom_id,
                    description_snapshot=None,
                )
                self._session.add(root)
                await self._session.flush()
                line_no += 1

                child_total = Decimal("0")
                for leaf_id, leaf_qty in sorted(leaves.items(), key=lambda x: str(x[0])):
                    if leaf_qty <= 0:
                        continue
                    leaf_mat = await self._mat_repo.get_by_id(leaf_id)
                    if not leaf_mat:
                        continue
                    leaf_uom = leaf_mat.stock_unit_of_measure_id or leaf_mat.base_unit_of_measure_id
                    if leaf_uom is None:
                        raise ERPException(
                            status_code=400,
                            detail=(
                                f"Paket bileşeni için ölçü birimi tanımlı değil: "
                                f"{leaf_mat.material_number or leaf_mat.id}"
                            ),
                        )
                    cup = _money_decimal(getattr(leaf_mat, "sales_price", None))
                    child_total += leaf_qty * cup
                    comp = SalesOrderLine(
                        header_id=header.id,
                        line_no=line_no,
                        parent_line_id=root.id,
                        line_kind="PACKAGE_COMPONENT",
                        material_id=leaf_id,
                        material_number_snapshot=leaf_mat.material_number,
                        material_name_snapshot=leaf_mat.name,
                        material_type_snapshot=leaf_mat.material_type,
                        unit_of_measure_id=leaf_uom,
                        quantity=leaf_qty,
                        unit_price=cup,
                        line_discount_percent=None,
                        line_discount_amount=None,
                        vat_rate=self._vat_for_line(leaf_mat, None),
                        otv_rate=self._otv_for_line(leaf_mat, None),
                        bom_header_id_snapshot=None,
                        description_snapshot=None,
                    )
                    self._session.add(comp)
                    line_no += 1

                if line_in.unit_price is not None:
                    root.unit_price = Decimal(str(line_in.unit_price))
                else:
                    root.unit_price = (child_total / line_in.quantity) if line_in.quantity else Decimal("0")
            else:
                up = (
                    Decimal(str(line_in.unit_price))
                    if line_in.unit_price is not None
                    else _money_decimal(getattr(mat, "sales_price", None))
                )
                ln = SalesOrderLine(
                    header_id=header.id,
                    line_no=line_no,
                    parent_line_id=None,
                    line_kind="NORMAL",
                    material_id=mat.id,
                    material_number_snapshot=mat.material_number,
                    material_name_snapshot=mat.name,
                    material_type_snapshot=mat.material_type,
                    unit_of_measure_id=line_in.unit_of_measure_id,
                    quantity=line_in.quantity,
                    unit_price=up,
                    line_discount_percent=line_in.line_discount_percent,
                    line_discount_amount=Decimal(str(line_in.line_discount_amount))
                    if line_in.line_discount_amount is not None
                    else None,
                    vat_rate=vat,
                    otv_rate=otv,
                    bom_header_id_snapshot=None,
                    description_snapshot=None,
                )
                self._session.add(ln)
                line_no += 1

        await self._session.flush()
        await self._ensure_order_reservations(header, enforce_available=False)
        await self._session.flush()
        out = await self._order_repo.get_with_lines(header.id)
        return out or header

    async def create_from_quote(
        self,
        data: SalesOrderCreateFromQuote,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesOrderHeader:
        payload = SalesOrderCreate.model_validate(data.model_dump(exclude={"quote_reference", "quote_date"}))
        header = await self.create(payload, user_id=user_id)
        header.quote_reference = data.quote_reference.strip()[:100]
        header.quote_date = data.quote_date
        await self._session.flush()
        out = await self._order_repo.get_with_lines(header.id)
        return out or header

    async def create_return_order_draft_from_invoice(
        self,
        data: SalesReturnOrderDraftCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesOrderHeader:
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == data.source_invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            raise ERPException(status_code=404, detail="Kaynak fatura bulunamadı.")
        if (inv.status or "").strip().upper() != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı faturalardan iade siparişi açılabilir.")
        if (inv.invoice_kind or "STANDARD").strip().upper() != "STANDARD":
            raise ERPException(status_code=400, detail="Kaynak belge normal satış faturası olmalıdır.")
        if inv.sales_order_id is None:
            raise ERPException(
                status_code=400,
                detail="Siparişe bağlı olmayan (serbest) satış faturasında iade siparişi açılamaz; iade faturası ekranından devam edin.",
            )

        existing_draft_stmt = (
            select(SalesOrderHeader)
            .where(
                SalesOrderHeader.order_kind == "RETURN",
                SalesOrderHeader.source_invoice_id == inv.id,
                SalesOrderHeader.status == "DRAFT",
            )
            .order_by(SalesOrderHeader.created_at.desc())
            .options(selectinload(SalesOrderHeader.lines))
        )
        existing_draft = (await self._session.execute(existing_draft_stmt)).scalars().first()
        if existing_draft is not None and len(existing_draft.lines) > 0:
            out_existing = await self._order_repo.get_with_lines(existing_draft.id)
            return out_existing or existing_draft

        caps = await self._source_invoice_return_caps_by_line(inv.id)

        orig_order_stmt = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == inv.sales_order_id)
            .options(selectinload(SalesOrderHeader.lines))
        )
        orig_order = (await self._session.execute(orig_order_stmt)).scalar_one_or_none()
        source_order_lines = {ln.id: ln for ln in (orig_order.lines if orig_order else [])}

        flat_rows: list[tuple[SalesInvoiceLine, Decimal]] = []
        package_rows: dict[uuid.UUID, list[tuple[SalesInvoiceLine, SalesOrderLine, Decimal]]] = {}
        for il in sorted(inv.lines, key=lambda x: (x.line_no, x.created_at)):
            if il.material_id is None or il.unit_of_measure_id is None:
                continue
            inv_q = Decimal(str(il.quantity or 0))
            _src_q, _allocated, max_r = caps.get(il.id, (inv_q, Decimal("0"), inv_q))
            if max_r <= Decimal("0"):
                continue
            order_line = source_order_lines.get(il.sales_order_line_id) if il.sales_order_line_id else None
            if (
                order_line is not None
                and order_line.line_kind == "PACKAGE_COMPONENT"
                and order_line.parent_line_id is not None
                and order_line.parent_line_id in source_order_lines
            ):
                package_rows.setdefault(order_line.parent_line_id, []).append((il, order_line, max_r))
            else:
                flat_rows.append((il, min(inv_q, max_r)))

        if not flat_rows and not package_rows:
            raise ERPException(
                status_code=400,
                detail="Faturada iade siparişine aktarılacak malzeme satırı yok.",
            )

        delivery_note_policy = "REQUIRED"
        if orig_order is not None:
            pol = (orig_order.delivery_note_policy or "REQUIRED").strip().upper()
            delivery_note_policy = pol if pol in ("REQUIRED", "NOT_USED") else "REQUIRED"

        settings = await self._settings.get_or_create_defaults()
        header = SalesOrderHeader(
            partner_id=inv.partner_id,
            order_date=date.today(),
            due_date=inv.due_date,
            document_no=None,
            reference_no=None,
            status="DRAFT",
            currency_code=(inv.currency_code or "TRY").strip().upper()[:3],
            exchange_rate=inv.exchange_rate,
            exchange_rate_date=inv.exchange_rate_date,
            delivery_note_policy=delivery_note_policy,
            warehouse_id=inv.warehouse_id,
            order_kind="RETURN",
            source_invoice_id=inv.id,
            header_discount_type="none",
            header_discount_value=None,
            show_package_components_on_order_screen=settings.show_package_components_on_order_screen,
            show_package_components_on_order_output=settings.show_package_components_on_order_output,
            show_package_components_on_invoice=settings.show_package_components_on_invoice,
            allow_package_component_price_edit=settings.allow_package_component_price_edit,
            allow_cumulative_package_price_edit=settings.allow_cumulative_package_price_edit,
            notes=None,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()

        line_no = 1
        for il, eff_q in flat_rows:
            self._session.add(
                SalesOrderLine(
                    header_id=header.id,
                    line_no=line_no,
                    parent_line_id=None,
                    line_kind="NORMAL",
                    material_id=il.material_id,
                    material_number_snapshot=il.material_number_snapshot,
                    material_name_snapshot=il.material_name_snapshot,
                    material_type_snapshot=il.material_type_snapshot,
                    unit_of_measure_id=il.unit_of_measure_id,
                    quantity=eff_q,
                    unit_price=il.unit_price,
                    line_discount_percent=il.line_discount_percent,
                    line_discount_amount=il.line_discount_amount,
                    vat_rate=il.vat_rate,
                    otv_rate=il.otv_rate,
                    bom_header_id_snapshot=None,
                    delivered_quantity=Decimal("0"),
                    invoiced_quantity=Decimal("0"),
                    description_snapshot=il.description_snapshot,
                    source_invoice_line_id=il.id,
                ),
            )
            line_no += 1

        for root_id, rows in package_rows.items():
            root_src = source_order_lines[root_id]
            root_qty = Decimal(str(root_src.quantity or 0))
            if root_qty <= 0:
                continue
            package_caps: list[Decimal] = []
            for _il, comp_src, max_r in rows:
                comp_qty = Decimal(str(comp_src.quantity or 0))
                if comp_qty > 0:
                    package_caps.append((max_r * root_qty) / comp_qty)
            if not package_caps:
                continue
            package_qty = min([root_qty, *package_caps])
            if package_qty <= 0:
                continue
            root_line = SalesOrderLine(
                header_id=header.id,
                line_no=line_no,
                parent_line_id=None,
                line_kind="PACKAGE_ROOT",
                material_id=root_src.material_id,
                material_number_snapshot=root_src.material_number_snapshot,
                material_name_snapshot=root_src.material_name_snapshot,
                material_type_snapshot=root_src.material_type_snapshot,
                unit_of_measure_id=root_src.unit_of_measure_id,
                quantity=package_qty,
                unit_price=root_src.unit_price,
                line_discount_percent=root_src.line_discount_percent,
                line_discount_amount=root_src.line_discount_amount,
                vat_rate=root_src.vat_rate,
                otv_rate=root_src.otv_rate,
                bom_header_id_snapshot=root_src.bom_header_id_snapshot,
                delivered_quantity=Decimal("0"),
                invoiced_quantity=Decimal("0"),
                description_snapshot=root_src.description_snapshot,
                source_invoice_line_id=None,
            )
            self._session.add(root_line)
            await self._session.flush()
            line_no += 1
            for il, comp_src, max_r in rows:
                comp_qty = Decimal(str(comp_src.quantity or 0))
                if comp_qty <= 0:
                    continue
                eff_q = min(max_r, (package_qty * comp_qty) / root_qty)
                if eff_q <= 0:
                    continue
                self._session.add(
                    SalesOrderLine(
                        header_id=header.id,
                        line_no=line_no,
                        parent_line_id=root_line.id,
                        line_kind="PACKAGE_COMPONENT",
                        material_id=comp_src.material_id,
                        material_number_snapshot=il.material_number_snapshot or comp_src.material_number_snapshot,
                        material_name_snapshot=il.material_name_snapshot or comp_src.material_name_snapshot,
                        material_type_snapshot=il.material_type_snapshot or comp_src.material_type_snapshot,
                        unit_of_measure_id=il.unit_of_measure_id or comp_src.unit_of_measure_id,
                        quantity=eff_q,
                        unit_price=il.unit_price,
                        line_discount_percent=il.line_discount_percent,
                        line_discount_amount=il.line_discount_amount,
                        vat_rate=il.vat_rate,
                        otv_rate=il.otv_rate,
                        bom_header_id_snapshot=comp_src.bom_header_id_snapshot,
                        delivered_quantity=Decimal("0"),
                        invoiced_quantity=Decimal("0"),
                        description_snapshot=il.description_snapshot or comp_src.description_snapshot,
                        source_invoice_line_id=il.id,
                    ),
                )
                line_no += 1
        await self._session.flush()
        out = await self._order_repo.get_with_lines(header.id)
        return out or header

    async def update(
        self,
        order_id: uuid.UUID,
        data: SalesOrderUpdate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesOrderHeader:
        header = await self._order_repo.get_with_lines(order_id)
        if not header:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if header.status not in ("DRAFT", "CONFIRMED"):
            raise ERPException(status_code=400, detail="Yalnızca taslak veya fatura oluşmamış onaylı sipariş güncellenebilir.")
        if header.status == "CONFIRMED":
            any_invoiced = any((_money_decimal(ln.invoiced_quantity) > 0) for ln in header.lines)
            if any_invoiced:
                raise ERPException(status_code=400, detail="Fatura oluşmuş onaylı sipariş güncellenemez.")
        any_delivered = any(_money_decimal(ln.delivered_quantity) > 0 for ln in header.lines)
        if any_delivered:
            raise ERPException(
                status_code=400,
                detail="Teslimat (irsaliye) ile kapatılmış miktar olan sipariş güncellenemez.",
            )
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir satır girilmelidir.")

        partner = await self._partner_repo.get_by_id(data.partner_id)
        if not partner:
            raise ERPException(status_code=400, detail="İş ortağı bulunamadı.")
        assert_partner_usable(partner, "sales")
        if data.warehouse_id is not None:
            wh = await self._session.get(Warehouse, data.warehouse_id)
            if wh is None:
                raise ERPException(status_code=400, detail="Depo bulunamadı.")
            if not wh.is_active:
                raise ERPException(status_code=400, detail="Depo pasif; siparişte kullanılamaz.")

        cc = data.currency_code.strip().upper()[:3]
        if cc != "TRY":
            if data.exchange_rate is None or Decimal(str(data.exchange_rate)) <= 0:
                raise ERPException(
                    status_code=400,
                    detail="TRY dışı para biriminde kur (1 birim döviz = ? TRY) ve kur tarihi zorunludur.",
                )
            if data.exchange_rate_date is None:
                raise ERPException(status_code=400, detail="Kur tarihi zorunludur.")

        # Eski açık rezervleri serbest bırak ve eski satırları temizle.
        wh_id = await self._resolve_warehouse_id(header)
        for res in list(header.reservations):
            open_q = _money_decimal(res.quantity_open)
            if open_q > 0:
                await self._stock.apply_reservation_delta(
                    material_id=res.material_id,
                    warehouse_id=wh_id,
                    delta=-open_q,
                )
            await self._session.delete(res)
        for ln in list(header.lines):
            await self._session.delete(ln)
        await self._session.flush()

        header.partner_id = data.partner_id
        header.order_date = data.order_date
        header.due_date = data.due_date
        header.document_no = _optional_header_str(data.document_no, max_len=64, label="Belge numarası")
        header.reference_no = _optional_header_str(data.reference_no, max_len=128, label="Referans")
        header.currency_code = cc
        header.exchange_rate = Decimal(str(data.exchange_rate)) if data.exchange_rate is not None else None
        header.exchange_rate_date = data.exchange_rate_date
        header.delivery_note_policy = data.delivery_note_policy
        header.warehouse_id = data.warehouse_id
        header.header_discount_type = data.header_discount_type
        header.header_discount_value = Decimal(str(data.header_discount_value)) if data.header_discount_value is not None else None
        header.notes = data.notes.strip() if data.notes else None
        header.ship_to_address_snapshot = data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None
        header.order_title = (data.order_title.strip()[:200] or None) if data.order_title else None
        header.special_case_code = (data.special_case_code.strip()[:50] or None) if data.special_case_code else None
        header.special_case_note = data.special_case_note.strip() if data.special_case_note else None
        if user_id is not None:
            header.created_by = user_id

        order_kind_up = (header.order_kind or "NORMAL").strip().upper()
        line_no = 1
        return_root_by_key: dict[str, uuid.UUID] = {}
        for line_in in data.lines:
            mat = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat:
                raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
            assert_material_usable(mat, "sales")
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")
            assert_uom_for_material(mat, line_in.unit_of_measure_id)

            vat = self._vat_for_line(mat, line_in.vat_rate)
            otv = self._otv_for_line(mat, line_in.otv_rate)

            input_line_kind = (getattr(line_in, "line_kind", None) or "NORMAL").strip().upper()
            if order_kind_up == "RETURN" and input_line_kind == "PACKAGE_ROOT":
                root = SalesOrderLine(
                    header_id=header.id,
                    line_no=line_no,
                    parent_line_id=None,
                    line_kind="PACKAGE_ROOT",
                    material_id=mat.id,
                    material_number_snapshot=mat.material_number,
                    material_name_snapshot=mat.name,
                    material_type_snapshot=mat.material_type,
                    unit_of_measure_id=line_in.unit_of_measure_id,
                    quantity=line_in.quantity,
                    unit_price=Decimal(str(line_in.unit_price)) if line_in.unit_price is not None else None,
                    line_discount_percent=line_in.line_discount_percent,
                    line_discount_amount=Decimal(str(line_in.line_discount_amount))
                    if line_in.line_discount_amount is not None
                    else None,
                    vat_rate=vat,
                    otv_rate=otv,
                    bom_header_id_snapshot=None,
                    description_snapshot=None,
                    source_invoice_line_id=None,
                )
                self._session.add(root)
                await self._session.flush()
                if getattr(line_in, "line_key", None):
                    return_root_by_key[str(line_in.line_key)] = root.id
                line_no += 1
                continue

            if order_kind_up == "RETURN" and input_line_kind == "PACKAGE_COMPONENT":
                src_inv_ln = line_in.source_invoice_line_id
                if src_inv_ln is None:
                    raise ERPException(
                        status_code=400,
                        detail="İade siparişi paket alt satırında kaynak fatura satırı zorunludur.",
                    )
                parent_key = str(getattr(line_in, "parent_key", None) or "")
                parent_line_id = return_root_by_key.get(parent_key)
                if parent_line_id is None:
                    raise ERPException(status_code=400, detail="İade siparişi paket alt satırı için üst satır bulunamadı.")
                comp = SalesOrderLine(
                    header_id=header.id,
                    line_no=line_no,
                    parent_line_id=parent_line_id,
                    line_kind="PACKAGE_COMPONENT",
                    material_id=mat.id,
                    material_number_snapshot=mat.material_number,
                    material_name_snapshot=mat.name,
                    material_type_snapshot=mat.material_type,
                    unit_of_measure_id=line_in.unit_of_measure_id,
                    quantity=line_in.quantity,
                    unit_price=Decimal(str(line_in.unit_price)) if line_in.unit_price is not None else None,
                    line_discount_percent=line_in.line_discount_percent,
                    line_discount_amount=Decimal(str(line_in.line_discount_amount))
                    if line_in.line_discount_amount is not None
                    else None,
                    vat_rate=vat,
                    otv_rate=otv,
                    bom_header_id_snapshot=None,
                    description_snapshot=None,
                    source_invoice_line_id=src_inv_ln,
                )
                self._session.add(comp)
                line_no += 1
                continue

            if order_kind_up == "RETURN" and getattr(mat, "bundle_type", None) == "DYNAMIC":
                raise ERPException(
                    status_code=400,
                    detail="İade siparişinde dinamik paket satırı kullanılamaz.",
                )

            if getattr(mat, "bundle_type", None) == "DYNAMIC":
                _bom_id, leaves = await self._bom.compute_dynamic_bundle_leaf_needs(
                    material_id=mat.id,
                    quantity=line_in.quantity,
                )
                root = SalesOrderLine(
                    header_id=header.id,
                    line_no=line_no,
                    parent_line_id=None,
                    line_kind="PACKAGE_ROOT",
                    material_id=mat.id,
                    material_number_snapshot=mat.material_number,
                    material_name_snapshot=mat.name,
                    material_type_snapshot=mat.material_type,
                    unit_of_measure_id=line_in.unit_of_measure_id,
                    quantity=line_in.quantity,
                    unit_price=None,
                    line_discount_percent=line_in.line_discount_percent,
                    line_discount_amount=Decimal(str(line_in.line_discount_amount))
                    if line_in.line_discount_amount is not None
                    else None,
                    vat_rate=vat,
                    otv_rate=otv,
                    bom_header_id_snapshot=_bom_id,
                    description_snapshot=None,
                )
                self._session.add(root)
                await self._session.flush()
                line_no += 1

                child_total = Decimal("0")
                for leaf_id, leaf_qty in sorted(leaves.items(), key=lambda x: str(x[0])):
                    if leaf_qty <= 0:
                        continue
                    leaf_mat = await self._mat_repo.get_by_id(leaf_id)
                    if not leaf_mat:
                        continue
                    leaf_uom = leaf_mat.stock_unit_of_measure_id or leaf_mat.base_unit_of_measure_id
                    if leaf_uom is None:
                        raise ERPException(
                            status_code=400,
                            detail=(
                                f"Paket bileşeni için ölçü birimi tanımlı değil: "
                                f"{leaf_mat.material_number or leaf_mat.id}"
                            ),
                        )
                    cup = _money_decimal(getattr(leaf_mat, "sales_price", None))
                    child_total += leaf_qty * cup
                    comp = SalesOrderLine(
                        header_id=header.id,
                        line_no=line_no,
                        parent_line_id=root.id,
                        line_kind="PACKAGE_COMPONENT",
                        material_id=leaf_id,
                        material_number_snapshot=leaf_mat.material_number,
                        material_name_snapshot=leaf_mat.name,
                        material_type_snapshot=leaf_mat.material_type,
                        unit_of_measure_id=leaf_uom,
                        quantity=leaf_qty,
                        unit_price=cup,
                        line_discount_percent=None,
                        line_discount_amount=None,
                        vat_rate=self._vat_for_line(leaf_mat, None),
                        otv_rate=self._otv_for_line(leaf_mat, None),
                        bom_header_id_snapshot=None,
                        description_snapshot=None,
                    )
                    self._session.add(comp)
                    line_no += 1

                if line_in.unit_price is not None:
                    root.unit_price = Decimal(str(line_in.unit_price))
                else:
                    root.unit_price = (child_total / line_in.quantity) if line_in.quantity else Decimal("0")
            else:
                src_inv_ln = line_in.source_invoice_line_id if order_kind_up == "RETURN" else None
                if order_kind_up == "RETURN" and src_inv_ln is None:
                    raise ERPException(
                        status_code=400,
                        detail="İade siparişi satırında kaynak fatura satırı (source_invoice_line_id) zorunludur.",
                    )
                up = (
                    Decimal(str(line_in.unit_price))
                    if line_in.unit_price is not None
                    else _money_decimal(getattr(mat, "sales_price", None))
                )
                ln = SalesOrderLine(
                    header_id=header.id,
                    line_no=line_no,
                    parent_line_id=None,
                    line_kind="NORMAL",
                    material_id=mat.id,
                    material_number_snapshot=mat.material_number,
                    material_name_snapshot=mat.name,
                    material_type_snapshot=mat.material_type,
                    unit_of_measure_id=line_in.unit_of_measure_id,
                    quantity=line_in.quantity,
                    unit_price=up,
                    line_discount_percent=line_in.line_discount_percent,
                    line_discount_amount=Decimal(str(line_in.line_discount_amount))
                    if line_in.line_discount_amount is not None
                    else None,
                    vat_rate=vat,
                    otv_rate=otv,
                    bom_header_id_snapshot=None,
                    description_snapshot=None,
                    source_invoice_line_id=src_inv_ln,
                )
                self._session.add(ln)
                line_no += 1

        await self._session.flush()
        refreshed = await self._order_repo.get_with_lines(order_id)
        if not refreshed:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        await self._validate_return_order_lines_against_source(refreshed)
        await self._ensure_order_reservations(refreshed, enforce_available=False)
        await self._session.flush()
        out = await self._order_repo.get_with_lines(header.id)
        return out or refreshed

    async def _check_credit_limit(self, header: SalesOrderHeader) -> None:
        partner = await self._partner_repo.get_by_id(header.partner_id)
        if not partner:
            return
        if bool(getattr(partner, "credit_blocked", False)):
            raise ERPException(status_code=400, detail="Kredi bloğu aktif; sipariş onaylanamaz.")
        limit = getattr(partner, "credit_limit", None)
        if limit is None:
            return
        limit_cc = (getattr(partner, "credit_limit_currency", None) or "TRY").strip().upper()[:3]
        if header.currency_code.strip().upper()[:3] != limit_cc:
            return
        exposure_statuses = ["CONFIRMED", "PARTIALLY_DELIVERED", "DELIVERED", "PARTIALLY_INVOICED"]
        existing = await self._order_repo.list_headers_for_credit_check(
            partner.id,
            exposure_statuses,
            exclude_header_id=header.id,
        )
        open_total = sum(header_grand_total_inc_vat(h) for h in existing)
        new_total = header_grand_total_inc_vat(header)
        combined = open_total + new_total
        if combined > limit:
            raise ERPException(
                status_code=400,
                detail=(
                    f"Kredi limiti aşıldı. Limit: {limit} {limit_cc}, mevcut açık sipariş toplamı: {open_total}, "
                    f"bu sipariş tutarı: {new_total}, toplam: {combined}."
                ),
            )

    async def _resolve_warehouse_id(self, header: SalesOrderHeader) -> uuid.UUID:
        if header.warehouse_id is not None:
            return header.warehouse_id
        return await self._stock.get_default_warehouse_id()

    def _line_needs_reservation(self, line: SalesOrderLine) -> bool:
        if line.line_kind == "PACKAGE_ROOT":
            return False
        return line.line_kind in ("NORMAL", "PACKAGE_COMPONENT")

    async def _ensure_order_reservations(
        self,
        header: SalesOrderHeader,
        *,
        enforce_available: bool,
    ) -> None:
        if (header.order_kind or "NORMAL").strip().upper() == "RETURN":
            return
        wh_id = await self._resolve_warehouse_id(header)
        existing = await self._res_repo.list_by_order(header.id)
        open_by_line: dict[uuid.UUID, Decimal] = {}
        for res in existing:
            if res.status != "open" or res.quantity_open <= 0:
                continue
            open_by_line[res.sales_order_line_id] = open_by_line.get(res.sales_order_line_id, Decimal("0")) + res.quantity_open
        # Güncelleme akışında ilişki cache'i eski/silinmiş satırları tutabildiğinden satırları tablodan doğrudan oku.
        line_stmt = (
            select(SalesOrderLine)
            .where(SalesOrderLine.header_id == header.id)
            .order_by(SalesOrderLine.line_no.asc())
        )
        lines = (await self._session.execute(line_stmt)).scalars().all()

        for line in lines:
            if not self._line_needs_reservation(line):
                continue
            mat = await self._mat_repo.get_by_id(line.material_id)
            if not mat or not mat.stock_management_enabled:
                continue

            current_open = open_by_line.get(line.id, Decimal("0"))
            shortfall = line.quantity - current_open
            if shortfall <= 0:
                continue

            res = SalesStockReservation(
                sales_order_id=header.id,
                sales_order_line_id=line.id,
                material_id=line.material_id,
                warehouse_id=wh_id,
                unit_of_measure_id=line.unit_of_measure_id,
                quantity_open=shortfall,
                status="open",
            )
            self._session.add(res)
            await self._stock.apply_reservation_delta(
                material_id=line.material_id,
                warehouse_id=wh_id,
                delta=shortfall,
                enforce_available=enforce_available,
            )

    async def confirm(self, order_id: uuid.UUID, *, user_id: uuid.UUID | None = None) -> SalesOrderHeader:
        header = await self._order_repo.get_with_lines(order_id)
        if not header:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if header.status != "DRAFT":
            raise ERPException(status_code=400, detail="Yalnızca taslak sipariş onaylanabilir.")

        await self._validate_return_order_lines_against_source(header)

        await self._check_credit_limit(header)

        # Yeni siparişlerde rezerv giriş anında yapılır; eski siparişlerde eksik rezerv varsa tamamla.
        await self._ensure_order_reservations(header, enforce_available=False)

        header.status = "CONFIRMED"
        await self._session.flush()

        # Sipariş onayında ihtiyaç planı otomatik onaylanır:
        # - satınalma satırlarından SAT(lar) oluşur
        # - üretim satırlarından PLANNED üretim emirleri oluşur
        if (header.order_kind or "NORMAL").strip().upper() != "RETURN":
            req_plan = SalesRequirementPlanService(self._session, tenant_id=self._tenant_id)
            await req_plan.approve(order_id, user_id=user_id)

        out = await self._order_repo.get_with_lines(header.id)
        return out or header

    async def _purchase_requisition_header_ids_for_sales_order(self, sales_order_id: uuid.UUID) -> list[uuid.UUID]:
        stmt_ln = (
            select(PurchaseRequisitionLine.header_id)
            .distinct()
            .where(PurchaseRequisitionLine.sales_order_header_id == sales_order_id)
        )
        from_ln = list((await self._session.execute(stmt_ln)).scalars().all())

        extras: list[uuid.UUID] = []
        stmt_plan = select(SalesRequirementPlanHeader.procurement_requisition_ids).where(
            SalesRequirementPlanHeader.sales_order_id == sales_order_id,
        )
        raw = (await self._session.execute(stmt_plan)).scalar_one_or_none()
        if isinstance(raw, list):
            for x in raw:
                s = str(x).strip()
                if not s:
                    continue
                try:
                    extras.append(uuid.UUID(s))
                except ValueError:
                    continue

        seen: dict[uuid.UUID, None] = {}
        for h in [*from_ln, *extras]:
            if h is None:
                continue
            seen[h] = None
        return list(seen.keys())

    async def _require_sales_order_requisitions_have_no_linked_sas(self, sales_order_id: uuid.UUID) -> None:
        ids = await self._purchase_requisition_header_ids_for_sales_order(sales_order_id)
        if not ids:
            return
        po_repo = PurchaseOrderRepository(self._session)
        linked = await po_repo.requisition_ids_with_linked_po(ids)
        blocked = sorted(h for h in linked if h in ids)
        if not blocked:
            return
        show = ", ".join(str(u) for u in blocked[:8])
        suf = " …" if len(blocked) > 8 else ""
        raise ERPException(
            status_code=409,
            detail=(
                "Bu siparişe bağlı satın alma talebi/satır satın alma siparişine (SAS) dönüşmüş veya bağlıdır; "
                f"işlem yapılamaz. Talep başlığı kimlikleri: {show}{suf}"
            ),
        )

    async def _delete_sale_linked_requisitions_without_sas(self, sales_order_id: uuid.UUID) -> None:
        ids = await self._purchase_requisition_header_ids_for_sales_order(sales_order_id)
        if not ids:
            return
        pr_svc = PurchaseRequisitionService(self._session)
        for hid in ids:
            await pr_svc.delete_requisition(hid)

    async def _cancel_planned_production_for_sales_order(self, sales_order_id: uuid.UUID) -> None:
        prod_svc = ProductionService(self._session, tenant_id=self._tenant_id)
        repo = ProductionOrderRepository(self._session)
        rows = await repo.list_by_sales_order(sales_order_id)
        for o in rows:
            st = (o.status or "").strip().upper()
            # PLANNED + RELEASED (teyitsiz) kök ve alt emirler iptal edilir; aksi halde release
            # sonrası açılmış RELEASED kök/alt üretim emirleri orphan kalırdı (R-4). Çocuk emirler
            # de source_sales_order_id taşıdığından bu listede gelir ve burada kapsanır.
            if st not in ("PLANNED", "RELEASED"):
                continue
            if getattr(o, "confirmed_quantity", None) is not None and o.confirmed_quantity > Decimal("0"):
                continue
            await prod_svc.cancel_order(o.id)

    async def _release_sales_order_open_reservations(self, header: SalesOrderHeader, *, warehouse_id: uuid.UUID) -> None:
        reservations = await self._res_repo.list_by_order(header.id)
        for res in reservations:
            open_q = res.quantity_open
            if open_q > 0:
                await self._stock.apply_reservation_delta(
                    material_id=res.material_id,
                    warehouse_id=warehouse_id,
                    delta=-open_q,
                )
            res.quantity_open = Decimal("0")
            res.status = "closed"

    async def revoke_confirmation(self, order_id: uuid.UUID, *, user_id: uuid.UUID | None = None) -> SalesOrderHeader:
        del user_id
        header = await self._order_repo.get_with_lines(order_id)
        if not header:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if header.status != "CONFIRMED":
            raise ERPException(status_code=400, detail="Yalnızca onaylı siparişte onay iptali yapılabilir.")

        await self._validate_return_order_lines_against_source(header)

        for line in header.lines:
            if line.delivered_quantity > 0 or line.invoiced_quantity > 0:
                raise ERPException(status_code=400, detail="Teslimat veya fatura oluşmuş siparişte onay iptali yapılamaz.")

        wh_id = await self._resolve_warehouse_id(header)

        if (header.order_kind or "NORMAL").strip().upper() != "RETURN":
            await self._require_sales_order_requisitions_have_no_linked_sas(order_id)
            await self._cancel_planned_production_for_sales_order(order_id)
            await self._delete_sale_linked_requisitions_without_sas(order_id)
            req_plan = SalesRequirementPlanService(self._session, tenant_id=self._tenant_id)
            await req_plan.rebuild_draft_plan(order_id, force_reload_approved=True)

        await self._release_sales_order_open_reservations(header, warehouse_id=wh_id)

        header.status = "DRAFT"
        await self._session.flush()
        out = await self._order_repo.get_with_lines(header.id)
        return out or header

    async def delete_uninvoiced(self, order_id: uuid.UUID) -> None:
        """Satış faturası yok; teslimat ve sipariş satırlarında fiili miktar yoksa siparişi kalıcı siler.

        Taslak irsaliyeler silinir. Açık stok rezervasyonları serbest bırakılır (onaylı sipariş).
        """
        header = await self._order_repo.get_for_hard_delete(order_id)
        if not header:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")

        inv_cnt = await self._session.scalar(
            select(func.count()).select_from(SalesInvoiceHeader).where(SalesInvoiceHeader.sales_order_id == order_id),
        )
        if int(inv_cnt or 0) > 0:
            raise ERPException(status_code=409, detail="Bu siparişe bağlı satış faturası bulunduğundan silinemez.")

        for line in header.lines:
            if _money_decimal(line.delivered_quantity) > 0 or _money_decimal(line.invoiced_quantity) > 0:
                raise ERPException(
                    status_code=409,
                    detail="Teslimat veya fatura miktarı oluşmuş sipariş silinemez.",
                )

        for d in header.deliveries:
            if (d.status or "").strip().upper() == "POSTED":
                raise ERPException(
                    status_code=409,
                    detail="Post edilmiş teslimat irsaliyesi bulunduğundan sipariş silinemez.",
                )

        for d in list(header.deliveries):
            await self._session.delete(d)
        await self._session.flush()

        await self._require_sales_order_requisitions_have_no_linked_sas(order_id)
        await self._cancel_planned_production_for_sales_order(order_id)
        await self._delete_sale_linked_requisitions_without_sas(order_id)

        wh_id = await self._resolve_warehouse_id(header)
        for res in list(header.reservations):
            open_q = _money_decimal(res.quantity_open)
            if open_q > 0:
                await self._stock.apply_reservation_delta(
                    material_id=res.material_id,
                    warehouse_id=wh_id,
                    delta=-open_q,
                )

        await self._session.delete(header)
        await self._session.flush()

    async def get(self, order_id: uuid.UUID) -> SalesOrderHeader | None:
        return await self._order_repo.get_with_lines(order_id)

    async def get_return_credit_context(
        self,
        order_id: uuid.UUID,
        *,
        exclude_credit_note_id: uuid.UUID | None = None,
    ) -> SalesOrderReturnCreditContext:
        """RETURN siparişi için kaynak fatura(lar) ve satır başına önerilen iade miktarı (open_credit_qty)."""
        header = await self._order_repo.get_with_lines(order_id)
        if not header:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if (header.order_kind or "").strip().upper() != "RETURN":
            raise ERPException(status_code=400, detail="Belge bir iade siparişi değil.")
        if header.source_invoice_id is None:
            raise ERPException(status_code=400, detail="İade siparişinde kaynak fatura bağlantısı yok.")

        src_line_ids: list[uuid.UUID] = []
        for ln in header.lines:
            if ln.line_kind in ("NORMAL", "PACKAGE_COMPONENT") and ln.source_invoice_line_id is not None:
                src_line_ids.append(ln.source_invoice_line_id)
        if not src_line_ids:
            raise ERPException(status_code=400, detail="İade siparişinde kaynak fatura satırı yok.")

        stmt_hid = select(SalesInvoiceLine.header_id).where(SalesInvoiceLine.id.in_(src_line_ids)).distinct()
        header_ids = [row[0] for row in (await self._session.execute(stmt_hid)).all()]
        if not header_ids:
            raise ERPException(status_code=400, detail="Kaynak fatura satırları çözümlenemedi.")

        inv_stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id.in_(header_ids))
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        candidates = list((await self._session.execute(inv_stmt)).scalars().unique().all())

        validated: list[SalesInvoiceHeader] = []
        for inv in candidates:
            st = (inv.status or "").strip().upper()
            kind = (inv.invoice_kind or "STANDARD").strip().upper()
            if st != "POSTED" or kind != "STANDARD":
                raise ERPException(
                    status_code=400,
                    detail=f"Kaynak fatura {inv.document_no or inv.id} kayıtlı normal fatura olmalıdır.",
                )
            validated.append(inv)

        def sort_key(h: SalesInvoiceHeader) -> tuple[int, date]:
            prim = 0 if h.id == header.source_invoice_id else 1
            return (prim, h.invoice_date)

        validated.sort(key=sort_key)

        if header.source_invoice_id not in {h.id for h in validated}:
            raise ERPException(status_code=400, detail="İade siparişi kaynak fatura satırları tutarsız.")

        line_owner: dict[uuid.UUID, SalesInvoiceHeader] = {}
        for inv in validated:
            for il in inv.lines:
                line_owner[il.id] = inv

        for sid in src_line_ids:
            if sid not in line_owner:
                raise ERPException(status_code=400, detail="İade satırı kaynak fatura satırına bağlı değil.")

        inv_svc = SalesInvoiceService(self._session, tenant_id=self._tenant_id)
        source_invoices_out: list[ReturnCreditContextInvoice] = []
        policy_req = (header.delivery_note_policy or "").strip().upper() == "REQUIRED"

        for inv in validated:
            caps = await inv_svc.source_invoice_line_return_caps(
                inv.id,
                exclude_credit_header_id=exclude_credit_note_id,
            )
            credited = await inv_svc.credited_qty_by_return_order_for_source_invoice(
                return_order_id=header.id,
                source_invoice_id=inv.id,
                exclude_credit_header_id=exclude_credit_note_id,
            )

            lines_out: list[ReturnCreditContextLine] = []
            for ro_ln in sorted(header.lines, key=lambda x: x.line_no):
                if ro_ln.line_kind not in ("NORMAL", "PACKAGE_COMPONENT") or ro_ln.source_invoice_line_id is None:
                    continue
                if line_owner.get(ro_ln.source_invoice_line_id) is not inv:
                    continue
                sid = ro_ln.source_invoice_line_id
                cap_row = caps.get(sid)
                cap_unavailable = False
                if cap_row is None:
                    src_il = next((x for x in inv.lines if x.id == sid), None)
                    if src_il is None:
                        continue
                    inv_q = _money_decimal(src_il.quantity)
                    max_r = Decimal("0")
                    cap_unavailable = True
                else:
                    inv_q, _done_posted, max_r = cap_row
                ret_ord_q = _money_decimal(ro_ln.quantity)
                cred = credited.get(sid, Decimal("0"))
                remaining_ro = ret_ord_q - cred
                if remaining_ro < 0:
                    remaining_ro = Decimal("0")
                delivered = _money_decimal(ro_ln.delivered_quantity)
                invoiced_ro = _money_decimal(ro_ln.invoiced_quantity)
                logistics_open = delivered - invoiced_ro
                if logistics_open < 0:
                    logistics_open = Decimal("0")
                if policy_req:
                    remaining_ro = min(remaining_ro, logistics_open)
                open_q = min(max_r, remaining_ro)
                if open_q < 0:
                    open_q = Decimal("0")

                lines_out.append(
                    ReturnCreditContextLine(
                        sales_order_line_id=ro_ln.id,
                        source_invoice_line_id=sid,
                        material_id=ro_ln.material_id,
                        material_number_snapshot=ro_ln.material_number_snapshot,
                        material_name_snapshot=ro_ln.material_name_snapshot,
                        unit_of_measure_id=ro_ln.unit_of_measure_id,
                        invoice_line_quantity=inv_q,
                        return_order_line_qty=ret_ord_q,
                        credited_qty_for_return_order=cred,
                        max_returnable_source_line=max_r,
                        open_credit_qty=open_q,
                        source_credit_cap_unavailable=cap_unavailable,
                        delivered_quantity=delivered,
                        logistics_open_qty=logistics_open,
                    ),
                )

            has_open = any(_money_decimal(x.open_credit_qty) > Decimal("0") for x in lines_out)
            source_invoices_out.append(
                ReturnCreditContextInvoice(
                    id=inv.id,
                    document_no=inv.document_no,
                    invoice_date=inv.invoice_date,
                    status=inv.status,
                    invoice_kind=inv.invoice_kind,
                    has_open_credit=has_open,
                    lines=lines_out,
                ),
            )

        return SalesOrderReturnCreditContext(
            return_order_id=header.id,
            return_order_document_no=header.document_no,
            source_invoice_id=header.source_invoice_id,
            partner_id=header.partner_id,
            source_invoices=source_invoices_out,
        )

    async def list_orders(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        statuses: list[str] | None = None,
        partner_id: uuid.UUID | None = None,
        order_date_from: date | None = None,
        order_date_to: date | None = None,
        created_at_from: date | None = None,
        created_at_to: date | None = None,
        document_no: str | None = None,
        currency_code: str | None = None,
    ) -> list[SalesOrderHeader]:
        return await self._order_repo.list_orders(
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

    @staticmethod
    def _flow_quantity_lines(header: SalesOrderHeader) -> list[SalesOrderLine]:
        return [ln for ln in header.lines if ln.line_kind in ("NORMAL", "PACKAGE_ROOT")]

    @staticmethod
    def _flow_package_equivalent_sum(
        header: SalesOrderHeader,
        *,
        quantity_attr: str,
    ) -> Decimal:
        """NORMAL + paket kökü (birim: sipariş satırı). Bileşen miktarları kök birimine çevrilir (min oran)."""
        s = Decimal("0")
        for ln in header.lines:
            if ln.line_kind == "NORMAL":
                s += _money_decimal(getattr(ln, quantity_attr))
            elif ln.line_kind == "PACKAGE_ROOT":
                children = [
                    c
                    for c in header.lines
                    if c.parent_line_id == ln.id and c.line_kind == "PACKAGE_COMPONENT"
                ]
                rq = _money_decimal(ln.quantity)
                if rq <= 0:
                    continue
                if not children:
                    s += _money_decimal(getattr(ln, quantity_attr))
                else:
                    m: Decimal | None = None
                    for ch in children:
                        cq = _money_decimal(ch.quantity)
                        if cq <= 0:
                            continue
                        part = _money_decimal(getattr(ch, quantity_attr))
                        val = part * rq / cq
                        m = val if m is None else min(m, val)
                    if m is not None:
                        s += m
        return s

    @staticmethod
    def _flow_delivered_effective_sum(header: SalesOrderHeader) -> Decimal:
        return SalesOrderService._flow_package_equivalent_sum(header, quantity_attr="delivered_quantity")

    @staticmethod
    def _flow_invoiced_effective_sum(header: SalesOrderHeader) -> Decimal:
        return SalesOrderService._flow_package_equivalent_sum(header, quantity_attr="invoiced_quantity")

    @staticmethod
    def _decimal_ratio(numerator: Decimal, denominator: Decimal) -> float:
        if denominator <= 0:
            return 0.0
        try:
            q = numerator / denominator
            f = float(q)
        except (ArithmeticError, ValueError, OverflowError):
            return 0.0
        if not math.isfinite(f):
            return 0.0
        if f < 0:
            return 0.0
        if f > 1:
            return 1.0
        return f

    @staticmethod
    def _invoice_delivery_document_nos(
        inv: SalesInvoiceHeader,
        order_deliveries: list[SalesDeliveryHeader],
    ) -> list[str]:
        """Faturaya bağlı irsaliye belge no'ları (çoklu link sırası; legacy tek teslimat sipariş teslimatlarından)."""
        try:
            delivery_by_id = {d.id: d for d in order_deliveries}
            ordered: list[str] = []
            seen: set[str] = set()
            links = sorted(inv.invoice_delivery_links or [], key=lambda x: x.created_at)
            linked_ids: set[uuid.UUID] = set()
            for ln in links:
                linked_ids.add(ln.sales_delivery_id)
                d = ln.delivery
                if d is None:
                    continue
                raw = (d.document_no or "").strip()
                if raw and raw not in seen:
                    seen.add(raw)
                    ordered.append(raw)
            if inv.sales_delivery_id is not None and inv.sales_delivery_id not in linked_ids:
                d = delivery_by_id.get(inv.sales_delivery_id)
                if d is not None:
                    raw = (d.document_no or "").strip()
                    if raw and raw not in seen:
                        seen.add(raw)
                        ordered.append(raw)
            return ordered
        except MissingGreenlet:
            return []

    def _order_to_flow_summary(
        self,
        header: SalesOrderHeader,
        *,
        posted_credit_notes: list[FlowPostedDocumentRef] | None = None,
        linked_return_orders: list[FlowReturnOrderRef] | None = None,
        production_stats: tuple[int, int, int] | None = None,
        source_invoice_document_no: str | None = None,
    ) -> SalesOrderFlowSummaryItem:
        lines = self._flow_quantity_lines(header)
        total_qty = sum((ln.quantity for ln in lines), start=Decimal("0"))
        delivered_sum = self._flow_delivered_effective_sum(header)
        invoiced_sum = self._flow_invoiced_effective_sum(header)

        delivery_ratio = self._decimal_ratio(delivered_sum, total_qty)
        invoice_ratio = self._decimal_ratio(invoiced_sum, total_qty)

        posted_deliveries = [d for d in header.deliveries if (d.status or "").strip().upper() == "POSTED"]
        posted_invoices = [
            inv
            for inv in (header.invoices or [])
            if (inv.status or "").strip().upper() == "POSTED"
            and (inv.invoice_kind or "STANDARD").strip().upper() == "STANDARD"
        ]
        posted_credit_notes_on_order = [
            inv
            for inv in (header.invoices or [])
            if (inv.status or "").strip().upper() == "POSTED"
            and (inv.invoice_kind or "").strip().upper() == "CREDIT_NOTE"
        ]

        teklif_step = "linked" if (header.quote_reference or "").strip() else "none"

        pol_raw = (header.delivery_note_policy or "REQUIRED").strip().upper()
        delivery_note_policy = pol_raw if pol_raw in ("REQUIRED", "NOT_USED") else "REQUIRED"
        order_kind_up = (header.order_kind or "NORMAL").strip().upper() or "NORMAL"

        if header.status == "CANCELLED":
            siparis_step = "cancelled"
        elif header.status == "DRAFT":
            siparis_step = "draft"
        else:
            siparis_step = "active"

        teslimat_step: str
        fatura_step: str
        if header.status == "CANCELLED":
            teslimat_step = "not_applicable"
            fatura_step = "not_applicable"
        elif delivery_note_policy == "NOT_USED" and order_kind_up != "RETURN":
            teslimat_step = "not_applicable"
            if total_qty <= 0:
                fatura_step = "pending" if siparis_step == "active" else "not_applicable"
            elif invoiced_sum >= total_qty:
                fatura_step = "done"
            elif invoiced_sum > 0 or len(posted_invoices) > 0:
                fatura_step = "partial"
            else:
                fatura_step = "pending"
        elif total_qty <= 0:
            teslimat_step = "pending" if siparis_step == "active" else "not_applicable"
            fatura_step = "pending" if siparis_step == "active" else "not_applicable"
        else:
            if delivered_sum >= total_qty:
                teslimat_step = "done"
            elif delivered_sum > 0 or len(posted_deliveries) > 0:
                teslimat_step = "partial"
            else:
                teslimat_step = "pending"

            if invoiced_sum >= total_qty:
                fatura_step = "done"
            elif invoiced_sum > 0 or len(posted_invoices) > 0:
                fatura_step = "partial"
            else:
                fatura_step = "pending"

        efatura_step: str = "not_applicable"
        e_invoice_status: str | None = None
        e_invoice_sent_at = None
        e_invoice_uuid: str | None = None
        latest_posted_invoice_id: uuid.UUID | None = None
        latest_posted_invoice_document_no: str | None = None
        latest_posted_invoice_delivery_document_nos: list[str] = []

        if header.status != "CANCELLED" and posted_invoices:
            latest = max(posted_invoices, key=lambda inv: (inv.invoice_date, inv.updated_at))
            latest_posted_invoice_id = latest.id
            latest_posted_invoice_document_no = (latest.document_no or "").strip() or None
            latest_posted_invoice_delivery_document_nos = self._invoice_delivery_document_nos(
                latest,
                header.deliveries or [],
            )
            raw_st = (latest.e_invoice_status or "").strip()
            e_invoice_status = raw_st or None
            e_invoice_sent_at = latest.e_invoice_sent_at
            e_invoice_uuid = latest.e_invoice_uuid
            st_up = raw_st.upper()
            if latest.e_invoice_sent_at is not None or st_up in (
                "ACCEPTED",
                "APPROVED",
                "SUCCESS",
                "DELIVERED",
                "COMPLETED",
            ):
                efatura_step = "done"
            elif st_up:
                efatura_step = "partial"
            else:
                efatura_step = "pending"
        elif header.status != "CANCELLED" and posted_credit_notes_on_order:
            latest_cn = max(posted_credit_notes_on_order, key=lambda inv: (inv.invoice_date, inv.updated_at))
            latest_posted_invoice_id = latest_cn.id
            latest_posted_invoice_document_no = (latest_cn.document_no or "").strip() or None
            latest_posted_invoice_delivery_document_nos = []
            raw_st = (latest_cn.e_invoice_status or "").strip()
            e_invoice_status = raw_st or None
            e_invoice_sent_at = latest_cn.e_invoice_sent_at
            e_invoice_uuid = latest_cn.e_invoice_uuid
            st_up = raw_st.upper()
            if latest_cn.e_invoice_sent_at is not None or st_up in (
                "ACCEPTED",
                "APPROVED",
                "SUCCESS",
                "DELIVERED",
                "COMPLETED",
            ):
                efatura_step = "done"
            elif st_up:
                efatura_step = "partial"
            else:
                efatura_step = "pending"
        elif header.status == "CANCELLED":
            efatura_step = "not_applicable"

        posted_deliveries_sorted = sorted(
            posted_deliveries,
            key=lambda d: (d.delivery_date, d.created_at),
            reverse=True,
        )
        posted_delivery_refs = [
            FlowPostedDocumentRef(
                id=d.id,
                document_no=(d.document_no or "").strip() or None,
                document_date=d.delivery_date,
                reference_no=(d.reference_no or "").strip() or None,
                transport_method=(d.transport_method or "").strip() or None,
            )
            for d in posted_deliveries_sorted
        ]
        posted_invoices_sorted = sorted(
            posted_invoices,
            key=lambda inv: (inv.invoice_date, inv.updated_at),
            reverse=True,
        )
        posted_invoice_refs = [
            FlowPostedDocumentRef(
                id=inv.id,
                document_no=(inv.document_no or "").strip() or None,
                document_date=inv.invoice_date,
                e_invoice_status=(inv.e_invoice_status or "").strip() or None,
                e_invoice_uuid=(inv.e_invoice_uuid or "").strip() or None,
                e_invoice_sent_at=inv.e_invoice_sent_at,
                invoice_kind=(inv.invoice_kind or "STANDARD").strip().upper() or None,
                linked_delivery_document_nos=self._invoice_delivery_document_nos(inv, header.deliveries or []),
            )
            for inv in posted_invoices_sorted
        ]

        merged_credit_note_refs: list[FlowPostedDocumentRef] = []
        seen_cn_ids: set[uuid.UUID] = set()
        for ref in posted_credit_notes or []:
            if ref.id in seen_cn_ids:
                continue
            seen_cn_ids.add(ref.id)
            merged_credit_note_refs.append(ref)
        cn_on_order_sorted = sorted(
            posted_credit_notes_on_order,
            key=lambda inv: (inv.invoice_date, inv.updated_at),
            reverse=True,
        )
        for inv in cn_on_order_sorted:
            if inv.id in seen_cn_ids:
                continue
            seen_cn_ids.add(inv.id)
            merged_credit_note_refs.append(
                FlowPostedDocumentRef(
                    id=inv.id,
                    document_no=(inv.document_no or "").strip() or None,
                    document_date=inv.invoice_date,
                    e_invoice_status=(inv.e_invoice_status or "").strip() or None,
                    e_invoice_uuid=(inv.e_invoice_uuid or "").strip() or None,
                    e_invoice_sent_at=inv.e_invoice_sent_at,
                    invoice_kind="CREDIT_NOTE",
                    linked_delivery_document_nos=[],
                ),
            )
        merged_credit_note_refs.sort(key=lambda r: (r.document_date or date.min, r.id), reverse=True)

        total_po, _open_po, _completed_po = production_stats if production_stats else (0, 0, 0)
        if header.status in ("DRAFT", "CANCELLED") or order_kind_up == "RETURN":
            production_step = "not_applicable"
        elif total_po <= 0:
            production_step = "not_applicable"
        elif _open_po > 0:
            production_step = "pending"
        else:
            production_step = "done"

        return SalesOrderFlowSummaryItem(
            id=header.id,
            partner_id=header.partner_id,
            order_date=header.order_date,
            due_date=header.due_date,
            document_no=header.document_no,
            reference_no=header.reference_no,
            notes=header.notes,
            status=header.status,
            currency_code=header.currency_code,
            grand_total_inc_vat=header_grand_total_inc_vat(header),
            quote_reference=header.quote_reference,
            quote_date=header.quote_date,
            created_at=header.created_at,
            updated_at=header.updated_at,
            delivery_note_policy=delivery_note_policy,
            delivery_ratio=delivery_ratio,
            invoice_ratio=invoice_ratio,
            posted_delivery_count=len(posted_deliveries),
            posted_invoice_count=len(posted_invoices),
            teklif_step=teklif_step,
            siparis_step=siparis_step,
            teslimat_step=teslimat_step,
            fatura_step=fatura_step,
            efatura_step=efatura_step,
            e_invoice_status=e_invoice_status,
            e_invoice_sent_at=e_invoice_sent_at,
            e_invoice_uuid=e_invoice_uuid,
            latest_posted_invoice_id=latest_posted_invoice_id,
            latest_posted_invoice_document_no=latest_posted_invoice_document_no,
            latest_posted_invoice_delivery_document_nos=latest_posted_invoice_delivery_document_nos,
            posted_deliveries=posted_delivery_refs,
            posted_invoices=posted_invoice_refs,
            posted_credit_notes=merged_credit_note_refs,
            linked_return_orders=list(linked_return_orders or []),
            order_kind=order_kind_up,
            source_invoice_id=getattr(header, "source_invoice_id", None),
            source_invoice_document_no=source_invoice_document_no,
            order_line_count=len(lines),
            order_total_qty=total_qty,
            delivered_total_qty=delivered_sum,
            invoiced_total_qty=invoiced_sum,
            open_total_qty=max(total_qty - invoiced_sum, Decimal("0")),
            production_step=production_step,
            production_order_total=total_po,
            production_open_count=_open_po,
        )

    def _collect_flow_credit_note_refs(
        self,
        standard_posted_ids: list[uuid.UUID],
        cn_by_source: dict[uuid.UUID, list[SalesInvoiceHeader]],
    ) -> list[FlowPostedDocumentRef]:
        """Kaynak POSTED standart fatura id'lerine bağlı iade faturaları (aynı satırda tekilleştirilmiş)."""
        seen: set[uuid.UUID] = set()
        acc: list[FlowPostedDocumentRef] = []
        for sid in standard_posted_ids:
            for cn in cn_by_source.get(sid, []):
                if cn.id in seen:
                    continue
                seen.add(cn.id)
                acc.append(
                    FlowPostedDocumentRef(
                        id=cn.id,
                        document_no=(cn.document_no or "").strip() or None,
                        document_date=cn.invoice_date,
                        e_invoice_status=(cn.e_invoice_status or "").strip() or None,
                        e_invoice_uuid=(cn.e_invoice_uuid or "").strip() or None,
                        e_invoice_sent_at=cn.e_invoice_sent_at,
                        invoice_kind="CREDIT_NOTE",
                        linked_delivery_document_nos=[],
                    ),
                )
        acc.sort(key=lambda r: (r.document_date or date.min, r.id), reverse=True)
        return acc

    def _collect_flow_return_order_refs(
        self,
        standard_posted_ids: list[uuid.UUID],
        ro_by_source: dict[uuid.UUID, list[SalesOrderHeader]],
    ) -> list[FlowReturnOrderRef]:
        """Kaynak POSTED standart fatura id'lerine bağlı RETURN siparişleri (tekil)."""
        seen: set[uuid.UUID] = set()
        acc: list[FlowReturnOrderRef] = []
        for sid in standard_posted_ids:
            for ro in ro_by_source.get(sid, []):
                if ro.id in seen:
                    continue
                seen.add(ro.id)
                acc.append(
                    FlowReturnOrderRef(
                        id=ro.id,
                        document_no=(ro.document_no or "").strip() or None,
                        order_date=ro.order_date,
                        status=(ro.status or "").strip().upper() or "DRAFT",
                    ),
                )
        acc.sort(key=lambda r: (r.order_date, r.id), reverse=True)
        return acc

    async def _return_orders_by_source_invoice_ids(
        self,
        source_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, list[SalesOrderHeader]]:
        if not source_ids:
            return {}
        stmt = select(SalesOrderHeader).where(
            SalesOrderHeader.source_invoice_id.in_(source_ids),
            SalesOrderHeader.order_kind == "RETURN",
        )
        r = await self._session.execute(stmt)
        rows = list(r.scalars().all())
        out: dict[uuid.UUID, list[SalesOrderHeader]] = {}
        for ro in rows:
            sid = ro.source_invoice_id
            if sid is None:
                continue
            out.setdefault(sid, []).append(ro)
        return out

    async def _credit_notes_by_source_invoice_ids(
        self,
        source_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, list[SalesInvoiceHeader]]:
        if not source_ids:
            return {}
        stmt = select(SalesInvoiceHeader).where(
            SalesInvoiceHeader.source_invoice_id.in_(source_ids),
            SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
            SalesInvoiceHeader.status == "POSTED",
        )
        r = await self._session.execute(stmt)
        rows = list(r.scalars().all())
        out: dict[uuid.UUID, list[SalesInvoiceHeader]] = {}
        for cn in rows:
            sid = cn.source_invoice_id
            if sid is None:
                continue
            out.setdefault(sid, []).append(cn)
        return out

    async def list_orders_flow_summary(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        statuses: list[str] | None = None,
        partner_id: uuid.UUID | None = None,
        order_date_from: date | None = None,
        order_date_to: date | None = None,
        document_no: str | None = None,
        currency_code: str | None = None,
        delivery_note_policy: str | None = None,
        quote_reference: str | None = None,
        order_kind: str | None = None,
    ) -> list[SalesOrderFlowSummaryItem]:
        fetch_limit = min(max(limit * 2, limit), 500)
        kind_up = (order_kind or "").strip().upper()
        include_normal = kind_up in ("", "NORMAL")
        include_return = kind_up in ("", "RETURN")

        rows: list[SalesOrderHeader] = []
        return_rows: list[SalesOrderHeader] = []
        if include_normal:
            rows = await self._order_repo.list_orders_with_flow_relations(
                skip=0,
                limit=fetch_limit,
                statuses=statuses,
                partner_id=partner_id,
                order_date_from=order_date_from,
                order_date_to=order_date_to,
                document_no=document_no,
                currency_code=currency_code,
                delivery_note_policy=delivery_note_policy,
                quote_reference=quote_reference,
            )
        if include_return:
            return_rows = await self._order_repo.list_return_orders_with_flow_relations(
                skip=0,
                limit=fetch_limit,
                statuses=statuses,
                partner_id=partner_id,
                order_date_from=order_date_from,
                order_date_to=order_date_to,
                document_no=document_no,
                currency_code=currency_code,
                delivery_note_policy=delivery_note_policy,
                quote_reference=quote_reference,
            )
        all_std_ids: list[uuid.UUID] = []
        for h in rows:
            for inv in h.invoices or []:
                if (inv.status or "").strip().upper() != "POSTED":
                    continue
                if (inv.invoice_kind or "STANDARD").strip().upper() != "STANDARD":
                    continue
                all_std_ids.append(inv.id)
        for h in return_rows:
            for inv in h.invoices or []:
                if (inv.status or "").strip().upper() != "POSTED":
                    continue
                if (inv.invoice_kind or "STANDARD").strip().upper() != "STANDARD":
                    continue
                all_std_ids.append(inv.id)
        cn_by_source = await self._credit_notes_by_source_invoice_ids(list({*all_std_ids}))
        ro_by_source = await self._return_orders_by_source_invoice_ids(list({*all_std_ids}))

        po_repo = ProductionOrderRepository(self._session)
        combined_headers = rows + return_rows
        stats_map = await po_repo.list_production_status_for_sales_orders([h.id for h in combined_headers])

        return_source_ids = [
            h.source_invoice_id for h in return_rows if getattr(h, "source_invoice_id", None) is not None
        ]
        source_inv_docs: dict[uuid.UUID, str | None] = {}
        if return_source_ids:
            stmt_src = select(SalesInvoiceHeader.id, SalesInvoiceHeader.document_no).where(
                SalesInvoiceHeader.id.in_(list({*return_source_ids})),
            )
            for sid, sdoc in (await self._session.execute(stmt_src)).all():
                source_inv_docs[sid] = sdoc

        summaries: list[SalesOrderFlowSummaryItem] = []
        for h in rows:
            std_ids = [
                inv.id
                for inv in (h.invoices or [])
                if (inv.status or "").strip().upper() == "POSTED"
                and (inv.invoice_kind or "STANDARD").strip().upper() == "STANDARD"
            ]
            cn_refs = self._collect_flow_credit_note_refs(std_ids, cn_by_source)
            ro_refs = self._collect_flow_return_order_refs(std_ids, ro_by_source)
            summaries.append(
                self._order_to_flow_summary(
                    h,
                    posted_credit_notes=cn_refs,
                    linked_return_orders=ro_refs,
                    production_stats=stats_map.get(h.id, (0, 0, 0)),
                ),
            )
        for h in return_rows:
            std_ids = [
                inv.id
                for inv in (h.invoices or [])
                if (inv.status or "").strip().upper() == "POSTED"
                and (inv.invoice_kind or "STANDARD").strip().upper() == "STANDARD"
            ]
            cn_refs = self._collect_flow_credit_note_refs(std_ids, cn_by_source)
            src_doc = None
            if h.source_invoice_id is not None:
                src_doc = (source_inv_docs.get(h.source_invoice_id) or "").strip() or None
            summaries.append(
                self._order_to_flow_summary(
                    h,
                    posted_credit_notes=cn_refs,
                    linked_return_orders=[],
                    production_stats=stats_map.get(h.id, (0, 0, 0)),
                    source_invoice_document_no=src_doc,
                ),
            )
        summaries.sort(key=lambda s: (s.order_date, s.created_at), reverse=True)
        return summaries[skip : skip + limit]
