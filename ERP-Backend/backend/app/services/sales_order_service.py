"""Satış siparişi — paket snapshot, onayda rezervasyon."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.repositories.material_repository import MaterialRepository
from app.repositories.sales_order_repository import SalesOrderRepository
from app.repositories.sales_stock_reservation_repository import SalesStockReservationRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.sales import SalesOrderCreate
from app.services.bom_service import BomService
from app.services.sales_settings_service import SalesSettingsService
from app.services.stock_service import StockService


class SalesOrderService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._order_repo = SalesOrderRepository(session)
        self._res_repo = SalesStockReservationRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._stock = StockService(session, tenant_id=tenant_id)
        self._bom = BomService(session, tenant_id=tenant_id)
        self._settings = SalesSettingsService(session)

    def _vat_for_line(self, mat, override: Decimal | None) -> Decimal:
        if override is not None:
            return Decimal(str(override))
        if mat.sales_vat_rate is not None:
            return Decimal(str(mat.sales_vat_rate))
        return Decimal(str(mat.vat_rate))

    async def create(self, data: SalesOrderCreate, *, user_id: uuid.UUID | None = None) -> SalesOrderHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir satır girilmelidir.")

        settings = await self._settings.get_or_create_defaults()

        header = SalesOrderHeader(
            partner_id=data.partner_id,
            order_date=data.order_date,
            due_date=data.due_date,
            document_no=data.document_no.strip() if data.document_no else None,
            reference_no=data.reference_no.strip() if data.reference_no else None,
            status="DRAFT",
            currency_code=data.currency_code.strip().upper()[:3],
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
                    cup = Decimal(str(leaf_mat.sales_price))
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
                up = Decimal(str(line_in.unit_price)) if line_in.unit_price is not None else Decimal(str(mat.sales_price))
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
                    bom_header_id_snapshot=None,
                    description_snapshot=None,
                )
                self._session.add(ln)
                line_no += 1

        await self._session.flush()
        out = await self._order_repo.get_with_lines(header.id)
        return out or header

    async def _resolve_warehouse_id(self, header: SalesOrderHeader) -> uuid.UUID:
        if header.warehouse_id is not None:
            return header.warehouse_id
        return await self._stock.get_default_warehouse_id()

    def _line_needs_reservation(self, line: SalesOrderLine) -> bool:
        if line.line_kind == "PACKAGE_ROOT":
            return False
        return line.line_kind in ("NORMAL", "PACKAGE_COMPONENT")

    async def confirm(self, order_id: uuid.UUID, *, user_id: uuid.UUID | None = None) -> SalesOrderHeader:
        header = await self._order_repo.get_with_lines(order_id)
        if not header:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if header.status != "DRAFT":
            raise ERPException(status_code=400, detail="Yalnızca taslak sipariş onaylanabilir.")

        wh_id = await self._resolve_warehouse_id(header)

        for line in sorted(header.lines, key=lambda x: x.line_no):
            if not self._line_needs_reservation(line):
                continue
            mat = await self._mat_repo.get_by_id(line.material_id)
            if not mat or not mat.stock_management_enabled:
                continue

            res = SalesStockReservation(
                sales_order_id=header.id,
                sales_order_line_id=line.id,
                material_id=line.material_id,
                warehouse_id=wh_id,
                unit_of_measure_id=line.unit_of_measure_id,
                quantity_open=line.quantity,
                status="open",
            )
            self._session.add(res)
            await self._stock.apply_reservation_delta(
                material_id=line.material_id,
                warehouse_id=wh_id,
                delta=line.quantity,
            )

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

    async def get(self, order_id: uuid.UUID) -> SalesOrderHeader | None:
        return await self._order_repo.get_with_lines(order_id)

    async def list_recent(self, *, skip: int = 0, limit: int = 100) -> list[SalesOrderHeader]:
        return await self._order_repo.list_recent(skip=skip, limit=limit)
