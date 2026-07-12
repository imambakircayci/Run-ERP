"""Üretim emri iş mantığı — BOM snapshot, stok 261/131 teyidi."""

from __future__ import annotations

import secrets
import uuid
from collections import defaultdict
from typing import Any
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.services.material_usage_guard import assert_material_usable
from app.core.inventory_constants import ProcurementType
from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.material_supplier import MaterialSupplier
from app.models.partner import Partner
from app.models.production import ProductionConfirmation, ProductionOrder, ProductionOrderComponent, ProductionOrderUnit
from app.models.production.production_schedule import ProductionSchedule
from app.models.production.work_center import WorkCenter
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.repositories.bom_header_repository import BomHeaderRepository
from app.repositories.bom_line_repository import BomLineRepository
from app.repositories.material_repository import MaterialRepository
from app.repositories.production_order_repository import ProductionOrderRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.procurement import PurchaseRequisitionCreate, PurchaseRequisitionLineCreate
from app.schemas.production import (
    ComponentRequirementDetail,
    PlanFromSalesOrderResponse,
    PlannedSalesProductionOrderReleaseFailure,
    PlannedSalesProductionOrdersReleaseResponse,
    ProductionBulkConfirm,
    ProductionConfirmationResponse,
    ProductionOrderComponentResponse,
    ProductionOrderConfirm,
    ProductionOrderCreateManual,
    ProductionOrderReleaseResult,
    ProductionOrderResponse,
    ProductionOrderUnitResponse,
    ProductionPlanNodeResponse,
    SalesOrderProductionPlanResponse,
)
from app.services.bom_service import BomService
from app.services.purchase_requisition_service import PurchaseRequisitionService
from app.services.stock_service import StockService

_REF_PRODUCTION = "PRODUCTION_ORDER"
_Q4 = Decimal("0.0001")
_MAX_PLAN_DEPTH = 30
_MAX_UNITS_PER_ORDER = 10000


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

    async def _sum_open_planned_qty_for_sales_line_material(
        self,
        *,
        sales_order_id: uuid.UUID,
        sales_order_line_id: uuid.UUID,
        material_id: uuid.UUID,
    ) -> Decimal:
        # COMPLETED emir de ihtiyacı KARŞILAMIŞ sayılır → "have"e dahil edilir; aksi halde
        # üretim tamamlandıktan sonra plan re-approve edildiğinde have=0 olup aynı ihtiyaç için
        # ikinci bir PLANNED emir (over-production/orphan) açılır. Yalnız CANCELLED hariç tutulur.
        stmt = select(func.coalesce(func.sum(ProductionOrder.planned_quantity), 0)).where(
            ProductionOrder.source_sales_order_id == sales_order_id,
            ProductionOrder.source_sales_order_line_id == sales_order_line_id,
            ProductionOrder.material_id == material_id,
            ProductionOrder.status != "CANCELLED",
        )
        raw = await self._session.execute(stmt)
        val = raw.scalar_one()
        return self._quantize_qty(Decimal(str(val)) if val is not None else Decimal("0"))

    async def ensure_orders_for_sales_requirement_production_lines(
        self,
        hdr: SalesOrderHeader,
        plan_lines: list[Any],
        *,
        user_id: uuid.UUID | None,
    ) -> PlanFromSalesOrderResponse:
        """İhtiyaç planındaki PRODUCTION kovası miktarına göre plandaki atlama nedeni oluşmuş olabilen emirleri tamamlar.

        Sipariş ihtiyaç planı (BOM yaprak / stok özeti), `plan_from_sales_order` mamul/satır düzeniyle tam
        uyumlu olmadığında üretim emri oluşmayabilir; onay sırasında bu boşluğu REQUIREMENT qty ile kapatır.
        """
        wh_id = hdr.warehouse_id or await self._stock.get_default_warehouse_id()
        created_ids: list[uuid.UUID] = []
        skipped: list[str] = []

        keyed: defaultdict[tuple[uuid.UUID, uuid.UUID], Decimal] = defaultdict(lambda: Decimal("0"))
        for pl in plan_lines or []:
            bucket = getattr(pl, "bucket", "") or ""
            if bucket.upper() != "PRODUCTION":
                continue
            rq = self._quantize_qty(Decimal(str(getattr(pl, "requirement_qty", Decimal("0")))))
            if rq <= Decimal("0"):
                continue
            line_id_n = getattr(pl, "sales_order_line_id", None)
            mat_id_n = getattr(pl, "material_id", None)
            if line_id_n is None or mat_id_n is None:
                continue
            keyed[(line_id_n, mat_id_n)] = self._quantize_qty(keyed[(line_id_n, mat_id_n)] + rq)

        doc_snap = (hdr.document_no or "").strip() or None

        for (so_line_id, material_id), need_total in sorted(keyed.items(), key=lambda x: (str(x[0][1]), str(x[0][0]))):
            have = await self._sum_open_planned_qty_for_sales_line_material(
                sales_order_id=hdr.id,
                sales_order_line_id=so_line_id,
                material_id=material_id,
            )
            short = self._quantize_qty(need_total - have)
            if short <= Decimal("0"):
                continue

            so_line_res = await self._session.execute(
                select(SalesOrderLine).where(SalesOrderLine.id == so_line_id, SalesOrderLine.header_id == hdr.id),
            )
            sales_line_row = so_line_res.scalar_one_or_none()
            if not sales_line_row:
                skipped.append(f"Üretim ihtiyaç kalemi için satış satırı bulunamadı ({material_id}).")
                continue
            ln_no = sales_line_row.line_no

            mat = await self._mat_repo.get_by_id(material_id)
            if not mat:
                skipped.append(f"Satır {ln_no}: ihtiyaç planı üretim malzemesi bulunamadı.")
                continue
            if (mat.procurement_type or ProcurementType.NONE).strip().lower() not in (
                ProcurementType.PRODUCTION,
                ProcurementType.BOTH,
            ):
                skipped.append(
                    f"Satır {ln_no} ({mat.material_number or material_id}): üretim tipinde malzeme değil.",
                )
                continue
            try:
                await self._validate_finished_for_production(mat)
            except ERPException:
                skipped.append(
                    f"Satır {ln_no} ({mat.material_number or material_id}): dinamik paket / üretime uygun değil.",
                )
                continue

            bom = await self._bom_repo.get_active_for_material(material_id)
            if not bom or bom.status != "ACTIVE" or not bom.is_active:
                skipped.append(
                    f"Satır {ln_no} ({mat.material_number or material_id}): etkin BOM yok; emir oluşturulamadı.",
                )
                continue

            oid = uuid.uuid4()
            order = ProductionOrder(
                id=oid,
                order_no=await self._next_order_no(),
                barcode_token=await self._new_barcode_token(),
                source_type="SALES_ORDER",
                source_sales_order_id=hdr.id,
                source_sales_order_line_id=so_line_id,
                material_id=material_id,
                bom_header_id_snapshot=bom.id,
                planned_quantity=short,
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
                parent_production_order_id=None,
                root_production_order_id=oid,
                production_level=0,
                sales_order_document_no_snapshot=doc_snap,
                sales_order_line_no_snapshot=ln_no,
            )
            order.components = await self._build_components_for_bom(bom_id=bom.id, planned_quantity=short)
            if not order.components:
                skipped.append(
                    f"Satır {ln_no} ({mat.material_number or material_id}): BOM bileşenleri boş; üretim emri açılmadı.",
                )
                continue

            await self._repo.create(order)
            await self._sync_units_for_order(order)
            await self._session.flush()
            created_ids.append(order.id)
            await self._expand_child_production_orders(
                order,
                root_id=oid,
                sales_line=sales_line_row,
                hdr=hdr,
                wh_id=wh_id,
                user_id=user_id,
                created_ids=created_ids,
                skipped=skipped,
                depth=0,
            )

        return PlanFromSalesOrderResponse(created_order_ids=created_ids, skipped_lines=skipped)

    async def assert_requirement_production_quantities_met(
        self,
        hdr: SalesOrderHeader,
        plan_lines: list[Any],
        *,
        extra_skipped: list[str],
    ) -> None:
        """İhtiyaç planında PRODUCTION gereksinimi kalan ise anlamlı bir ERPException üret."""
        keyed: defaultdict[tuple[uuid.UUID, uuid.UUID], Decimal] = defaultdict(lambda: Decimal("0"))
        for pl in plan_lines or []:
            bucket = getattr(pl, "bucket", "") or ""
            if bucket.upper() != "PRODUCTION":
                continue
            rq = self._quantize_qty(Decimal(str(getattr(pl, "requirement_qty", Decimal("0")))))
            if rq <= Decimal("0"):
                continue
            line_id_n = getattr(pl, "sales_order_line_id", None)
            mat_id_n = getattr(pl, "material_id", None)
            if line_id_n is None or mat_id_n is None:
                continue
            keyed[(line_id_n, mat_id_n)] = self._quantize_qty(keyed[(line_id_n, mat_id_n)] + rq)

        errs: list[str] = []
        for (line_id, material_id), need_total in sorted(keyed.items(), key=lambda x: (str(x[0][1]), str(x[0][0]))):
            have = await self._sum_open_planned_qty_for_sales_line_material(
                sales_order_id=hdr.id,
                sales_order_line_id=line_id,
                material_id=material_id,
            )
            if self._quantize_qty(need_total - have) > Decimal("0"):
                nm, dn = await self._material_label(material_id)
                errs.append(
                    (
                        nm or str(material_id),
                        dn or "",
                        str(need_total),
                        str(have),
                    ),
                )

        if not errs:
            return

        if extra_skipped:
            skips = "; ".join(extra_skipped[:10])
            if len(extra_skipped) > 10:
                skips += " …"
        else:
            skips = ""

        detail_parts = [
            f"{nm} ({dna}): gereken üretim {rq}, ilgili açık emir plan miktarı toplamı {hav}"
            for nm, dna, rq, hav in errs[:5]
        ]
        suffix = skips and f" Ek notlar: {skips}"
        tail = "; ".join(detail_parts)
        if len(errs) > 5:
            tail += f" …(+{len(errs) - 5} daha)"
        raise ERPException(
            status_code=400,
            detail=(
                "Sipariş ihtiyaç planında tanımlı üretim kalemleri için yeterli plandığı üretim emri oluşmadı. "
                + tail
                + suffix
            ),
        )

    async def _material_label(self, mid: uuid.UUID) -> tuple[str | None, str | None]:
        m = await self._mat_repo.get_by_id(mid)
        if not m:
            return None, None
        return m.material_number, m.name

    async def _batch_partner_labels_by_sales_order_ids(
        self,
        ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, tuple[str | None, str | None]]:
        """Satış siparişi başlığından cari kod ve görünen ad (toplu liste için)."""
        if not ids:
            return {}
        stmt = (
            select(
                SalesOrderHeader.id,
                Partner.code,
                Partner.partner_type,
                Partner.legal_name,
                Partner.search_name,
                Partner.first_name,
                Partner.last_name,
            )
            .join(Partner, Partner.id == SalesOrderHeader.partner_id)
            .where(SalesOrderHeader.id.in_(ids))
        )
        result = await self._session.execute(stmt)
        out: dict[uuid.UUID, tuple[str | None, str | None]] = {}
        for row in result.all():
            so_id, code, ptype, legal, sname, fname, lname = row
            sn = (sname or "").strip() if sname else ""
            lg = (legal or "").strip() if legal else ""
            display = sn or lg
            if not display and ptype and str(ptype).upper() == "PERSON":
                display = " ".join(x for x in (fname, lname) if x).strip()
            if not display and code:
                display = str(code).strip()
            out[so_id] = (code, display or None)
        return out

    async def _order_to_response(
        self,
        order: ProductionOrder,
        *,
        partner_override: tuple[str | None, str | None] | None = None,
    ) -> ProductionOrderResponse:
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
        unit_models = [
            ProductionOrderUnitResponse.model_validate(x) for x in sorted(order.units or [], key=lambda z: z.unit_index)
        ]

        partner_code: str | None = None
        partner_display: str | None = None
        if partner_override is not None:
            partner_code, partner_display = partner_override
        elif order.source_sales_order_id is not None:
            m = await self._batch_partner_labels_by_sales_order_ids([order.source_sales_order_id])
            partner_code, partner_display = m.get(order.source_sales_order_id, (None, None))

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
            parent_production_order_id=order.parent_production_order_id,
            root_production_order_id=order.root_production_order_id,
            production_level=order.production_level,
            sales_order_document_no_snapshot=order.sales_order_document_no_snapshot,
            sales_order_line_no_snapshot=order.sales_order_line_no_snapshot,
            sales_order_partner_code=partner_code,
            sales_order_partner_name=partner_display,
            components=comp_lines,
            confirmations=conf_models,
            units=unit_models,
        )

    async def _build_components_for_bom(
        self,
        *,
        bom_id: uuid.UUID,
        planned_quantity: Decimal,
    ) -> list[ProductionOrderComponent]:
        """BOM’un birinci seviye bileşenleri (çok seviyeli üretim için yaprak yerine doğrudan satırlar)."""
        header = await self._bom_repo.get_by_id(bom_id)
        if not header:
            raise ERPException(status_code=404, detail="BOM bulunamadı.")
        lines = await self._bom_line_repo.list_by_bom(bom_id)
        if header.base_quantity == 0:
            raise ERPException(status_code=400, detail="BOM baz miktarı sıfır olamaz.")
        factor = planned_quantity / header.base_quantity
        out: list[ProductionOrderComponent] = []
        ln = 1
        for line in sorted(lines, key=lambda x: x.line_number):
            need = self._quantize_qty(
                factor * line.quantity * (Decimal("1") + line.scrap_rate / Decimal("100")),
            )
            if need <= 0:
                continue
            comp_mat = await self._mat_repo.get_by_id(line.component_material_id)
            if not comp_mat:
                continue
            uom = comp_mat.stock_unit_of_measure_id or comp_mat.base_unit_of_measure_id
            if uom is None:
                raise ERPException(
                    status_code=400,
                    detail=f"Bileşen için stok birimi yok: {comp_mat.material_number or line.component_material_id}",
                )
            out.append(
                ProductionOrderComponent(
                    line_number=ln,
                    component_material_id=line.component_material_id,
                    required_quantity=need,
                    issued_quantity=Decimal("0"),
                    unit_of_measure_id=uom,
                    scrap_rate=line.scrap_rate,
                    is_critical=bool(line.is_critical),
                    note=line.note,
                ),
            )
            ln += 1
        return out

    async def _sync_units_for_order(self, order: ProductionOrder) -> None:
        """Tam sayı plan miktarı için birim barkod satırları (URE-...-001)."""
        qty = order.planned_quantity
        try:
            n = int(qty)
        except Exception:
            n = 0
        if n < 1:
            return
        n = min(n, _MAX_UNITS_PER_ORDER)
        for idx in range(1, n + 1):
            barcode = self._format_unit_barcode(order.order_no, idx)
            for _ in range(16):
                if not await self._repo.unit_barcode_exists(barcode):
                    break
                barcode = f"{barcode}-{secrets.token_hex(2)}"
            else:
                raise ERPException(status_code=500, detail="Birim barkodu üretilemedi.")
            self._session.add(
                ProductionOrderUnit(
                    id=uuid.uuid4(),
                    production_order_id=order.id,
                    unit_index=idx,
                    quantity=Decimal("1"),
                    barcode_value=barcode[:80],
                    status="PENDING",
                ),
            )

    @staticmethod
    def _format_unit_barcode(order_no: str, unit_index: int) -> str:
        base = f"{order_no}-{unit_index:03d}"
        if len(base) <= 80:
            return base
        return f"{order_no[:40]}-{unit_index:03d}-{secrets.token_hex(4)}"[:80]

    async def _validate_finished_for_production(self, mat: MaterialMaster) -> None:
        if getattr(mat, "bundle_type", None) == "DYNAMIC":
            raise ERPException(
                status_code=400,
                detail="Dinamik paket mamuller için bu üretim emri akışı kullanılamaz.",
            )
        # Pasif / üretime kapalı (production_blocked) mamul üretim emrine giremez.
        assert_material_usable(mat, "production")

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

        source_type_eff = "MANUAL"
        source_so_id: uuid.UUID | None = None
        source_so_line_id: uuid.UUID | None = None
        doc_snap: str | None = None
        line_no_snap: int | None = None

        if data.source_sales_order_line_id is not None:
            stmt = (
                select(SalesOrderLine, SalesOrderHeader)
                .join(SalesOrderHeader, SalesOrderHeader.id == SalesOrderLine.header_id)
                .where(SalesOrderLine.id == data.source_sales_order_line_id)
            )
            row = (await self._session.execute(stmt)).first()
            if not row:
                raise ERPException(status_code=404, detail="Satış siparişi satırı bulunamadı.")
            sales_line, sales_hdr = row
            if (sales_line.line_kind or "").strip().upper() != "NORMAL":
                raise ERPException(
                    status_code=400,
                    detail="Üretim emrinde sipariş satırı (SH) yalnızca NORMAL kalemlerde kullanılabilir.",
                )
            if (sales_hdr.order_kind or "").strip().upper() == "RETURN":
                raise ERPException(
                    status_code=400,
                    detail="İade (RETURN) satış siparişi için SH referansı kullanılamaz.",
                )

            ln_mat = await self._mat_repo.get_by_id(sales_line.material_id)
            if not ln_mat:
                raise ERPException(status_code=400, detail="Satış satırında malzeme bulunamadı.")
            ptype_ln = (ln_mat.procurement_type or ProcurementType.NONE).strip().lower()
            if ptype_ln not in (ProcurementType.PRODUCTION, ProcurementType.BOTH):
                raise ERPException(
                    status_code=400,
                    detail="Bu satış satırı üretime bağlanamaz — malzeme tedarik tipi üretim değil.",
                )
            try:
                await self._validate_finished_for_production(ln_mat)
            except ERPException as ex:
                raise ERPException(status_code=400, detail=ex.detail) from ex

            if sales_line.material_id != data.material_id:
                raise ERPException(
                    status_code=400,
                    detail="Üretilecek mamul, seçilen satış kaleminin malzemesi ile uyuşmuyor.",
                )

            open_qty = self._quantize_qty(
                Decimal(str(sales_line.quantity)) - Decimal(str(sales_line.delivered_quantity)),
            )
            if open_qty <= 0:
                raise ERPException(status_code=400, detail="Bu sipariş satırında kalan teslim miktarı yok.")
            plan_qty = self._quantize_qty(data.planned_quantity)
            if plan_qty > open_qty:
                raise ERPException(
                    status_code=400,
                    detail=f"Planlanan miktar, satırda kalan açık miktarı ({open_qty}) aşamaz.",
                )

            source_type_eff = "SALES_ORDER"
            source_so_id = sales_hdr.id
            source_so_line_id = sales_line.id
            doc_snap = (sales_hdr.document_no or "").strip() or None
            line_no_snap = sales_line.line_no

        bom = await self._bom_repo.get_active_for_material(data.material_id)
        if not bom or bom.status != "ACTIVE" or not bom.is_active:
            raise ERPException(status_code=400, detail="Bu malzeme için etkin (ACTIVE) BOM yok.")

        wh_id = data.warehouse_id or await self._stock.get_default_warehouse_id()

        oid = uuid.uuid4()
        order = ProductionOrder(
            id=oid,
            order_no=await self._next_order_no(),
            barcode_token=await self._new_barcode_token(),
            source_type=source_type_eff,
            source_sales_order_id=source_so_id,
            source_sales_order_line_id=source_so_line_id,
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
            parent_production_order_id=None,
            root_production_order_id=oid,
            production_level=0,
            sales_order_document_no_snapshot=doc_snap,
            sales_order_line_no_snapshot=line_no_snap,
        )
        order.components = await self._build_components_for_bom(
            bom_id=bom.id,
            planned_quantity=order.planned_quantity,
        )
        if not order.components:
            raise ERPException(status_code=400, detail="BOM bileşenleri hesaplanamadı (boş reçete?).")

        await self._repo.create(order)
        await self._sync_units_for_order(order)
        await self._session.flush()
        loaded = await self._repo.get_by_id_with_children(order.id)
        if not loaded:
            raise ERPException(status_code=500, detail="Üretim emri oluşturulamadı.")
        return await self._order_to_response(loaded)

    async def _expand_child_production_orders(
        self,
        parent: ProductionOrder,
        *,
        root_id: uuid.UUID,
        sales_line: SalesOrderLine,
        hdr: SalesOrderHeader,
        wh_id: uuid.UUID,
        user_id: uuid.UUID | None,
        created_ids: list[uuid.UUID],
        skipped: list[str],
        depth: int,
    ) -> None:
        if depth >= _MAX_PLAN_DEPTH:
            skipped.append(
                f"Satır {sales_line.line_no}: plan derinliği sınırı ({_MAX_PLAN_DEPTH}).",
            )
            return
        header = await self._bom_repo.get_by_id(parent.bom_header_id_snapshot)
        if not header or header.base_quantity <= 0:
            return
        lines = await self._bom_line_repo.list_by_bom(parent.bom_header_id_snapshot)
        factor = parent.planned_quantity / header.base_quantity
        doc_snap = (hdr.document_no or "").strip() or None

        for bom_line in sorted(lines, key=lambda x: x.line_number):
            comp_need = self._quantize_qty(
                factor * bom_line.quantity * (Decimal("1") + bom_line.scrap_rate / Decimal("100")),
            )
            if comp_need <= 0:
                continue

            mat = await self._mat_repo.get_by_id(bom_line.component_material_id)
            if not mat:
                continue
            if mat.procurement_type not in (ProcurementType.PRODUCTION, ProcurementType.BOTH):
                continue
            try:
                await self._validate_finished_for_production(mat)
            except ERPException:
                continue

            sub_bom = await self._bom_repo.get_active_for_material(bom_line.component_material_id)
            if not sub_bom or sub_bom.status != "ACTIVE" or not sub_bom.is_active:
                continue

            existing = await self._repo.list_open_for_parent_and_material(
                parent.id,
                bom_line.component_material_id,
            )
            if existing:
                child_e = existing[0]
                await self._expand_child_production_orders(
                    child_e,
                    root_id=root_id,
                    sales_line=sales_line,
                    hdr=hdr,
                    wh_id=wh_id,
                    user_id=user_id,
                    created_ids=created_ids,
                    skipped=skipped,
                    depth=depth + 1,
                )
                continue

            bal = await self._stock.fetch_balance_entity(bom_line.component_material_id, warehouse_id=wh_id)
            on_hand = bal.on_hand_quantity if bal else Decimal("0")
            reserved = bal.reserved_quantity if bal else Decimal("0")
            available = on_hand - reserved
            shortfall = self._quantize_qty(comp_need - available)
            if shortfall <= 0:
                continue

            child_id = uuid.uuid4()
            child = ProductionOrder(
                id=child_id,
                order_no=await self._next_order_no(),
                barcode_token=await self._new_barcode_token(),
                source_type="SALES_ORDER",
                source_sales_order_id=hdr.id,
                source_sales_order_line_id=sales_line.id,
                material_id=bom_line.component_material_id,
                bom_header_id_snapshot=sub_bom.id,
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
                parent_production_order_id=parent.id,
                root_production_order_id=root_id,
                production_level=parent.production_level + 1,
                sales_order_document_no_snapshot=doc_snap,
                sales_order_line_no_snapshot=sales_line.line_no,
            )
            child.components = await self._build_components_for_bom(
                bom_id=sub_bom.id,
                planned_quantity=shortfall,
            )
            if not child.components:
                skipped.append(
                    f"Satır {sales_line.line_no} alt reçete boş: {mat.material_number or bom_line.component_material_id}.",
                )
                continue
            await self._repo.create(child)
            await self._sync_units_for_order(child)
            await self._session.flush()
            created_ids.append(child.id)
            await self._expand_child_production_orders(
                child,
                root_id=root_id,
                sales_line=sales_line,
                hdr=hdr,
                wh_id=wh_id,
                user_id=user_id,
                created_ids=created_ids,
                skipped=skipped,
                depth=depth + 1,
            )

    async def get_sales_order_plan(self, sales_order_id: uuid.UUID) -> SalesOrderProductionPlanResponse:
        hdr = await self._session.get(SalesOrderHeader, sales_order_id)
        if not hdr:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        rows = await self._repo.list_by_sales_order(sales_order_id)
        responses = [await self._order_to_response(r) for r in rows]
        children: dict[uuid.UUID, list[uuid.UUID]] = {}
        for r in rows:
            if r.parent_production_order_id:
                children.setdefault(r.parent_production_order_id, []).append(r.id)
        tree = [
            ProductionPlanNodeResponse(
                order_id=r.id,
                parent_production_order_id=r.parent_production_order_id,
                children_ids=children.get(r.id, []),
            )
            for r in rows
        ]
        return SalesOrderProductionPlanResponse(
            sales_order_id=sales_order_id,
            orders=responses,
            tree=tree,
        )

    async def confirm_unit_by_barcode(
        self,
        unit_barcode: str,
        *,
        user_id: uuid.UUID | None,
        note: str | None = None,
    ) -> ProductionOrderResponse:
        u = await self._repo.get_unit_by_barcode(unit_barcode)
        if not u:
            raise ERPException(status_code=404, detail="Birim barkodu bulunamadı.")
        if (u.status or "").upper() != "PENDING":
            raise ERPException(status_code=400, detail="Bu birim zaten teyit edilmiş.")
        o = await self._repo.get_by_id_with_children(u.production_order_id)
        if not o:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        qty = self._quantize_qty(u.quantity)
        res = await self.confirm_order(
            o.id,
            ProductionOrderConfirm(quantity=qty, note=note, unit_barcode=u.barcode_value),
            user_id=user_id,
        )
        return res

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
            if (mat.procurement_type or ProcurementType.NONE).strip().lower() not in (
                ProcurementType.PRODUCTION,
                ProcurementType.BOTH,
            ):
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

            existing_root = await self._repo.list_open_root_for_sales_line(line.id)
            if existing_root:
                skipped.append(f"Satır {line.line_no}: açık kök üretim emri zaten var.")
                continue

            # Sipariş onayı sonrası üretim planlama ekranında görünsün — plan = açık sipariş miktarı (mamul stoğuna bağlı atlama yok).
            planned_run_qty = open_qty

            oid = uuid.uuid4()
            doc_snap = (hdr.document_no or "").strip() or None
            order = ProductionOrder(
                id=oid,
                order_no=await self._next_order_no(),
                barcode_token=await self._new_barcode_token(),
                source_type="SALES_ORDER",
                source_sales_order_id=hdr.id,
                source_sales_order_line_id=line.id,
                material_id=line.material_id,
                bom_header_id_snapshot=bom.id,
                planned_quantity=planned_run_qty,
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
                parent_production_order_id=None,
                root_production_order_id=oid,
                production_level=0,
                sales_order_document_no_snapshot=doc_snap,
                sales_order_line_no_snapshot=line.line_no,
            )
            order.components = await self._build_components_for_bom(bom_id=bom.id, planned_quantity=planned_run_qty)
            if not order.components:
                skipped.append(f"Satır {line.line_no}: BOM bileşenleri boş.")
                continue
            await self._repo.create(order)
            await self._sync_units_for_order(order)
            await self._session.flush()
            created_ids.append(order.id)
            await self._expand_child_production_orders(
                order,
                root_id=oid,
                sales_line=line,
                hdr=hdr,
                wh_id=wh_id,
                user_id=user_id,
                created_ids=created_ids,
                skipped=skipped,
                depth=0,
            )

        return PlanFromSalesOrderResponse(created_order_ids=created_ids, skipped_lines=skipped)

    async def list_planned_sales_production_orders(
        self,
        *,
        status_param: str | None = None,
        sales_order_id: uuid.UUID | None = None,
        document_no: str | None = None,
        material: str | None = None,
        target_date_from: date | None = None,
        target_date_to: date | None = None,
        skip: int = 0,
        limit: int = 200,
    ) -> list[ProductionOrderResponse]:
        """Satış siparişinden oluşan üretim emirleri — öntanımlı durum PLANNED."""
        eff_status: str | None = "PLANNED"
        if status_param is not None:
            u = status_param.strip().upper()
            if u in ("*", "ALL"):
                eff_status = None
            elif u:
                eff_status = u
        rows = await self._repo.list_sales_sourced_production_orders(
            status=eff_status,
            sales_order_id=sales_order_id,
            document_no_contains=document_no,
            material_search=material,
            target_date_from=target_date_from,
            target_date_to=target_date_to,
            skip=skip,
            limit=limit,
        )
        so_ids = [r.source_sales_order_id for r in rows if r.source_sales_order_id]
        partner_map = await self._batch_partner_labels_by_sales_order_ids(list({*so_ids}))
        out: list[ProductionOrderResponse] = []
        for r in rows:
            pid = r.source_sales_order_id
            preset = partner_map.get(pid, (None, None)) if pid else (None, None)
            out.append(await self._order_to_response(r, partner_override=preset))
        return out

    async def bulk_release_planned_sales_orders(
        self,
        order_ids: list[uuid.UUID],
        *,
        user_id: uuid.UUID | None,
    ) -> PlannedSalesProductionOrdersReleaseResponse:
        released: list[ProductionOrderResponse] = []
        failed: list[PlannedSalesProductionOrderReleaseFailure] = []
        seen: set[uuid.UUID] = set()
        for oid in order_ids:
            if oid in seen:
                continue
            seen.add(oid)
            pre = await self._repo.get_by_id_with_children(oid)
            if not pre:
                failed.append(
                    PlannedSalesProductionOrderReleaseFailure(
                        order_id=oid,
                        detail="Üretim emri bulunamadı.",
                    ),
                )
                continue
            if pre.source_type != "SALES_ORDER":
                failed.append(
                    PlannedSalesProductionOrderReleaseFailure(
                        order_id=oid,
                        detail="Bu ekran yalnızca satış siparişi kaynaklı emirler için kullanılabilir.",
                    ),
                )
                continue
            if pre.status != "PLANNED":
                failed.append(
                    PlannedSalesProductionOrderReleaseFailure(
                        order_id=oid,
                        detail=f"Emir durumu serbest bırakmaya uygun değil: {pre.status}",
                    ),
                )
                continue
            try:
                async with self._session.begin_nested():
                    res = await self.release_order(oid, user_id=user_id)
                    released.append(res)
            except ERPException as ex:
                failed.append(
                    PlannedSalesProductionOrderReleaseFailure(order_id=oid, detail=str(ex.detail)),
                )
        return PlannedSalesProductionOrdersReleaseResponse(released=released, failed=failed)

    async def list_orders(
        self,
        *,
        status: str | None = None,
        sales_order_id: uuid.UUID | None = None,
        skip: int = 0,
        limit: int = 200,
    ) -> list[ProductionOrderResponse]:
        rows = await self._repo.list_orders(
            status=status,
            sales_order_id=sales_order_id,
            skip=skip,
            limit=limit,
        )
        return [await self._order_to_response(r) for r in rows]

    async def get_order(self, order_id: uuid.UUID) -> ProductionOrderResponse | None:
        row = await self._repo.get_by_id_with_children(order_id)
        if not row:
            return None
        return await self._order_to_response(row)

    async def get_order_by_order_no(self, order_no: str) -> ProductionOrderResponse | None:
        row = await self._repo.get_by_order_no(order_no)
        if not row:
            return None
        return await self._order_to_response(row)

    async def get_by_barcode(self, token: str) -> ProductionOrderResponse | None:
        t = (token or "").strip()
        if not t:
            return None
        row = await self._repo.get_by_barcode_token(t)
        if not row:
            row = await self._repo.get_order_by_unit_barcode(t)
        if not row:
            return None
        return await self._order_to_response(row)

    async def _preferred_supplier(self, material_id: uuid.UUID) -> tuple[uuid.UUID | None, Decimal | None]:
        stmt = (
            select(MaterialSupplier)
            .where(MaterialSupplier.material_id == material_id)
            .order_by(MaterialSupplier.is_preferred.desc(), MaterialSupplier.created_at.asc())
            .limit(1)
        )
        row = (await self._session.execute(stmt)).scalar_one_or_none()
        if not row:
            return None, None
        moq_o = Decimal(str(row.min_order_quantity)) if row.min_order_quantity is not None else None
        return row.partner_id, moq_o

    async def _plan_release_requirements_for_order(
        self,
        order: ProductionOrder,
        *,
        rem: Decimal,
        user_id: uuid.UUID | None,
    ) -> tuple[list[uuid.UUID], list[uuid.UUID], list[str], list[ComponentRequirementDetail]]:
        """PLANNED emir serbest bırakılmadan önce kalan üretim için BOM alt ihtiyaçlarını karşılar: alt üretim / SAT."""
        created_po: list[uuid.UUID] = []
        created_pr: list[uuid.UUID] = []
        skipped: list[str] = []
        requirements: list[ComponentRequirementDetail] = []

        wh = await self._wh_repo.get_by_id(order.warehouse_id)
        if not wh:
            raise ERPException(status_code=400, detail="Üretim emri deposu bulunamadı.")
        branch_id = wh.branch_id

        sales_hdr: SalesOrderHeader | None = None
        sales_line: SalesOrderLine | None = None
        if order.source_sales_order_id and order.source_sales_order_line_id:
            sales_hdr = await self._session.get(SalesOrderHeader, order.source_sales_order_id)
            sales_line = await self._session.get(SalesOrderLine, order.source_sales_order_line_id)

        root_id = order.root_production_order_id or order.id
        doc_snap = (order.sales_order_document_no_snapshot or "").strip() or None

        pr_lines_bucket: list[dict[str, Any]] = []

        if order.planned_quantity <= 0:
            return created_po, created_pr, skipped, requirements

        ratio = rem / order.planned_quantity

        for c in sorted(order.components, key=lambda x: x.line_number):
            mat = await self._mat_repo.get_by_id(c.component_material_id)
            mat_no, mat_nm = await self._material_label(c.component_material_id)
            if not mat:
                skipped.append(f"Bileşen malzeme bulunamadı: {c.component_material_id}")
                requirements.append(
                    ComponentRequirementDetail(
                        component_material_id=c.component_material_id,
                        material_number=mat_no,
                        material_name=mat_nm,
                        required_portion=Decimal("0"),
                        available_stock=Decimal("0"),
                        shortfall=Decimal("0"),
                        action="skipped",
                        note="Malzeme kartı yok",
                    ),
                )
                continue

            portion = self._quantize_qty(c.required_quantity * ratio)
            if portion <= Decimal("0"):
                continue

            if mat.stock_management_enabled:
                bal = await self._stock.fetch_balance_entity(c.component_material_id, warehouse_id=order.warehouse_id)
                on_hand = bal.on_hand_quantity if bal else Decimal("0")
                reserved = bal.reserved_quantity if bal else Decimal("0")
                available = self._quantize_qty(on_hand - reserved)
                shortfall = self._quantize_qty(max(Decimal("0"), portion - available))
            else:
                available = Decimal("0")
                shortfall = portion

            if shortfall <= Decimal("0"):
                requirements.append(
                    ComponentRequirementDetail(
                        component_material_id=c.component_material_id,
                        material_number=mat_no,
                        material_name=mat_nm,
                        required_portion=portion,
                        available_stock=available,
                        shortfall=Decimal("0"),
                        action="covered",
                        note=None,
                    ),
                )
                continue

            ptype = (mat.procurement_type or ProcurementType.NONE).strip().lower()
            sub_bom = await self._bom_repo.get_active_for_material(c.component_material_id)
            has_active_bom = bool(sub_bom and sub_bom.status == "ACTIVE" and sub_bom.is_active)

            route_purchase = ptype == ProcurementType.PURCHASE or (
                ptype == ProcurementType.BOTH and not has_active_bom
            )
            route_production = ptype in (ProcurementType.PRODUCTION, ProcurementType.BOTH) and has_active_bom

            if route_production:
                if not sales_hdr or not sales_line:
                    note = "Satış siparişi/satırı olmadan alt üretim emri açılmaz; SAT ile temin için satınalma tipine geçin."
                    skipped.append(f"{mat_no or c.component_material_id}: {note}")
                    requirements.append(
                        ComponentRequirementDetail(
                            component_material_id=c.component_material_id,
                            material_number=mat_no,
                            material_name=mat_nm,
                            required_portion=portion,
                            available_stock=available,
                            shortfall=shortfall,
                            action="skipped",
                            note=note,
                        ),
                    )
                    continue

                existing = await self._repo.list_open_for_parent_and_material(order.id, c.component_material_id)
                if existing:
                    requirements.append(
                        ComponentRequirementDetail(
                            component_material_id=c.component_material_id,
                            material_number=mat_no,
                            material_name=mat_nm,
                            required_portion=portion,
                            available_stock=available,
                            shortfall=shortfall,
                            action="covered",
                            note="Açık alt üretim emri zaten mevcut",
                        ),
                    )
                    continue
                try:
                    await self._validate_finished_for_production(mat)
                except ERPException:
                    skipped.append(f"{mat_no or mat.id}: üretim tipi uygun değil (dinamik paket vb.).")
                    requirements.append(
                        ComponentRequirementDetail(
                            component_material_id=c.component_material_id,
                            material_number=mat_no,
                            material_name=mat_nm,
                            required_portion=portion,
                            available_stock=available,
                            shortfall=shortfall,
                            action="skipped",
                            note="Üretime uygun değil",
                        ),
                    )
                    continue

                child_id = uuid.uuid4()
                child = ProductionOrder(
                    id=child_id,
                    order_no=await self._next_order_no(),
                    barcode_token=await self._new_barcode_token(),
                    source_type="SALES_ORDER",
                    source_sales_order_id=sales_hdr.id,
                    source_sales_order_line_id=sales_line.id,
                    material_id=c.component_material_id,
                    bom_header_id_snapshot=sub_bom.id,
                    planned_quantity=shortfall,
                    confirmed_quantity=Decimal("0"),
                    scrap_quantity=Decimal("0"),
                    status="PLANNED",
                    priority=0,
                    target_date=sales_hdr.due_date if sales_hdr else order.target_date,
                    warehouse_id=order.warehouse_id,
                    notes=None,
                    created_by=user_id,
                    released_at=None,
                    completed_at=None,
                    parent_production_order_id=order.id,
                    root_production_order_id=root_id,
                    production_level=order.production_level + 1,
                    sales_order_document_no_snapshot=doc_snap,
                    sales_order_line_no_snapshot=sales_line.line_no,
                )
                child.components = await self._build_components_for_bom(bom_id=sub_bom.id, planned_quantity=shortfall)
                if not child.components:
                    msg = f"{mat_no or c.component_material_id}: alt reçete bileşenleri boş"
                    skipped.append(msg)
                    requirements.append(
                        ComponentRequirementDetail(
                            component_material_id=c.component_material_id,
                            material_number=mat_no,
                            material_name=mat_nm,
                            required_portion=portion,
                            available_stock=available,
                            shortfall=shortfall,
                            action="skipped",
                            note=msg,
                        ),
                    )
                    continue
                await self._repo.create(child)
                await self._sync_units_for_order(child)
                await self._session.flush()
                created_po.append(child.id)
                await self._expand_child_production_orders(
                    child,
                    root_id=root_id,
                    sales_line=sales_line,
                    hdr=sales_hdr,
                    wh_id=order.warehouse_id,
                    user_id=user_id,
                    created_ids=created_po,
                    skipped=skipped,
                    depth=0,
                )
                requirements.append(
                    ComponentRequirementDetail(
                        component_material_id=c.component_material_id,
                        material_number=mat_no,
                        material_name=mat_nm,
                        required_portion=portion,
                        available_stock=available,
                        shortfall=shortfall,
                        action="child_production_order",
                        note=None,
                    ),
                )
                continue

            if route_purchase:
                uid = mat.stock_unit_of_measure_id or mat.base_unit_of_measure_id
                if uid is None:
                    skipped.append(f"{mat_no or mat.id}: stok birimi yok, SAT satırı oluşturulamadı.")
                    requirements.append(
                        ComponentRequirementDetail(
                            component_material_id=c.component_material_id,
                            material_number=mat_no,
                            material_name=mat_nm,
                            required_portion=portion,
                            available_stock=available,
                            shortfall=shortfall,
                            action="skipped",
                            note="Stok birimi eksik",
                        ),
                    )
                    continue
                sup_id, _moq = await self._preferred_supplier(mat.id)
                pr_lines_bucket.append(
                    {
                        "material_id": mat.id,
                        "uom_id": uid,
                        "qty": shortfall,
                        "supplier_id": sup_id,
                        "sales_order_header_id": sales_hdr.id if sales_hdr else None,
                        "sales_order_line_id": sales_line.id if sales_line else None,
                    },
                )
                requirements.append(
                    ComponentRequirementDetail(
                        component_material_id=c.component_material_id,
                        material_number=mat_no,
                        material_name=mat_nm,
                        required_portion=portion,
                        available_stock=available,
                        shortfall=shortfall,
                        action="purchase_requisition",
                        note=None,
                    ),
                )
                continue

            skipped.append(f"{mat_no or mat.id}: tedarik tipi bu bileşen için MRP ile eşlenemedi ({ptype}).")
            requirements.append(
                ComponentRequirementDetail(
                    component_material_id=c.component_material_id,
                    material_number=mat_no,
                    material_name=mat_nm,
                    required_portion=portion,
                    available_stock=available,
                    shortfall=shortfall,
                    action="skipped",
                    note=ptype,
                ),
            )

        if pr_lines_bucket:
            merged: dict[uuid.UUID, dict[str, Any]] = {}
            for row in pr_lines_bucket:
                mid = row["material_id"]
                if mid not in merged:
                    merged[mid] = {
                        "qty": Decimal("0"),
                        "uom_id": row["uom_id"],
                        "supplier_id": row["supplier_id"],
                        "sales_order_header_id": row["sales_order_header_id"],
                        "sales_order_line_id": row["sales_order_line_id"],
                    }
                merged[mid]["qty"] = self._quantize_qty(merged[mid]["qty"] + row["qty"])
                if merged[mid]["supplier_id"] is None and row["supplier_id"]:
                    merged[mid]["supplier_id"] = row["supplier_id"]

            rd = date.today()
            note_base = f"Üretim emri {order.order_no} serbest bırakma — bileşen ihtiyaçları"
            line_models: list[PurchaseRequisitionLineCreate] = []
            for mid, ent in merged.items():
                q = ent["qty"]
                if q <= Decimal("0"):
                    continue
                line_models.append(
                    PurchaseRequisitionLineCreate(
                        material_id=mid,
                        unit_of_measure_id=ent["uom_id"],
                        quantity=q,
                        unit_price=None,
                        sales_order_header_id=ent["sales_order_header_id"],
                        sales_order_line_id=ent["sales_order_line_id"],
                        supplier_partner_id=ent["supplier_id"],
                    ),
                )
            if line_models:
                pr_svc = PurchaseRequisitionService(self._session)
                cre = PurchaseRequisitionCreate(
                    request_date=rd,
                    notes=note_base,
                    branch_id=branch_id,
                    warehouse_id=order.warehouse_id,
                    partner_id=None,
                    lines=line_models,
                )
                pr_h = await pr_svc.create_draft(cre, user_id=user_id)
                await pr_svc.submit(pr_h.id)
                created_pr.append(pr_h.id)

        return created_po, created_pr, skipped, requirements

    async def release_order(self, order_id: uuid.UUID, *, user_id: uuid.UUID | None) -> ProductionOrderReleaseResult:
        order = await self._repo.get_by_id_with_children(order_id, for_update=True)
        if not order:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        if order.status in ("COMPLETED", "CANCELLED"):
            raise ERPException(status_code=400, detail="Bu emir durumunda serbest bırakılamaz.")
        if order.status != "PLANNED":
            raise ERPException(status_code=400, detail="Yalnızca planlı emirler serbest bırakılabilir.")

        rem = self._quantize_qty(order.planned_quantity - order.confirmed_quantity)
        if rem <= Decimal("0"):
            raise ERPException(status_code=400, detail="Kalan üretim miktarı yok.")

        if order.planned_quantity <= 0:
            raise ERPException(status_code=400, detail="Planlanan miktar geçersiz.")

        for c in order.components:
            if not c.is_critical:
                continue
            portion = self._quantize_qty((rem / order.planned_quantity) * c.required_quantity)
            if portion <= Decimal("0"):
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

        created_po, created_pr, mrp_skipped, reqs = await self._plan_release_requirements_for_order(
            order,
            rem=rem,
            user_id=user_id,
        )

        order.status = "RELEASED"
        order.released_at = datetime.now(timezone.utc)
        await self._session.flush()
        await self._session.refresh(order)
        out = await self._order_to_response(order)
        return ProductionOrderReleaseResult(
            released_order=out,
            created_production_order_ids=created_po,
            created_purchase_requisition_ids=created_pr,
            skipped_lines=mrp_skipped,
            requirements=reqs,
        )

    async def _post_confirm_movements(
        self,
        order: ProductionOrder,
        finished_qty: Decimal,
        *,
        consumed_qty: Decimal | None = None,
        user_id: uuid.UUID | None,
    ) -> None:
        if order.planned_quantity <= 0:
            raise ERPException(status_code=400, detail="Planlanan miktar geçersiz.")

        wh_id = order.warehouse_id
        # ÜR-6: Bileşen tüketimi (261) iyi ürün + fire üzerinden hesaplanır — fire üretmek için
        # de hammadde harcanır. Mamul girişi (131) ise yalnız iyi ürün (finished_qty) kadardır.
        consume_qty = finished_qty if consumed_qty is None else consumed_qty
        # Yuvarlama kayması düzeltmesi: tüketim, teyit-başına bağımsız quantize edilirse
        # (required × this/planned) ardışık kısmi teyitlerde 4-hane yuvarlama birikir
        # (örn. required=10, planned=3 → 3.3333×3 = 9.9999, COMPLETED'da bileşen eksik
        # tüketilir). Bunun yerine "şimdiye kadarki KÜMÜLATİF tüketim oranı"nın quantize'ı
        # hedef alınır; bu teyitin hareketi = hedef − şimdiye kadar çıkılan. Böylece son
        # teyitte bileşen tam tüketilir (fire yoksa issued == required).
        prior_consumed = self._quantize_qty(
            (order.confirmed_quantity or Decimal("0")) + (order.scrap_quantity or Decimal("0")),
        )
        cumulative_consumed = self._quantize_qty(prior_consumed + consume_qty)
        cum_fac = cumulative_consumed / order.planned_quantity
        movements: list[
            tuple[str, uuid.UUID, Decimal, uuid.UUID, uuid.UUID | None, str | None, uuid.UUID | None],
        ] = []

        for c in order.components:
            target_issued = self._quantize_qty(c.required_quantity * cum_fac)
            need = self._quantize_qty(target_issued - (c.issued_quantity or Decimal("0")))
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
        order = await self._repo.get_by_id_with_children(order_id, for_update=True)
        if not order:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        if order.status == "CANCELLED":
            raise ERPException(status_code=400, detail="İptal edilmiş emir teyit edilemez.")
        if order.status == "COMPLETED":
            raise ERPException(status_code=400, detail="Emir zaten tamamlanmış.")
        # Durum makinesi: teyit yalnız serbest bırakılmış (release) emirlerde yapılabilir.
        # PLANNED emir doğrudan teyit edilirse release MRP'si (alt emir/SAT türetme) ve
        # kritik bileşen yeterlilik kapısı tamamen baypas edilir.
        if order.status not in ("RELEASED", "PARTIALLY_CONFIRMED"):
            raise ERPException(
                status_code=400,
                detail="Önce emir serbest bırakılmalı (release); planlı emir doğrudan teyit edilemez.",
            )

        unit_barcode_norm: str | None = (body.unit_barcode or "").strip() or None

        if unit_barcode_norm:
            unit_row = await self._repo.get_unit_by_barcode(unit_barcode_norm)
            if not unit_row or unit_row.production_order_id != order_id:
                raise ERPException(status_code=404, detail="Birim barkodu bu emre ait değil.")
            if (unit_row.status or "").upper() != "PENDING":
                raise ERPException(status_code=400, detail="Bu birim zaten teyit edilmiş.")
            qty = self._quantize_qty(unit_row.quantity)
        else:
            qty = self._quantize_qty(body.quantity)
        if qty <= 0:
            raise ERPException(status_code=400, detail="Miktar pozitif olmalıdır.")

        rem = self._quantize_qty(order.planned_quantity - order.confirmed_quantity)
        if qty > rem:
            raise ERPException(
                status_code=400,
                detail=f"Teyit miktarı kalanı aşamaz. Kalan: {rem}",
            )

        # ÜR-6: fire/ıskarta — iyi ürün 131 ile girer, fire ayrı izlenir; ancak bileşen
        # tüketimi (261) iyi ürün + fire üzerinden basılır (fire için de hammadde harcanır).
        scrap = self._quantize_qty(getattr(body, "scrap_quantity", None) or Decimal("0"))
        new_scrap_total = self._quantize_qty((order.scrap_quantity or Decimal("0")) + scrap)
        # B4: fire KÜMÜLATİF üst sınırı — toplam fire planlanan miktarı aşamaz (teyit-başına değil).
        if new_scrap_total > order.planned_quantity:
            raise ERPException(
                status_code=400,
                detail=(
                    f"Toplam fire miktarı planlanan miktarı ({order.planned_quantity}) aşamaz. "
                    f"Mevcut fire: {self._quantize_qty(order.scrap_quantity or Decimal('0'))}"
                ),
            )

        await self._post_confirm_movements(
            order,
            qty,
            consumed_qty=self._quantize_qty(qty + scrap),
            user_id=user_id,
        )

        order.confirmed_quantity = self._quantize_qty(order.confirmed_quantity + qty)
        if scrap > 0:
            order.scrap_quantity = new_scrap_total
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

        if unit_barcode_norm:
            u_mark = await self._repo.get_unit_by_barcode(unit_barcode_norm)
            if u_mark:
                u_mark.status = "CONFIRMED"
                u_mark.confirmed_at = datetime.now(timezone.utc)
                u_mark.confirmed_by = user_id

        await self._session.flush()
        await self._session.refresh(order)
        reloaded = await self._repo.get_by_id_with_children(order.id)
        if not reloaded:
            raise ERPException(status_code=500, detail="Emir yeniden yüklenemedi.")
        return await self._order_to_response(reloaded)

    async def reverse_confirmations(
        self,
        order_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None,
    ) -> ProductionOrderResponse:
        """ÜR-5: Üretim teyit STORNO — yanlış teyidi geri alır. 262 (bileşen iadesi) + 132
        (mamul çıkışı) ile stok hareketlerini tersine çevirir, emri RELEASED'a döndürür.
        Mamul zaten satıldı/teslim edildiyse 132 eldeki yetersizlikten 409 ile durur."""
        order = await self._repo.get_by_id_with_children(order_id, for_update=True)
        if not order:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        if (order.confirmed_quantity or Decimal("0")) <= 0:
            raise ERPException(status_code=400, detail="Teyit edilmemiş emir için storno yapılamaz.")
        if order.status not in ("PARTIALLY_CONFIRMED", "COMPLETED"):
            raise ERPException(status_code=400, detail="Yalnızca teyitli (kısmi/tam) emir storno edilebilir.")

        # Stok hareketlerini tersine çevir (sevk edilmiş mamulde 409 ile durur).
        await self._stock.reverse_production_movements(reference_id=order.id, user_id=user_id)

        # Emir durumunu sıfırla.
        order.confirmed_quantity = Decimal("0")
        order.scrap_quantity = Decimal("0")
        order.completed_at = None
        order.status = "RELEASED"
        for c in order.components:
            c.issued_quantity = Decimal("0")
        for conf in list(order.confirmations):
            await self._session.delete(conf)
        for u in order.units:
            if (u.status or "").upper() == "CONFIRMED":
                u.status = "PENDING"
                u.confirmed_at = None
                u.confirmed_by = None

        await self._session.flush()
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
            # Yalnız serbest bırakılmış emirler teyit edilebilir; PLANNED/CANCELLED/COMPLETED
            # sessizce atlanır (confirm_order PLANNED'da 400 atar, toplu işlemi bozmamak için).
            if o.status not in ("RELEASED", "PARTIALLY_CONFIRMED"):
                continue
            res = await self.confirm_order(
                oid,
                ProductionOrderConfirm(quantity=rem, note=None),
                user_id=user_id,
            )
            out.append(res)
        return out

    async def cancel_order(self, order_id: uuid.UUID) -> ProductionOrderResponse:
        order = await self._repo.get_by_id_with_children(order_id, for_update=True)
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

    # ──────────────── ÜR-7 · İş merkezi + sonlu-kapasite çizelgeleme ────────────────
    async def create_work_center(self, data) -> WorkCenter:
        existing = (
            await self._session.execute(select(WorkCenter).where(WorkCenter.code == data.code.strip()))
        ).scalar_one_or_none()
        if existing is not None:
            raise ERPException(status_code=409, detail="Bu iş merkezi kodu zaten kullanılıyor.")
        wc = WorkCenter(
            code=data.code.strip(),
            name=data.name.strip(),
            daily_capacity=data.daily_capacity,
            description=(data.description.strip() if data.description else None),
            is_active=data.is_active,
        )
        self._session.add(wc)
        await self._session.flush()
        await self._session.refresh(wc)
        return wc

    async def list_work_centers(self) -> list[WorkCenter]:
        rows = (
            await self._session.execute(select(WorkCenter).order_by(WorkCenter.code.asc()))
        ).scalars().all()
        return list(rows)

    async def update_work_center(self, work_center_id: uuid.UUID, data) -> WorkCenter:
        wc = await self._session.get(WorkCenter, work_center_id)
        if not wc:
            raise ERPException(status_code=404, detail="İş merkezi bulunamadı.")
        if data.name is not None:
            wc.name = data.name.strip()
        if data.daily_capacity is not None:
            wc.daily_capacity = data.daily_capacity
        if data.description is not None:
            wc.description = data.description.strip() or None
        if data.is_active is not None:
            wc.is_active = data.is_active
        await self._session.flush()
        await self._session.refresh(wc)
        return wc

    @staticmethod
    def _day_loads(start: date, total_qty: Decimal, cap: Decimal) -> dict[date, Decimal]:
        """Bir emrin miktarını günlük kapasiteye göre günlere dağıtır (her gün cap, son gün kalan)."""
        loads: dict[date, Decimal] = {}
        remaining = total_qty
        d = start
        guard = 0
        while remaining > 0 and guard < 100000:
            take = cap if remaining >= cap else remaining
            loads[d] = take
            remaining -= take
            d = d + timedelta(days=1)
            guard += 1
        return loads

    async def _existing_loads_for_wc(
        self, work_center_id: uuid.UUID, cap: Decimal, *, exclude_order_id: uuid.UUID | None = None,
    ) -> dict[date, Decimal]:
        """İş merkezindeki diğer çizelgelerin günlük yükünü toplar."""
        stmt = select(ProductionSchedule).where(ProductionSchedule.work_center_id == work_center_id)
        if exclude_order_id is not None:
            stmt = stmt.where(ProductionSchedule.production_order_id != exclude_order_id)
        rows = (await self._session.execute(stmt)).scalars().all()
        agg: dict[date, Decimal] = {}
        for r in rows:
            for d, ld in self._day_loads(r.scheduled_start, r.planned_load, cap).items():
                agg[d] = agg.get(d, Decimal("0")) + ld
        return agg

    async def schedule_order(
        self, order_id: uuid.UUID, work_center_id: uuid.UUID, start_date: date,
    ) -> ProductionSchedule:
        """Üretim emrini bir iş merkezine sonlu-kapasite ile ileri çizelgeler; kapasite aşımında 409."""
        order = await self._repo.get_by_id_with_children(order_id)
        if not order:
            raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
        if (order.status or "").upper() in ("CANCELLED", "COMPLETED"):
            raise ERPException(status_code=400, detail="İptal/tamamlanmış emir çizelgelenemez.")
        wc = await self._session.get(WorkCenter, work_center_id)
        if not wc or not wc.is_active:
            raise ERPException(status_code=400, detail="Geçerli (aktif) bir iş merkezi seçilmelidir.")
        cap = wc.daily_capacity
        if cap <= 0:
            raise ERPException(status_code=400, detail="İş merkezi günlük kapasitesi pozitif olmalıdır.")

        qty = order.planned_quantity
        order_loads = self._day_loads(start_date, qty, cap)
        existing = await self._existing_loads_for_wc(work_center_id, cap, exclude_order_id=order_id)
        for d, ld in sorted(order_loads.items()):
            if existing.get(d, Decimal("0")) + ld > cap:
                raise ERPException(
                    status_code=409,
                    detail=f"İş merkezi kapasitesi aşıldı ({d.isoformat()}: kapasite {cap}, "
                           f"mevcut yük {existing.get(d, Decimal('0'))}). Farklı başlangıç tarihi/iş merkezi seçin.",
                )
        end_date = max(order_loads) if order_loads else start_date

        sched = (
            await self._session.execute(
                select(ProductionSchedule).where(ProductionSchedule.production_order_id == order_id),
            )
        ).scalar_one_or_none()
        if sched is None:
            sched = ProductionSchedule(production_order_id=order_id)
            self._session.add(sched)
        sched.work_center_id = work_center_id
        sched.scheduled_start = start_date
        sched.scheduled_end = end_date
        sched.planned_load = qty
        await self._session.flush()
        await self._session.refresh(sched)
        return sched

    async def work_center_load(
        self, work_center_id: uuid.UUID, date_from: date, date_to: date,
    ) -> dict:
        wc = await self._session.get(WorkCenter, work_center_id)
        if not wc:
            raise ERPException(status_code=404, detail="İş merkezi bulunamadı.")
        if date_to < date_from:
            raise ERPException(status_code=400, detail="Bitiş tarihi başlangıçtan önce olamaz.")
        cap = wc.daily_capacity
        loads = await self._existing_loads_for_wc(work_center_id, cap)
        days = []
        d = date_from
        while d <= date_to:
            ld = loads.get(d, Decimal("0"))
            days.append({"day": d, "load": ld, "capacity": cap, "available": cap - ld})
            d = d + timedelta(days=1)
        return {"work_center_id": work_center_id, "daily_capacity": cap, "days": days}
