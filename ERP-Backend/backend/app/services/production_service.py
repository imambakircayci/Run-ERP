"""Üretim emri iş mantığı — BOM snapshot, stok 261/131 teyidi."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.core.inventory_constants import ProcurementType
from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.models.inventory.material_master import MaterialMaster
from app.models.production import ProductionConfirmation, ProductionOrder, ProductionOrderComponent
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.repositories.bom_header_repository import BomHeaderRepository
from app.repositories.bom_line_repository import BomLineRepository
from app.repositories.material_repository import MaterialRepository
from app.repositories.production_order_repository import ProductionOrderRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.production import (
    PlanFromSalesOrderResponse,
    ProductionBulkConfirm,
    ProductionConfirmationResponse,
    ProductionOrderComponentResponse,
    ProductionOrderConfirm,
    ProductionOrderCreateManual,
    ProductionOrderResponse,
)
from app.services.bom_service import BomService
from app.services.stock_service import StockService

_REF_PRODUCTION = "PRODUCTION_ORDER"
_Q4 = Decimal("0.0001")


class ProductionService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._repo = ProductionOrderRepository(session)
        self._bom_repo = BomHeaderRepository(session)
        self._bom_line_repo = BomLineRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._wh_repo = WarehouseRepository(session)
        self._bom = BomService(session, tenant_id=tenant_id)
        self._stock = StockService(session, tenant_id=tenant_id)

    async def _next_order_no(self) -> str:
        y = datetime.now(timezone.utc).year
        prefix = f"URE-{y}-"
        docs = await self._repo.list_order_nos_with_prefix(prefix)
        seq = max_numeric_suffix(docs, prefix) + 1
        return procurement_doc_number("URE", y, seq)

    async def _new_barcode_token(self) -> str:
        for _ in range(12):
            tok = secrets.token_hex(8)
            if not await self._repo.barcode_token_exists(tok):
                return tok
        raise ERPException(status_code=500, detail="Benzersiz barkod üretilemedi; tekrar deneyin.")

    def _quantize_qty(self, q: Decimal) -> Decimal:
        return q.quantize(_Q4)

    async def _material_label(self, mid: uuid.UUID) -> tuple[str | None, str | None]:
        m = await self._mat_repo.get_by_id(mid)
        if not m:
            return None, None
        return m.material_number, m.name

    async def _order_to_response(self, order: ProductionOrder) -> ProductionOrderResponse:
        mat_no, mat_name = await self._material_label(order.material_id)
        wh = await self._wh_repo.get_by_id(order.warehouse_id)
        comp_lines: list[ProductionOrderComponentResponse] = []
        for c in sorted(order.components, key=lambda x: x.line_number):
            cno, cname = await self._material_label(c.component_material_id)
            comp_lines.append(
                ProductionOrderComponentResponse(
                    id=c.id,
                    line_number=c.line_number,
                    component_material_id=c.component_material_id,
                    component_material_number=cno,
                    component_material_name=cname,
                    required_quantity=c.required_quantity,
                    issued_quantity=c.issued_quantity,
                    unit_of_measure_id=c.unit_of_measure_id,
                    scrap_rate=c.scrap_rate,
                    is_critical=c.is_critical,
                    note=c.note,
                ),
            )
        conf_models = [ProductionConfirmationResponse.model_validate(x) for x in sorted(order.confirmations, key=lambda z: z.created_at)]
        return ProductionOrderResponse(
            id=order.id,
            order_no=order.order_no,
            barcode_token=order.barcode_token,
            source_type=order.source_type,
            source_sales_order_id=order.source_sales_order_id,
            source_sales_order_line_id=order.source_sales_order_line_id,
            material_id=order.material_id,
            material_number=mat_no,
            material_name=mat_name,
            bom_header_id_snapshot=order.bom_header_id_snapshot,
            planned_quantity=order.planned_quantity,
            confirmed_quantity=order.confirmed_quantity,
            scrap_quantity=order.scrap_quantity,
            status=order.status,
            priority=order.priority,
            target_date=order.target_date,
            warehouse_id=order.warehouse_id,
            warehouse_name=wh.name if wh else None,
            notes=order.notes,
            created_by=order.created_by,
            released_at=order.released_at,
            completed_at=order.completed_at,
            created_at=order.created_at,
            updated_at=order.updated_at,
            components=comp_lines,
            confirmations=conf_models,
        )

    async def _build_components_for_bom(
        self,
        *,
        bom_id: uuid.UUID,
        planned_quantity: Decimal,
    ) -> list[ProductionOrderComponent]:
        header = await self._bom_repo.get_by_id(bom_id)
        if not header:
            raise ERPException(status_code=404, detail="BOM bulunamadı.")
        lines = await self._bom_line_repo.list_by_bom(bom_id)
        acc = await self._bom.leaf_requirements_for_output(header, lines, planned_quantity)
        out: list[ProductionOrderComponent] = []
        ln = 1
        for leaf_id in sorted(acc.keys(), key=lambda x: str(x)):
            need = self._quantize_qty(acc[leaf_id])
            if need <= 0:
                continue
            leaf_mat = await self._mat_repo.get_by_id(leaf_id)
            if not leaf_mat:
                continue
            uom = leaf_mat.stock_unit_of_measure_id or leaf_mat.base_unit_of_measure_id
            if uom is None:
                raise ERPException(
                    status_code=400,
                    detail=f"Bileşen için stok birimi yok: {leaf_mat.material_number or leaf_id}",
                )
            out.append(
                ProductionOrderComponent(
                    line_number=ln,
                    component_material_id=leaf_id,
                    required_quantity=need,
                    issued_quantity=Decimal("0"),
                    unit_of_measure_id=uom,
                    scrap_rate=Decimal("0"),
                    is_critical=False,
                    note=None,
                ),
            )
            ln += 1
        return out

    async def _validate_finished_for_production(self, mat: MaterialMaster) -> None:
        if getattr(mat, "bundle_type", None) == "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Dinamik paket mamuller için bu üretim emri akışı kullanılamaz.",
            )

    async def create_manual(
        self,
        data: ProductionOrderCreateManual,
        *,
        user_id: uuid.UUID | None,
    ) -> ProductionOrderResponse:
        mat = await self._mat_repo.get_by_id(data.material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
        await self._validate_finished_for_production(mat)

        bom = await self._bom_repo.get_active_for_material(data.material_id)
        if not bom or bom.status != "ACTIVE" or not bom.is_active:
            raise ERPException(status_code=400, detail="Bu malzeme için etkin (ACTIVE) BOM yok.")

        wh_id = data.warehouse_id or await self._stock.get_default_warehouse_id()

        order = ProductionOrder(
            id=uuid.uuid4(),
            order_no=await self._next_order_no(),
            barcode_token=await self._new_barcode_token(),
            source_type="MANUAL",
            source_sales_order_id=None,
            source_sales_order_line_id=None,
            material_id=data.material_id,
            bom_header_id_snapshot=bom.id,
            planned_quantity=self._quantize_qty(data.planned_quantity),
            confirmed_quantity=Decimal("0"),
            scrap_quantity=Decimal("0"),
            status="PLANNED",
            priority=int(data.priority),
            target_date=data.target_date,
            warehouse_id=wh_id,
            notes=(data.notes.strip() if data.notes else None),
            created_by=user_id,
            released_at=None,
            completed_at=None,
        )
        order.components = await self._build_components_for_bom(
            bom_id=bom.id,
            planned_quantity=order.planned_quantity,
        )
        if not order.components:
            raise ERPException(status_code=400, detail="BOM yaprak ihtiyacı hesaplanamadı (boş reçete?).")

        await self._repo.create(order)
        loaded = await self._repo.get_by_id_with_children(order.id)
        if not loaded:
            raise ERPException(status_code=500, detail="Üretim emri oluşturulamadı.")
        return await self._order_to_response(loaded)

    async def plan_from_sales_order(
        self,
        sales_order_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None,
    ) -> PlanFromSalesOrderResponse:
        hdr = await self._session.get(SalesOrderHeader, sales_order_id)
        if not hdr:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")

        stmt = (
            select(SalesOrderLine)
            .where(
                SalesOrderLine.header_id == sales_order_id,
                SalesOrderLine.line_kind == "NORMAL",
            )
            .order_by(SalesOrderLine.line_no)
        )
        result = await self._session.execute(stmt)
        lines = list(result.scalars().all())

        wh_id = hdr.warehouse_id or await self._stock.get_default_warehouse_id()
        created_ids: list[uuid.UUID] = []
        skipped: list[str] = []

        for line in lines:
            open_qty = self._quantize_qty(line.quantity - line.delivered_quantity)
            if open_qty <= 0:
                skipped.append(f"Satır {line.line_no}: kalan sipariş miktarı yok.")
                continue

            mat = await self._mat_repo.get_by_id(line.material_id)
            if not mat:
                skipped.append(f"Satır {line.line_no}: malzeme bulunamadı.")
                continue
            if mat.procurement_type not in (ProcurementType.PRODUCTION, ProcurementType.BOTH):
                skipped.append(f"Satır {line.line_no}: malzeme üretim tipinde değil.")
                continue
            try:
                await self._validate_finished_for_production(mat)
            except ERPException:
                skipped.append(f"Satır {line.line_no}: dinamik paket / üretime uygun değil.")
                continue

            bom = await self._bom_repo.get_active_for_material(line.material_id)
            if not bom or bom.status != "ACTIVE" or not bom.is_active:
                skipped.append(f"Satır {line.line_no}: etkin BOM yok.")
                continue

            existing = await self._repo.list_open_for_sales_line(line.id)
            if existing:
                skipped.append(f"Satır {line.line_no}: açık üretim emri zaten var.")
                continue

            bal = await self._stock.fetch_balance_entity(line.material_id, warehouse_id=wh_id)
            on_hand = bal.on_hand_quantity if bal else Decimal("0")
            reserved = bal.reserved_quantity if bal else Decimal("0")
            available = on_hand - reserved
            shortfall = self._quantize_qty(open_qty - available)
            if shortfall <= 0:
                skipped.append(f"Satır {line.line_no}: mamul stoku yeterli (plan gerekmiyor).")
                continue

            order = ProductionOrder(
                id=uuid.uuid4(),
                order_no=await self._next_order_no(),
                barcode_token=await self._new_barcode_token(),
                source_type="SALES_ORDER",
                source_sales_order_id=hdr.id,
                source_sales_order_line_id=line.id,
                material_id=line.material_id,
                bom_header_id_snapshot=bom.id,
                planned_quantity=shortfall,
                confirmed_quantity=Decimal("0"),
                scrap_quantity=Decimal("0"),
                status="PLANNED",
                priority=0,
                target_date=hdr.due_date,
                warehouse_id=wh_id,
                notes=None,
                created_by=user_id,
                released_at=None,
                completed_at=None,
            )
            order.components = await self._build_components_for_bom(bom_id=bom.id, planned_quantity=shortfall)
            if not order.components:
                skipped.append(f"Satır {line.line_no}: BOM bileşenleri boş.")
                continue
            await self._repo.create(order)
            created_ids.append(order.id)

        return PlanFromSalesOrderResponse(created_order_ids=created_ids, skipped_lines=skipped)

    async def list_orders(
        self,
        *,
        status: str | None = None,
        skip: int = 0,
        limit: int = 200,
    ) -> list[ProductionOrderResponse]:
        rows = await self._repo.list_orders(status=status, skip=skip, limit=limit)
        return [await self._order_to_response(r) for r in rows]

    async def get_order(self, order_id: uuid.UUID) -> ProductionOrderResponse | None:
        row = await self._repo.get_by_id_with_children(order_id)
        if not row:
            return None
        return await self._order_to_response(row)

    async def get_by_barcode(self, token: str) -> ProductionOrderResponse | None:
        row = await self._repo.get_by_barcode_token(token)
        if not row:
            return None
        return await self._order_to_response(row)

    async def release_order(self, order_id: uuid.UUID, *, user_id: uuid.UUID | None) -> ProductionOrderResponse:
        del user_id
        order = await self._repo.get_by_id_with_children(order_id)
        if not order:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        if order.status in ("COMPLETED", "CANCELLED"):
            raise ERPException(status_code=400, detail="Bu emir durumunda serbest bırakılamaz.")

        rem = self._quantize_qty(order.planned_quantity - order.confirmed_quantity)
        if rem <= 0:
            raise ERPException(status_code=400, detail="Kalan üretim miktarı yok.")

        if order.planned_quantity <= 0:
            raise ERPException(status_code=400, detail="Planlanan miktar geçersiz.")

        for c in order.components:
            if not c.is_critical:
                continue
            portion = self._quantize_qty((rem / order.planned_quantity) * c.required_quantity)
            if portion <= 0:
                continue
            leaf_mat = await self._mat_repo.get_by_id(c.component_material_id)
            if not leaf_mat or not leaf_mat.stock_management_enabled:
                continue
            bal = await self._stock.fetch_balance_entity(c.component_material_id, warehouse_id=order.warehouse_id)
            on_hand = bal.on_hand_quantity if bal else Decimal("0")
            reserved = bal.reserved_quantity if bal else Decimal("0")
            available = on_hand - reserved
            if available < portion and not leaf_mat.allow_negative_stock:
                raise ERPException(
                    status_code=409,
                    detail=f"Kritik malzeme yetersiz: {leaf_mat.material_number}",
                )

        order.status = "RELEASED"
        order.released_at = datetime.now(timezone.utc)
        await self._session.flush()
        await self._session.refresh(order)
        return await self._order_to_response(order)

    async def _post_confirm_movements(
        self,
        order: ProductionOrder,
        finished_qty: Decimal,
        *,
        user_id: uuid.UUID | None,
    ) -> None:
        if order.planned_quantity <= 0:
            raise ERPException(status_code=400, detail="Planlanan miktar geçersiz.")

        wh_id = order.warehouse_id
        fac = finished_qty / order.planned_quantity
        movements: list[
            tuple[str, uuid.UUID, Decimal, uuid.UUID, uuid.UUID | None, str | None, uuid.UUID | None],
        ] = []

        for c in order.components:
            need = self._quantize_qty(c.required_quantity * fac)
            if need <= 0:
                continue
            leaf_mat = await self._mat_repo.get_by_id(c.component_material_id)
            if not leaf_mat:
                continue
            if not leaf_mat.stock_management_enabled:
                continue
            bal = await self._stock.fetch_balance_entity(c.component_material_id, warehouse_id=wh_id)
            on_hand = bal.on_hand_quantity if bal else Decimal("0")
            reserved = bal.reserved_quantity if bal else Decimal("0")
            available = on_hand - reserved
            if available < need and not leaf_mat.allow_negative_stock:
                raise ERPException(
                    status_code=409,
                    detail=(
                        f"Yetersiz stok — bileşen {leaf_mat.material_number}: "
                        f"gerekli {need}, kullanılabilir {available}"
                    ),
                )

            movements.append(
                (
                    "261",
                    c.component_material_id,
                    need,
                    c.unit_of_measure_id,
                    order.bom_header_id_snapshot,
                    _REF_PRODUCTION,
                    wh_id,
                ),
            )
            c.issued_quantity = self._quantize_qty(c.issued_quantity + need)

        finished = await self._mat_repo.get_by_id(order.material_id)
        if not finished:
            raise ERPException(status_code=404, detail="Mamul bulunamadı.")
        if finished.stock_management_enabled:
            fu = finished.stock_unit_of_measure_id or finished.base_unit_of_measure_id
            if fu is None:
                raise ERPException(status_code=400, detail="Mamul için stok birimi tanımlı değil.")
            movements.append(
                ("131", order.material_id, finished_qty, fu, order.bom_header_id_snapshot, _REF_PRODUCTION, wh_id),
            )

        await self._stock.apply_internal_movements(
            movements,
            user_id=user_id,
            reference_id=order.id,
        )

    async def confirm_order(
        self,
        order_id: uuid.UUID,
        body: ProductionOrderConfirm,
        *,
        user_id: uuid.UUID | None,
    ) -> ProductionOrderResponse:
        order = await self._repo.get_by_id_with_children(order_id)
        if not order:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        if order.status == "CANCELLED":
            raise ERPException(status_code=400, detail="İptal edilmiş emir teyit edilemez.")
        if order.status == "COMPLETED":
            raise ERPException(status_code=400, detail="Emir zaten tamamlanmış.")

        qty = self._quantize_qty(body.quantity)
        if qty <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")

        rem = self._quantize_qty(order.planned_quantity - order.confirmed_quantity)
        if qty > rem:
            raise ERPException(
                status_code=400,
                detail=f"Teyit miktarı kalanı aşamaz. Kalan: {rem}",
            )

        await self._post_confirm_movements(order, qty, user_id=user_id)

        order.confirmed_quantity = self._quantize_qty(order.confirmed_quantity + qty)
        conf = ProductionConfirmation(
            id=uuid.uuid4(),
            production_order_id=order.id,
            quantity=qty,
            note=(body.note.strip() if body.note else None),
            created_by=user_id,
        )
        self._session.add(conf)

        if order.confirmed_quantity >= order.planned_quantity:
            order.status = "COMPLETED"
            order.completed_at = datetime.now(timezone.utc)
        else:
            order.status = "PARTIALLY_CONFIRMED"

        await self._session.flush()
        await self._session.refresh(order)
        reloaded = await self._repo.get_by_id_with_children(order.id)
        if not reloaded:
            raise ERPException(status_code=500, detail="Emir yeniden yüklenemedi.")
        return await self._order_to_response(reloaded)

    async def bulk_confirm_remaining(
        self,
        body: ProductionBulkConfirm,
        *,
        user_id: uuid.UUID | None,
    ) -> list[ProductionOrderResponse]:
        out: list[ProductionOrderResponse] = []
        for oid in body.order_ids:
            o = await self._repo.get_by_id_with_children(oid)
            if not o:
                continue
            rem = self._quantize_qty(o.planned_quantity - o.confirmed_quantity)
            if rem <= 0:
                continue
            if o.status in ("CANCELLED", "COMPLETED"):
                continue
            res = await self.confirm_order(
                oid,
                ProductionOrderConfirm(quantity=rem, note=None),
                user_id=user_id,
            )
            out.append(res)
        return out

    async def cancel_order(self, order_id: uuid.UUID) -> ProductionOrderResponse:
        order = await self._repo.get_by_id_with_children(order_id)
        if not order:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        if order.confirmed_quantity > 0:
            raise ERPException(status_code=400, detail="Teyit verilmiş emir bu ekrandan iptal edilemez.")
        if order.status == "COMPLETED":
            raise ERPException(status_code=400, detail="Tamamlanmış emir iptal edilemez.")

        order.status = "CANCELLED"
        await self._session.flush()
        await self._session.refresh(order)
        return await self._order_to_response(order)
