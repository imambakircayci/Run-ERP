"""Satış siparişi — paket snapshot, onayda rezervasyon."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.inventory.warehouse import Warehouse
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.repositories.sales_order_repository import SalesOrderRepository
from app.repositories.sales_stock_reservation_repository import SalesStockReservationRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.sales import (
    FlowPostedDocumentRef,
    SalesOrderCreate,
    SalesOrderCreateFromQuote,
    SalesOrderFlowSummaryItem,
    SalesOrderUpdate,
)
from app.services.bom_service import BomService
from app.services.sales_order_money import header_grand_total_inc_vat
from app.services.sales_settings_service import SalesSettingsService
from app.services.stock_service import StockService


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
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()

        line_no = 1
        for line_in in data.lines:
            mat = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat:
                raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")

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
        if user_id is not None:
            header.created_by = user_id

        line_no = 1
        for line_in in data.lines:
            mat = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat:
                raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")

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

        await self._check_credit_limit(header)

        # Yeni siparişlerde rezerv giriş anında yapılır; eski siparişlerde eksik rezerv varsa tamamla.
        await self._ensure_order_reservations(header, enforce_available=False)

        header.status = "CONFIRMED"
        await self._session.flush()
        out = await self._order_repo.get_with_lines(header.id)
        return out or header

    async def cancel_confirmed(self, order_id: uuid.UUID) -> SalesOrderHeader:
        header = await self._order_repo.get_with_lines(order_id)
        if not header:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if header.status != "CONFIRMED":
            raise ERPException(status_code=400, detail="Yalnızca onaylı ve henüz sevk edilmemiş sipariş iptal için uygundur.")

        for line in header.lines:
            if line.delivered_quantity > 0 or line.invoiced_quantity > 0:
                raise ERPException(status_code=400, detail="Teslimat veya fatura oluşmuş sipariş iptal edilemez.")

        wh_id = await self._resolve_warehouse_id(header)
        reservations = await self._res_repo.list_by_order(header.id)
        for res in reservations:
            open_q = res.quantity_open
            if open_q > 0:
                await self._stock.apply_reservation_delta(
                    material_id=res.material_id,
                    warehouse_id=wh_id,
                    delta=-open_q,
                )
            res.quantity_open = Decimal("0")
            res.status = "closed"

        header.status = "CANCELLED"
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

    async def list_orders(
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
    ) -> list[SalesOrderHeader]:
        return await self._order_repo.list_orders(
            skip=skip,
            limit=limit,
            statuses=statuses,
            partner_id=partner_id,
            order_date_from=order_date_from,
            order_date_to=order_date_to,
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
        q = numerator / denominator
        if q < 0:
            return 0.0
        if q > 1:
            return 1.0
        return float(q)

    @staticmethod
    def _invoice_delivery_document_nos(
        inv: SalesInvoiceHeader,
        order_deliveries: list[SalesDeliveryHeader],
    ) -> list[str]:
        """Faturaya bağlı irsaliye belge no'ları (çoklu link sırası; legacy tek teslimat sipariş teslimatlarından)."""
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

    def _order_to_flow_summary(self, header: SalesOrderHeader) -> SalesOrderFlowSummaryItem:
        lines = self._flow_quantity_lines(header)
        total_qty = sum((ln.quantity for ln in lines), start=Decimal("0"))
        delivered_sum = self._flow_delivered_effective_sum(header)
        invoiced_sum = self._flow_invoiced_effective_sum(header)

        delivery_ratio = self._decimal_ratio(delivered_sum, total_qty)
        invoice_ratio = self._decimal_ratio(invoiced_sum, total_qty)

        posted_deliveries = [d for d in header.deliveries if (d.status or "").strip().upper() == "POSTED"]
        posted_invoices = [inv for inv in header.invoices if (inv.status or "").strip().upper() == "POSTED"]

        teklif_step = "linked" if (header.quote_reference or "").strip() else "none"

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
        elif header.status == "CANCELLED":
            efatura_step = "not_applicable"

        pol_raw = (header.delivery_note_policy or "REQUIRED").strip().upper()
        delivery_note_policy = pol_raw if pol_raw in ("REQUIRED", "NOT_USED") else "REQUIRED"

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
                linked_delivery_document_nos=self._invoice_delivery_document_nos(inv, header.deliveries or []),
            )
            for inv in posted_invoices_sorted
        ]

        return SalesOrderFlowSummaryItem(
            id=header.id,
            partner_id=header.partner_id,
            order_date=header.order_date,
            due_date=header.due_date,
            document_no=header.document_no,
            reference_no=header.reference_no,
            status=header.status,
            currency_code=header.currency_code,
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
        )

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
    ) -> list[SalesOrderFlowSummaryItem]:
        rows = await self._order_repo.list_orders_with_flow_relations(
            skip=skip,
            limit=limit,
            statuses=statuses,
            partner_id=partner_id,
            order_date_from=order_date_from,
            order_date_to=order_date_to,
            document_no=document_no,
            currency_code=currency_code,
        )
        return [self._order_to_flow_summary(h) for h in rows]
