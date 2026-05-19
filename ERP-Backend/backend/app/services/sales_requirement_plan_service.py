"""Satış siparişi için ihtiyaç planını hesaplar, saklar ve onayında SAT / üretim tetikler."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ERPException
from app.core.inventory_constants import ProcurementType
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.material_supplier import MaterialSupplier
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.models.sales.sales_requirement_plan_header import SalesRequirementPlanHeader
from app.models.sales.sales_requirement_plan_line import SalesRequirementPlanLine
from app.repositories.bom_header_repository import BomHeaderRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.procurement import PurchaseRequisitionCreate, PurchaseRequisitionLineCreate
from app.schemas.sales_requirement_plan import (
    SalesRequirementPlanApproveResponse,
    SalesRequirementPlanDetailResponse,
    SalesRequirementPlanLineResponse,
    SalesRequirementPlanLinesPatch,
)
from app.services.production_service import ProductionService
from app.services.purchase_requisition_service import PurchaseRequisitionService
from app.services.stock_service import StockService

PLAN_BUCKET_PURCHASE = "PURCHASE"
PLAN_BUCKET_PRODUCTION = "PRODUCTION"
PLAN_STATUS_DRAFT = "DRAFT"
PLAN_STATUS_APPROVED = "APPROVED"

MergeKey = tuple[uuid.UUID, uuid.UUID, str]


def _money_decimal(val: Decimal | float | int | None) -> Decimal:
    try:
        if val is None:
            return Decimal("0")
        if isinstance(val, Decimal):
            return val
        return Decimal(str(val))
    except Exception:  # noqa: BLE001
        return Decimal("0")


def _q4(q: Decimal) -> Decimal:
    return q.quantize(Decimal("0.0001"))


def suggested_purchase_quantity(requirement_qty: Decimal, min_order_qty: Decimal | None) -> Decimal:
    base = requirement_qty if requirement_qty > Decimal("0") else Decimal("0")
    moq = min_order_qty or Decimal("0")
    if moq <= Decimal("0"):
        return _q4(base)
    return _q4(max(base, moq))


class SalesRequirementPlanService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._stock = StockService(session, tenant_id=tenant_id)
        self._bom_headers = BomHeaderRepository(session)
        self._wh_repo = WarehouseRepository(session)

    async def _load_order_with_lines(self, sales_order_id: uuid.UUID) -> SalesOrderHeader:
        stmt_o = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == sales_order_id)
            .options(selectinload(SalesOrderHeader.lines))
        )
        hdr = (await self._session.execute(stmt_o)).scalar_one_or_none()
        if not hdr:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        return hdr

    async def _resolve_warehouse(self, hdr: SalesOrderHeader) -> tuple[uuid.UUID, uuid.UUID]:
        wh_id = hdr.warehouse_id or await self._stock.get_default_warehouse_id()
        wh = await self._wh_repo.get_by_id(wh_id)
        if not wh:
            raise ERPException(status_code=400, detail="Sipariş deposu çözümlenemedi.")
        if not wh.is_active:
            raise ERPException(status_code=400, detail="Pasif deposa bağlı siparişlerde plan çalıştırılamaz.")
        return wh_id, wh.branch_id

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

    def _pick_stock_uom(self, mat: MaterialMaster) -> uuid.UUID:
        return mat.stock_unit_of_measure_id or mat.base_unit_of_measure_id

    async def _ensure_header(self, sales_order_id: uuid.UUID, wh_id: uuid.UUID) -> SalesRequirementPlanHeader:
        stmt_h = (
            select(SalesRequirementPlanHeader).where(SalesRequirementPlanHeader.sales_order_id == sales_order_id)
        )
        plan = (await self._session.execute(stmt_h)).scalar_one_or_none()
        if plan is None:
            plan = SalesRequirementPlanHeader(
                sales_order_id=sales_order_id,
                status=PLAN_STATUS_DRAFT,
                warehouse_id=wh_id,
                procurement_requisition_ids=[],
            )
            self._session.add(plan)
            await self._session.flush()
        return plan

    async def rebuild_draft_plan(self, sales_order_id: uuid.UUID, *, force_reload_approved: bool = False) -> SalesRequirementPlanHeader:
        hdr = await self._load_order_with_lines(sales_order_id)
        if (hdr.order_kind or "").strip().upper() == "RETURN":
            raise ERPException(status_code=400, detail="İade siparişleri için plan desteklenmiyor.")

        wh_id, _br = await self._resolve_warehouse(hdr)
        plan = await self._ensure_header(sales_order_id, wh_id)

        if plan.status == PLAN_STATUS_APPROVED and not force_reload_approved:
            plan.warehouse_id = wh_id
            await self._session.refresh(plan, attribute_names=["lines"])
            return plan

        plan.warehouse_id = wh_id
        plan.procurement_requisition_ids = []
        plan.approved_at = None
        plan.approved_by = None
        await self._session.execute(delete(SalesRequirementPlanLine).where(SalesRequirementPlanLine.header_id == plan.id))
        await self._populate_lines(hdr=hdr, plan=plan, wh_id=wh_id)
        plan.status = PLAN_STATUS_DRAFT
        await self._session.flush()
        await self._session.refresh(plan, attribute_names=["lines"])
        return plan

    async def _populate_lines(self, *, hdr: SalesOrderHeader, plan: SalesRequirementPlanHeader, wh_id: uuid.UUID) -> None:
        line_stmt = (
            select(SalesOrderLine)
            .where(SalesOrderLine.header_id == hdr.id, SalesOrderLine.line_kind == "NORMAL")
            .order_by(SalesOrderLine.line_no.asc())
        )
        rows = list((await self._session.execute(line_stmt)).scalars().all())

        merged: dict[MergeKey, dict[str, Any]] = {}

        def merge_row(
            so_line_id: uuid.UUID,
            line_no_val: int,
            material_id: uuid.UUID,
            bucket: str,
            *,
            order_qty: Decimal,
            on_hand: Decimal,
            requirement_qty: Decimal,
            min_order_qty: Decimal | None,
            supplier_id: uuid.UUID | None,
        ) -> None:
            key = (so_line_id, material_id, bucket)
            rq = _q4(requirement_qty)
            if rq <= Decimal("0"):
                return
            oq = _q4(order_qty)
            oh = _q4(on_hand)
            mq_vals: list[Decimal] = []
            if min_order_qty is not None and min_order_qty > Decimal("0"):
                mq_vals.append(min_order_qty)

            if key not in merged:
                merged[key] = {
                    "line_no": line_no_val,
                    "order_qty": oq,
                    "on_hand": oh,
                    "requirement_qty": rq,
                    "moq_parts": mq_vals,
                    "supplier_id": supplier_id,
                }
                return

            ent = merged[key]
            ent["order_qty"] = _q4(ent["order_qty"] + oq)
            ent["requirement_qty"] = _q4(ent["requirement_qty"] + rq)
            ent["on_hand"] = oh
            ent["line_no"] = line_no_val
            if mq_vals:
                ent["moq_parts"].extend(mq_vals)
            if supplier_id and not ent["supplier_id"]:
                ent["supplier_id"] = supplier_id

        for line in rows:
            mat = await self._session.get(MaterialMaster, line.material_id)
            if not mat:
                continue
            open_qty = _q4(_money_decimal(line.quantity) - _money_decimal(line.delivered_quantity))
            if open_qty <= Decimal("0"):
                continue
            bal_fg = await self._stock.fetch_balance_entity(line.material_id, warehouse_id=wh_id)
            fg_on_hand = _q4(_money_decimal(bal_fg.on_hand_quantity) if bal_fg else Decimal("0"))
            # İhtiyaç planlamasında rezerv stok dikkate alınmaz: siparişin kendi
            # rezervasyonu fiziksel stoğu azaltmış gibi gösterilmemeli.
            fg_avail = fg_on_hand
            pref_supplier, pref_moq_fg = await self._preferred_supplier(mat.id)

            ptype = (mat.procurement_type or ProcurementType.NONE).strip().lower()

            needs_stock = bool(mat.stock_management_enabled)
            if needs_stock:
                need_fg = max(Decimal("0"), open_qty - fg_avail)
                snap_on_hand = fg_avail
            else:
                need_fg = open_qty
                snap_on_hand = Decimal("0")

            if ptype == ProcurementType.PURCHASE:
                merge_row(
                    line.id,
                    line.line_no,
                    mat.id,
                    PLAN_BUCKET_PURCHASE,
                    order_qty=open_qty,
                    on_hand=snap_on_hand,
                    requirement_qty=need_fg,
                    min_order_qty=pref_moq_fg,
                    supplier_id=pref_supplier,
                )
                continue

            if ptype == ProcurementType.PRODUCTION:
                merge_row(
                    line.id,
                    line.line_no,
                    mat.id,
                    PLAN_BUCKET_PRODUCTION,
                    order_qty=open_qty,
                    on_hand=snap_on_hand,
                    requirement_qty=open_qty,
                    min_order_qty=None,
                    supplier_id=None,
                )
                continue

            if ptype == ProcurementType.BOTH:
                bom_hdr = await self._bom_headers.get_active_for_material(line.material_id)
                bucket = PLAN_BUCKET_PRODUCTION if bom_hdr else PLAN_BUCKET_PURCHASE
                merge_row(
                    line.id,
                    line.line_no,
                    mat.id,
                    bucket,
                    order_qty=open_qty,
                    on_hand=snap_on_hand,
                    requirement_qty=open_qty if bucket == PLAN_BUCKET_PRODUCTION else need_fg,
                    min_order_qty=pref_moq_fg if bucket == PLAN_BUCKET_PURCHASE else None,
                    supplier_id=pref_supplier if bucket == PLAN_BUCKET_PURCHASE else None,
                )
                continue

        for key, ent in merged.items():
            req = ent["requirement_qty"]
            if req <= Decimal("0"):
                continue
            _, material_id, bucket = key
            moq_parts: list = ent["moq_parts"] or []
            effective_moq = max(moq_parts) if moq_parts else None

            sug: Decimal | None = None
            pub_qty: Decimal | None = None
            if bucket == PLAN_BUCKET_PURCHASE:
                sug = suggested_purchase_quantity(req, effective_moq)
                pub_qty = sug
            ln = SalesRequirementPlanLine(
                header_id=plan.id,
                bucket=bucket,
                sales_order_line_id=key[0],
                material_id=material_id,
                order_qty_snapshot=ent["order_qty"],
                on_hand_qty=ent["on_hand"],
                requirement_qty=req,
                min_order_qty=effective_moq,
                suggested_qty=sug,
                purchase_qty=pub_qty,
                supplier_partner_id=ent["supplier_id"],
            )
            self._session.add(ln)

    async def _serialize_plan(self, hdr: SalesOrderHeader, plan: SalesRequirementPlanHeader) -> SalesRequirementPlanDetailResponse:
        lines_sorted = sorted(
            plan.lines or [],
            key=lambda x: (x.bucket != PLAN_BUCKET_PURCHASE, str(x.sales_order_line_id), str(x.material_id)),
        )

        mats: dict[uuid.UUID, MaterialMaster] = {}
        if lines_sorted:
            ids = list({ln.material_id for ln in lines_sorted})
            stmt_m = select(MaterialMaster).where(MaterialMaster.id.in_(ids))
            found = list((await self._session.execute(stmt_m)).scalars().all())
            mats = {m.id: m for m in found}

        so_ln_map: dict[uuid.UUID, int] = {ol.id: ol.line_no for ol in (hdr.lines or [])}

        def line_to_resp(ln: SalesRequirementPlanLine) -> SalesRequirementPlanLineResponse:
            mm = mats.get(ln.material_id)
            return SalesRequirementPlanLineResponse(
                id=ln.id,
                bucket=ln.bucket,  # type: ignore[arg-type]
                sales_order_line_id=ln.sales_order_line_id,
                material_id=ln.material_id,
                material_number=mm.material_number if mm else None,
                material_name=mm.name if mm else None,
                order_qty_snapshot=ln.order_qty_snapshot,
                on_hand_qty=ln.on_hand_qty,
                requirement_qty=ln.requirement_qty,
                min_order_qty=ln.min_order_qty,
                suggested_qty=ln.suggested_qty,
                purchase_qty=ln.purchase_qty,
                supplier_partner_id=ln.supplier_partner_id,
                sales_order_line_no=so_ln_map.get(ln.sales_order_line_id),
            )

        out_p: list[SalesRequirementPlanLineResponse] = []
        out_o: list[SalesRequirementPlanLineResponse] = []
        for ln in lines_sorted:
            if ln.bucket == PLAN_BUCKET_PURCHASE:
                out_p.append(line_to_resp(ln))
            else:
                out_o.append(line_to_resp(ln))

        pr_ids_raw = plan.procurement_requisition_ids or []
        pr_ids: list[str] = [str(x) for x in pr_ids_raw] if isinstance(pr_ids_raw, list) else []

        return SalesRequirementPlanDetailResponse(
            header_id=plan.id,
            sales_order_id=hdr.id,
            status=(plan.status or "").strip(),
            warehouse_id=plan.warehouse_id,
            procurement_requisition_ids=pr_ids,
            lines_purchase=out_p,
            lines_production=out_o,
        )

    async def detail(self, sales_order_id: uuid.UUID, *, refresh: bool = False) -> SalesRequirementPlanDetailResponse:
        hdr = await self._load_order_with_lines(sales_order_id)
        if (hdr.order_kind or "").strip().upper() == "RETURN":
            raise ERPException(status_code=400, detail="İade siparişleri için plan desteklenmiyor.")

        stmt = select(SalesRequirementPlanHeader).where(SalesRequirementPlanHeader.sales_order_id == sales_order_id)
        plan = (await self._session.execute(stmt)).scalar_one_or_none()

        if plan is None or (refresh and plan.status == PLAN_STATUS_DRAFT):
            plan = await self.rebuild_draft_plan(sales_order_id)
            hdr = await self._load_order_with_lines(sales_order_id)

        elif plan.status == PLAN_STATUS_APPROVED:
            await self._session.refresh(plan, attribute_names=["lines"])

        else:
            # Taslak korunur; sipariş deposu özeti güncellenir.
            wh_id, _br = await self._resolve_warehouse(hdr)
            plan.warehouse_id = wh_id
            await self._session.refresh(plan, attribute_names=["lines"])
            await self._session.flush()

        return await self._serialize_plan(hdr, plan)

    async def patch_lines(self, sales_order_id: uuid.UUID, body: SalesRequirementPlanLinesPatch) -> SalesRequirementPlanDetailResponse:
        hdr = await self._load_order_with_lines(sales_order_id)
        stmt = select(SalesRequirementPlanHeader).where(SalesRequirementPlanHeader.sales_order_id == sales_order_id)
        plan = (await self._session.execute(stmt)).scalar_one_or_none()
        if plan is None:
            raise ERPException(status_code=404, detail="Plan bulunamadı.")
        if plan.status != PLAN_STATUS_DRAFT:
            raise ERPException(status_code=409, detail="Yalnızca taslak plan güncellenir.")

        for it in body.lines:
            ln = await self._session.get(SalesRequirementPlanLine, it.line_id)
            if not ln or ln.header_id != plan.id:
                raise ERPException(status_code=404, detail="Plan satırı bulunamadı.")
            if ln.bucket != PLAN_BUCKET_PURCHASE:
                raise ERPException(status_code=400, detail="Yalnızca satın alma satırı güncellenir.")
            qty = _q4(it.purchase_qty)
            if qty <= Decimal("0"):
                raise ERPException(status_code=400, detail="Sipariş miktarı pozitif olmalıdır.")
            ln.purchase_qty = qty

        await self._session.flush()
        await self._session.refresh(plan, attribute_names=["lines"])
        return await self._serialize_plan(hdr, plan)

    async def approve(self, sales_order_id: uuid.UUID, *, user_id: uuid.UUID | None) -> SalesRequirementPlanApproveResponse:
        hdr = await self._load_order_with_lines(sales_order_id)
        if (hdr.order_kind or "").strip().upper() == "RETURN":
            raise ERPException(status_code=400, detail="İade siparişleri için plan onayı desteklenmiyor.")

        stmt_ph = select(SalesRequirementPlanHeader).where(SalesRequirementPlanHeader.sales_order_id == sales_order_id)
        plan = (await self._session.execute(stmt_ph)).scalar_one_or_none()
        if plan is None:
            plan = await self.rebuild_draft_plan(sales_order_id)
        await self._session.refresh(plan, attribute_names=["lines"])

        if plan.status == PLAN_STATUS_APPROVED:
            pr_existing: list[str] = []
            raw = plan.procurement_requisition_ids or []
            if isinstance(raw, list):
                pr_existing = [str(x).strip() for x in raw if str(x).strip()]
            await self._session.refresh(plan, attribute_names=["lines"])
            prod_already = ProductionService(self._session, tenant_id=self._tenant_id)
            pf_gap_early = await prod_already.ensure_orders_for_sales_requirement_production_lines(
                hdr,
                list(plan.lines or []),
                user_id=user_id,
            )
            await prod_already.assert_requirement_production_quantities_met(
                hdr,
                list(plan.lines or []),
                extra_skipped=pf_gap_early.skipped_lines,
            )
            return SalesRequirementPlanApproveResponse(
                header_id=plan.id,
                status=plan.status,
                procurement_requisition_ids=pr_existing,
                production_plan_created_ids=[str(x) for x in pf_gap_early.created_order_ids],
            )

        wh_id_plan, branch_id = await self._resolve_warehouse(hdr)

        aggregated: defaultdict[uuid.UUID, dict[str, Any]] = defaultdict(
            lambda: {"qty": Decimal("0"), "supplier_id": None, "uom_id": None, "sales_line_id": None},
        )
        for ln in sorted(plan.lines or [], key=lambda x: str(x.material_id)):
            if ln.bucket != PLAN_BUCKET_PURCHASE:
                continue
            if _q4(ln.requirement_qty) <= Decimal("0"):
                continue
            eff_qty = ln.purchase_qty if ln.purchase_qty is not None else (ln.suggested_qty or Decimal("0"))
            eff_qty = _q4(eff_qty)
            if eff_qty <= Decimal("0"):
                continue
            ent = aggregated[ln.material_id]
            ent["qty"] = _q4(ent["qty"] + eff_qty)
            if ent["supplier_id"] is None and ln.supplier_partner_id is not None:
                ent["supplier_id"] = ln.supplier_partner_id
            ent["sales_line_id"] = ent["sales_line_id"] or ln.sales_order_line_id

        pr_svc = PurchaseRequisitionService(self._session)

        rd = hdr.order_date or date.today()

        created_pr_ids: list[uuid.UUID] = []

        async def consume_material(mid: uuid.UUID, ent_agg: dict[str, Any]) -> None:
            qty = _q4(ent_agg["qty"])
            if qty <= Decimal("0"):
                return
            mat = await self._session.get(MaterialMaster, mid)
            if not mat:
                raise ERPException(status_code=400, detail="Plan satırında geçersiz malzeme.")
            uid = ent_agg["uom_id"] or self._pick_stock_uom(mat)

            dn = (hdr.document_no or "").strip()
            note_core = ", ".join(
                filter(
                    None,
                    (
                        (f"Müşteri sipariş {dn}") if dn else None,
                        f"İhtiyaç planı {plan.id}",
                    ),
                ),
            )

            line_create = PurchaseRequisitionLineCreate(
                material_id=mid,
                unit_of_measure_id=uid,
                quantity=qty,
                unit_price=None,
                warehouse_id=wh_id_plan,
                sales_order_header_id=hdr.id,
                sales_order_line_id=ent_agg.get("sales_line_id"),
                supplier_partner_id=ent_agg.get("supplier_id"),
            )
            cre_body = PurchaseRequisitionCreate(
                request_date=rd,
                notes=note_core,
                branch_id=branch_id,
                warehouse_id=wh_id_plan,
                partner_id=None,
                lines=[line_create],
            )
            pr_h = await pr_svc.create_draft(cre_body, user_id=user_id)
            await pr_svc.submit(pr_h.id)
            created_pr_ids.append(pr_h.id)

        for mid, agg_ent in aggregated.items():
            if agg_ent["qty"] <= Decimal("0"):
                continue
            mm = await self._session.get(MaterialMaster, mid)
            agg_ent.setdefault("uom_id", None)
            if agg_ent["uom_id"] is None and mm is not None:
                agg_ent["uom_id"] = self._pick_stock_uom(mm)
            await consume_material(mid, agg_ent)

        prod = ProductionService(self._session, tenant_id=self._tenant_id)
        pf = await prod.plan_from_sales_order(sales_order_id, user_id=user_id)
        pf_gap = await prod.ensure_orders_for_sales_requirement_production_lines(
            hdr,
            list(plan.lines or []),
            user_id=user_id,
        )
        merged_pf_ids = list(dict.fromkeys([*pf.created_order_ids, *pf_gap.created_order_ids]))
        all_pf_skipped = [*pf.skipped_lines, *pf_gap.skipped_lines]
        await prod.assert_requirement_production_quantities_met(
            hdr,
            list(plan.lines or []),
            extra_skipped=all_pf_skipped,
        )

        plan.status = PLAN_STATUS_APPROVED
        plan.procurement_requisition_ids = [str(x) for x in created_pr_ids]
        plan.approved_at = datetime.now(UTC)
        plan.approved_by = user_id
        await self._session.flush()

        return SalesRequirementPlanApproveResponse(
            header_id=plan.id,
            status=plan.status,
            procurement_requisition_ids=[str(x) for x in created_pr_ids],
            production_plan_created_ids=[str(x) for x in merged_pf_ids],
        )
