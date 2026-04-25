"""Stok, açık sipariş ve onaylı talep hattını birleştiren ihtiyaç planlaması (MRP-lite)."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.inventory_constants import ProcurementType
from app.core.procurement_constants import PR_STATUS_APPROVED
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.stock_balance import StockBalance
from app.models.inventory.unit_of_measure import UnitOfMeasure
from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.models.procurement.purchase_requisition_line import PurchaseRequisitionLine


def _d(v: object) -> Decimal:
    if v is None:
        return Decimal("0")
    if isinstance(v, Decimal):
        return v
    return Decimal(str(v))


class RequirementsPlanningService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def build(
        self,
        *,
        warehouse_id: uuid.UUID | None = None,
        only_shortage: bool = False,
        q: str | None = None,
        skip: int = 0,
        limit: int = 100,
    ) -> dict:
        skip = max(0, skip)
        limit = min(max(1, limit), 500)

        mat_stmt = (
            select(MaterialMaster, UnitOfMeasure.code.label("uom_code"))
            .join(UnitOfMeasure, UnitOfMeasure.id == MaterialMaster.base_unit_of_measure_id)
            .where(
                MaterialMaster.is_active.is_(True),
                MaterialMaster.stock_management_enabled.is_(True),
                MaterialMaster.procurement_type.in_((ProcurementType.PURCHASE, ProcurementType.BOTH)),
            )
        )
        if q and q.strip():
            term = f"%{q.strip().lower()}%"
            mat_stmt = mat_stmt.where(
                or_(
                    func.lower(MaterialMaster.material_number).like(term),
                    func.lower(MaterialMaster.name).like(term),
                    func.lower(func.coalesce(MaterialMaster.short_name, "")).like(term),
                ),
            )
        mat_stmt = mat_stmt.order_by(MaterialMaster.material_number)
        mat_res = await self._session.execute(mat_stmt)
        material_rows = list(mat_res.all())
        materials_tracked = len(material_rows)
        if not material_rows:
            return self._empty_response(warehouse_id, materials_tracked)

        mat_ids = [m[0].id for m in material_rows]

        bal_stmt = select(
            StockBalance.material_id,
            func.coalesce(
                func.sum(StockBalance.on_hand_quantity - StockBalance.reserved_quantity),
                0,
            ).label("avail"),
        ).where(StockBalance.material_id.in_(mat_ids))
        if warehouse_id is not None:
            bal_stmt = bal_stmt.where(StockBalance.warehouse_id == warehouse_id)
        bal_stmt = bal_stmt.group_by(StockBalance.material_id)
        bal_res = await self._session.execute(bal_stmt)
        avail_by_mat: dict[uuid.UUID, Decimal] = {r[0]: _d(r[1]) for r in bal_res.all()}

        po_stmt = (
            select(
                PurchaseOrderLine.material_id,
                func.coalesce(
                    func.sum(PurchaseOrderLine.ordered_quantity - PurchaseOrderLine.received_quantity),
                    0,
                ).label("oo"),
            )
            .join(PurchaseOrderHeader, PurchaseOrderLine.header_id == PurchaseOrderHeader.id)
            .where(
                PurchaseOrderLine.material_id.in_(mat_ids),
                PurchaseOrderHeader.status.in_(("open", "partial")),
            )
        )
        if warehouse_id is not None:
            po_stmt = po_stmt.where(PurchaseOrderHeader.warehouse_id == warehouse_id)
        po_stmt = po_stmt.group_by(PurchaseOrderLine.material_id)
        po_res = await self._session.execute(po_stmt)
        on_order_by_mat: dict[uuid.UUID, Decimal] = {r[0]: _d(r[1]) for r in po_res.all()}

        po_sum_sq = (
            select(
                PurchaseOrderLine.purchase_requisition_line_id.label("pr_line_id"),
                func.coalesce(func.sum(PurchaseOrderLine.ordered_quantity), 0).label("ord_sum"),
            )
            .where(
                PurchaseOrderLine.purchase_requisition_line_id.isnot(None),
            )
            .group_by(PurchaseOrderLine.purchase_requisition_line_id)
        ).subquery()

        pr_stmt = (
            select(
                PurchaseRequisitionLine.material_id,
                func.coalesce(
                    func.sum(
                        func.greatest(
                            0,
                            PurchaseRequisitionLine.quantity
                            - func.coalesce(po_sum_sq.c.ord_sum, 0),
                        ),
                    ),
                    0,
                ).label("pipe"),
            )
            .select_from(PurchaseRequisitionLine)
            .join(
                PurchaseRequisitionHeader,
                PurchaseRequisitionLine.header_id == PurchaseRequisitionHeader.id,
            )
            .outerjoin(po_sum_sq, po_sum_sq.c.pr_line_id == PurchaseRequisitionLine.id)
            .where(
                PurchaseRequisitionLine.material_id.in_(mat_ids),
                PurchaseRequisitionHeader.status == PR_STATUS_APPROVED,
            )
        )
        if warehouse_id is not None:
            pr_stmt = pr_stmt.where(PurchaseRequisitionHeader.warehouse_id == warehouse_id)
        pr_stmt = pr_stmt.group_by(PurchaseRequisitionLine.material_id)
        pr_res = await self._session.execute(pr_stmt)
        pipe_by_mat: dict[uuid.UUID, Decimal] = {r[0]: _d(r[1]) for r in pr_res.all()}

        items_raw: list[dict] = []
        for mat, uom_code in material_rows:
            mid = mat.id
            avail = avail_by_mat.get(mid, Decimal("0"))
            on_order = on_order_by_mat.get(mid, Decimal("0"))
            pipe = pipe_by_mat.get(mid, Decimal("0"))
            projected = avail + on_order + pipe

            min_s = _d(mat.min_stock_level)
            max_s = _d(mat.max_stock_level)
            crit_s = _d(mat.critical_stock_level)
            reorder = mat.reorder_quantity
            rq = _d(reorder) if reorder is not None else None

            severity = "ok"
            if crit_s > 0 and projected < crit_s:
                severity = "critical"
            elif min_s > 0 and projected < min_s:
                severity = "warning"

            suggested = Decimal("0")
            if min_s > 0 and projected < min_s:
                if max_s > 0:
                    suggested = max_s - projected
                else:
                    suggested = min_s - projected
                if rq is not None and rq > 0:
                    suggested = max(suggested, rq)
            elif crit_s > 0 and projected < crit_s and min_s <= 0:
                target = crit_s
                if max_s > 0:
                    target = max_s
                suggested = max(Decimal("0"), target - projected)
                if rq is not None and rq > 0:
                    suggested = max(suggested, rq)

            if suggested < 0:
                suggested = Decimal("0")

            shortage = Decimal("0")
            if min_s > 0:
                shortage = max(Decimal("0"), min_s - projected)
            elif crit_s > 0 and projected < crit_s:
                shortage = max(Decimal("0"), crit_s - projected)

            ref_price = mat.average_purchase_unit_price
            if ref_price is None or _d(ref_price) <= 0:
                ref_price = mat.last_purchase_unit_price
            if ref_price is None or _d(ref_price) <= 0:
                ref_price = mat.purchase_price
            ref_p = _d(ref_price)
            est_line = (suggested * ref_p).quantize(Decimal("0.01"))

            items_raw.append(
                {
                    "material": mat,
                    "unit_code": uom_code,
                    "available_quantity": avail,
                    "on_order_quantity": on_order,
                    "pipeline_requisition_quantity": pipe,
                    "projected_quantity": projected,
                    "shortage_to_target": shortage,
                    "suggested_purchase_quantity": suggested,
                    "severity": severity,
                    "reference_unit_price": ref_p,
                    "estimated_line_value_try": est_line,
                },
            )

        sev_rank = {"critical": 0, "warning": 1, "ok": 2}
        items_raw.sort(
            key=lambda x: (
                sev_rank.get(x["severity"], 9),
                x["material"].material_number,
            ),
        )

        below_critical = sum(1 for x in items_raw if x["severity"] == "critical")
        below_min = sum(1 for x in items_raw if x["severity"] == "warning")
        with_sug = sum(1 for x in items_raw if x["suggested_purchase_quantity"] > 0)
        sug_total = sum((x["suggested_purchase_quantity"] for x in items_raw), Decimal("0"))
        est_total = sum((x["estimated_line_value_try"] for x in items_raw), Decimal("0"))

        if only_shortage:
            items_raw = [
                x
                for x in items_raw
                if x["severity"] != "ok" or x["suggested_purchase_quantity"] > 0
            ]

        total_count = len(items_raw)
        page = items_raw[skip : skip + limit]

        kpi = {
            "materials_tracked": materials_tracked,
            "below_critical": below_critical,
            "below_minimum": below_min,
            "with_purchase_suggestion": with_sug,
            "suggested_quantity_total": sug_total,
            "estimated_value_try": est_total.quantize(Decimal("0.01")),
        }

        items = []
        for x in page:
            m = x["material"]
            items.append(
                {
                    "material_id": m.id,
                    "material_number": m.material_number,
                    "material_name": m.name,
                    "unit_code": x["unit_code"],
                    "min_stock_level": _d(m.min_stock_level),
                    "max_stock_level": _d(m.max_stock_level),
                    "critical_stock_level": _d(m.critical_stock_level),
                    "reorder_quantity": _d(m.reorder_quantity) if m.reorder_quantity is not None else None,
                    "lead_time_days": m.lead_time_days,
                    "available_quantity": x["available_quantity"],
                    "on_order_quantity": x["on_order_quantity"],
                    "pipeline_requisition_quantity": x["pipeline_requisition_quantity"],
                    "projected_quantity": x["projected_quantity"],
                    "shortage_to_target": x["shortage_to_target"],
                    "suggested_purchase_quantity": x["suggested_purchase_quantity"],
                    "severity": x["severity"],
                    "reference_unit_price": x["reference_unit_price"],
                    "estimated_line_value_try": x["estimated_line_value_try"],
                },
            )

        return {
            "kpi": kpi,
            "items": items,
            "total_count": total_count,
            "warehouse_id": warehouse_id,
        }

    def _empty_response(self, warehouse_id: uuid.UUID | None, materials_tracked: int) -> dict:
        z = Decimal("0")
        return {
            "kpi": {
                "materials_tracked": materials_tracked,
                "below_critical": 0,
                "below_minimum": 0,
                "with_purchase_suggestion": 0,
                "suggested_quantity_total": z,
                "estimated_value_try": z,
            },
            "items": [],
            "total_count": 0,
            "warehouse_id": warehouse_id,
        }
