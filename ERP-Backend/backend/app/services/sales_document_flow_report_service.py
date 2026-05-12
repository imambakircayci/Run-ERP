"""Satış — belge akış raporu (sipariş kalemi × teslim / fatura / iade faturaları)."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_order_header import SalesOrderHeader
from app.repositories.sales_order_repository import SalesOrderRepository
from app.schemas.sales import (
    DocumentFlowReportHeaderDocCounts,
    DocumentFlowReportHeaderTotals,
    DocumentFlowReportLine,
    DocumentFlowReportQtyRef,
    DocumentFlowReportOrderHeader,
    DocumentFlowReportPageSummary,
    FlowReportStatusLiteral,
    SalesDocumentFlowReportResponse,
)


def _d(val: object) -> Decimal:
    try:
        return Decimal(str(val or 0))
    except Exception:
        return Decimal("0")


DISPLAY_LINE_KINDS = frozenset({"NORMAL", "PACKAGE_ROOT", "PACKAGE_COMPONENT"})
EPS = Decimal("0.0001")


def _doc_status_allowed(status_raw: object, *, include_drafts: bool) -> bool:
    s = str(status_raw or "").strip().upper()
    if include_drafts:
        return s in ("DRAFT", "POSTING", "POSTED")
    return s == "POSTED"


def _compute_flow_status(
    *,
    order_qty: Decimal,
    delivered: Decimal,
    invoiced: Decimal,
    credited: Decimal,
    open_del: Decimal,
    open_inv: Decimal,
    order_cancelled: bool,
    header_has_overage: bool,
) -> FlowReportStatusLiteral:
    if order_cancelled:
        return "open"
    if header_has_overage:
        return "overage"
    if credited > EPS:
        return "has_return"
    if open_del > EPS or open_inv > EPS:
        if delivered > EPS or invoiced > EPS:
            return "partial"
        return "open"
    if order_qty <= EPS:
        return "open"
    if delivered + EPS >= order_qty and invoiced + EPS >= order_qty:
        return "completed"
    if delivered > EPS or invoiced > EPS:
        return "partial"
    return "open"


class SalesDocumentFlowReportService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._order_repo = SalesOrderRepository(session)

    async def _load_credit_notes(
        self,
        source_invoice_ids: list[uuid.UUID],
        *,
        include_drafts: bool,
    ) -> list[SalesInvoiceHeader]:
        if not source_invoice_ids:
            return []
        uniq = list({*source_invoice_ids})
        stmt = (
            select(SalesInvoiceHeader)
            .where(
                SalesInvoiceHeader.source_invoice_id.in_(uniq),
                SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
            )
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        if not include_drafts:
            stmt = stmt.where(SalesInvoiceHeader.status == "POSTED")
        r = await self._session.execute(stmt)
        return list(r.scalars().unique().all())

    def _delivery_by_id_map(self, header: SalesOrderHeader) -> dict[uuid.UUID, SalesDeliveryHeader]:
        return {d.id: d for d in header.deliveries or []}

    def _invoice_by_id_map(self, header: SalesOrderHeader) -> dict[uuid.UUID, SalesInvoiceHeader]:
        return {inv.id: inv for inv in header.invoices or []}

    def _build_order_payload(
        self,
        header: SalesOrderHeader,
        cn_by_source: dict[uuid.UUID, list[SalesInvoiceHeader]],
        *,
        include_drafts: bool,
    ) -> DocumentFlowReportOrderHeader:
        delivery_by_id = self._delivery_by_id_map(header)
        invoice_by_id = self._invoice_by_id_map(header)

        delivery_acc: defaultdict[tuple[uuid.UUID, uuid.UUID], Decimal] = defaultdict(lambda: Decimal("0"))
        invoice_acc: defaultdict[tuple[uuid.UUID, uuid.UUID], Decimal] = defaultdict(lambda: Decimal("0"))
        std_inv_line_to_sol: dict[uuid.UUID, uuid.UUID] = {}

        for d in header.deliveries or []:
            if not _doc_status_allowed(d.status, include_drafts=include_drafts):
                continue
            for dl in d.lines or []:
                q = _d(dl.quantity)
                if q <= 0:
                    continue
                sol_id = dl.sales_order_line_id
                delivery_acc[(d.id, sol_id)] += q

        standard_invoice_ids: list[uuid.UUID] = []
        for inv in header.invoices or []:
            ik = str(inv.invoice_kind or "").strip().upper()
            if ik != "STANDARD":
                continue
            if not _doc_status_allowed(inv.status, include_drafts=include_drafts):
                continue
            standard_invoice_ids.append(inv.id)
            for il in inv.lines or []:
                if il.sales_order_line_id:
                    std_inv_line_to_sol[il.id] = il.sales_order_line_id

        return_acc: defaultdict[tuple[uuid.UUID, uuid.UUID], Decimal] = defaultdict(lambda: Decimal("0"))
        credit_headers_for_order: list[SalesInvoiceHeader] = []
        seen_cn: set[uuid.UUID] = set()

        for std_id in standard_invoice_ids:
            for cn in cn_by_source.get(std_id, []):
                if cn.id in seen_cn:
                    continue
                if not _doc_status_allowed(cn.status, include_drafts=include_drafts):
                    continue
                seen_cn.add(cn.id)
                credit_headers_for_order.append(cn)
                for cl in cn.lines or []:
                    src_ln = cl.source_invoice_line_id
                    if src_ln is None or src_ln not in std_inv_line_to_sol:
                        continue
                    sol_id = std_inv_line_to_sol[src_ln]
                    return_acc[(cn.id, sol_id)] += _d(cl.quantity)

        for inv in header.invoices or []:
            if str(inv.invoice_kind or "").strip().upper() != "STANDARD":
                continue
            if not _doc_status_allowed(inv.status, include_drafts=include_drafts):
                continue
            for il in inv.lines or []:
                if il.sales_order_line_id is None:
                    continue
                q = _d(il.quantity)
                if q <= 0:
                    continue
                invoice_acc[(inv.id, il.sales_order_line_id)] += q

        order_sol_ids = {ln.id for ln in header.lines or []}

        def delivery_refs_for_sol(sol_id: uuid.UUID) -> list[DocumentFlowReportQtyRef]:
            refs: dict[uuid.UUID, Decimal] = {}
            meta_by_id: dict[uuid.UUID, SalesDeliveryHeader] = {}
            for (hid, sid), q in delivery_acc.items():
                if sid != sol_id:
                    continue
                dhdr = delivery_by_id.get(hid)
                if dhdr is None:
                    continue
                refs[hid] = refs.get(hid, Decimal("0")) + q
                meta_by_id[hid] = dhdr
            out_lst: list[DocumentFlowReportQtyRef] = []
            for hid, q_tot in refs.items():
                dhdr = meta_by_id[hid]
                out_lst.append(
                    DocumentFlowReportQtyRef(
                        document_id=hid,
                        document_no=(dhdr.document_no or "").strip() or None,
                        document_date=dhdr.delivery_date,
                        quantity=q_tot,
                        status=(dhdr.status or "").strip().upper(),
                        invoice_kind=None,
                    ),
                )
            return sorted(out_lst, key=lambda x: (x.document_date or date.min, x.document_no or ""), reverse=True)

        def invoice_refs_for_sol(sol_id: uuid.UUID) -> list[DocumentFlowReportQtyRef]:
            refs_qty: dict[uuid.UUID, Decimal] = {}
            meta_inv: dict[uuid.UUID, SalesInvoiceHeader] = {}
            for (iid, sid), q in invoice_acc.items():
                if sid != sol_id:
                    continue
                inv = invoice_by_id.get(iid)
                if inv is None:
                    continue
                refs_qty[iid] = refs_qty.get(iid, Decimal("0")) + q
                meta_inv[iid] = inv

            inv_out: list[DocumentFlowReportQtyRef] = []
            for hid, q_tot in refs_qty.items():
                inv = meta_inv[hid]
                ik = str(inv.invoice_kind or "").strip().upper()
                inv_out.append(
                    DocumentFlowReportQtyRef(
                        document_id=hid,
                        document_no=(inv.document_no or "").strip() or None,
                        document_date=inv.invoice_date,
                        quantity=q_tot,
                        status=(inv.status or "").strip().upper(),
                        invoice_kind=ik or None,
                    ),
                )
            return sorted(inv_out, key=lambda x: (x.document_date or date.min, x.document_no or ""), reverse=True)

        cn_by_id = {cn.id: cn for cn in credit_headers_for_order}

        def return_refs_for_sol(sol_id: uuid.UUID) -> list[DocumentFlowReportQtyRef]:
            refs_ret: dict[uuid.UUID, Decimal] = {}
            meta_cn: dict[uuid.UUID, SalesInvoiceHeader] = {}
            for (hid, sid), q in return_acc.items():
                if sid != sol_id:
                    continue
                cn_hdr = cn_by_id.get(hid)
                if cn_hdr is None:
                    continue
                refs_ret[hid] = refs_ret.get(hid, Decimal("0")) + q
                meta_cn[hid] = cn_hdr

            ret_out: list[DocumentFlowReportQtyRef] = []
            for hid, q_tot in refs_ret.items():
                cn_hdr = meta_cn[hid]
                ret_out.append(
                    DocumentFlowReportQtyRef(
                        document_id=hid,
                        document_no=(cn_hdr.document_no or "").strip() or None,
                        document_date=cn_hdr.invoice_date,
                        quantity=q_tot,
                        status=(cn_hdr.status or "").strip().upper(),
                        invoice_kind="CREDIT_NOTE",
                    ),
                )
            return sorted(ret_out, key=lambda x: (x.document_date or date.min, x.document_no or ""), reverse=True)

        filtered_lines = sorted(
            [ln for ln in (header.lines or []) if ln.line_kind in DISPLAY_LINE_KINDS],
            key=lambda ln: ln.line_no,
        )

        line_models: list[DocumentFlowReportLine] = []
        header_line_overage = False

        for ln in filtered_lines:
            qty = max(_d(ln.quantity), Decimal("0"))
            del_db = max(_d(ln.delivered_quantity), Decimal("0"))
            inv_db = max(_d(ln.invoiced_quantity), Decimal("0"))

            dels = delivery_refs_for_sol(ln.id)
            invs = invoice_refs_for_sol(ln.id)
            rets = return_refs_for_sol(ln.id)
            credited = sum((_d(r.quantity) for r in rets), start=Decimal("0"))
            summed_del = sum((_d(r.quantity) for r in dels), start=Decimal("0"))
            summed_inv = sum((_d(r.quantity) for r in invs), start=Decimal("0"))

            line_has_ov = summed_del > qty + EPS or summed_inv > qty + EPS or credited > inv_db + EPS
            header_line_overage = header_line_overage or line_has_ov

            open_del = max(Decimal("0"), qty - del_db)
            open_inv = max(Decimal("0"), qty - inv_db)
            net_inv = max(Decimal("0"), inv_db - credited)

            line_models.append(
                DocumentFlowReportLine(
                    sales_order_line_id=ln.id,
                    line_no=int(ln.line_no),
                    line_kind=str(ln.line_kind or "").strip().upper(),
                    parent_line_id=ln.parent_line_id,
                    material_id=ln.material_id,
                    material_number_snapshot=ln.material_number_snapshot,
                    material_name_snapshot=ln.material_name_snapshot,
                    unit_of_measure_id=ln.unit_of_measure_id,
                    quantity=qty,
                    delivered_quantity=del_db,
                    invoiced_quantity=inv_db,
                    credited_quantity=credited,
                    open_delivery_quantity=open_del,
                    open_invoice_quantity=open_inv,
                    net_invoiced_quantity=net_inv,
                    delivery_documents=dels,
                    invoice_documents=invs,
                    return_documents=rets,
                    line_has_overage=line_has_ov,
                ),
            )

        tot_oq = sum((r.quantity for r in line_models), start=Decimal("0"))
        tot_d = sum((r.delivered_quantity for r in line_models), start=Decimal("0"))
        tot_i = sum((r.invoiced_quantity for r in line_models), start=Decimal("0"))
        tot_c = sum((r.credited_quantity for r in line_models), start=Decimal("0"))
        tot_od = sum((r.open_delivery_quantity for r in line_models), start=Decimal("0"))
        tot_oi = sum((r.open_invoice_quantity for r in line_models), start=Decimal("0"))
        net_h = sum((r.net_invoiced_quantity for r in line_models), start=Decimal("0"))

        del_doc_ids = {hid for hid, sid in delivery_acc if sid in order_sol_ids}
        inv_doc_ids = {
            hid
            for hid, sid in invoice_acc
            if sid in order_sol_ids
            and (invoice_by_id.get(hid) and str(invoice_by_id[hid].invoice_kind or "").strip().upper() == "STANDARD")
        }
        cn_doc_ids = {hid for hid, sid in return_acc if sid in order_sol_ids}

        order_cancelled = str(header.status or "").strip().upper() == "CANCELLED"

        hdr_has_ov_header = header_line_overage or bool(
            tot_d > tot_oq + EPS or tot_i > tot_oq + EPS or tot_c > tot_i + EPS,
        )

        policy = str(header.delivery_note_policy or "REQUIRED").strip().upper()
        delivery_pol = policy if policy in ("REQUIRED", "NOT_USED") else "REQUIRED"

        flow_st = _compute_flow_status(
            order_qty=tot_oq,
            delivered=tot_d,
            invoiced=tot_i,
            credited=tot_c,
            open_del=tot_od,
            open_inv=tot_oi,
            order_cancelled=order_cancelled,
            header_has_overage=hdr_has_ov_header,
        )

        totals = DocumentFlowReportHeaderTotals(
            order_quantity=tot_oq,
            delivered_quantity=tot_d,
            invoiced_quantity=tot_i,
            credited_quantity=tot_c,
            open_delivery_quantity=tot_od,
            open_invoice_quantity=tot_oi,
            net_invoiced_quantity=net_h,
        )

        counts = DocumentFlowReportHeaderDocCounts(
            deliveries=len(del_doc_ids),
            standard_invoices=len(inv_doc_ids),
            credit_notes=len(cn_doc_ids),
        )

        return DocumentFlowReportOrderHeader(
            id=header.id,
            partner_id=header.partner_id,
            order_date=header.order_date,
            due_date=header.due_date,
            document_no=(header.document_no or "").strip() or None,
            reference_no=(header.reference_no or "").strip() or None,
            status=(header.status or "").strip().upper() or "DRAFT",
            currency_code=(header.currency_code or "TRY").strip().upper(),
            order_kind=(header.order_kind or "NORMAL").strip().upper() or "NORMAL",
            delivery_note_policy=delivery_pol,
            quote_reference=(header.quote_reference or "").strip() or None,
            quote_date=header.quote_date,
            source_invoice_id=header.source_invoice_id,
            flow_status=flow_st,
            doc_counts=counts,
            totals=totals,
            header_has_overage=hdr_has_ov_header,
            lines=line_models,
        )

    def _summarize(self, rows: list[DocumentFlowReportOrderHeader]) -> DocumentFlowReportPageSummary:
        if not rows:
            return DocumentFlowReportPageSummary()
        tk = defaultdict(Decimal)
        completed = partial = open_ = 0
        for r in rows:
            tk["oq"] += r.totals.order_quantity
            tk["dq"] += r.totals.delivered_quantity
            tk["iq"] += r.totals.invoiced_quantity
            tk["cq"] += r.totals.credited_quantity
            tk["od"] += r.totals.open_delivery_quantity
            tk["oi"] += r.totals.open_invoice_quantity
            fs = r.flow_status
            if fs == "completed":
                completed += 1
            elif fs == "partial":
                partial += 1
            elif fs in ("open", "overage", "has_return"):
                open_ += 1

        return_tagged = sum(1 for r in rows if r.totals.credited_quantity > EPS)

        return DocumentFlowReportPageSummary(
            order_rows=len(rows),
            total_order_quantity=tk["oq"],
            total_delivered_quantity=tk["dq"],
            total_invoiced_quantity=tk["iq"],
            total_credited_quantity=tk["cq"],
            total_open_delivery_quantity=tk["od"],
            total_open_invoice_quantity=tk["oi"],
            completed_orders=completed,
            partial_orders=partial,
            open_orders=open_,
            return_tagged_orders=return_tagged,
        )

    async def list_document_flow_report(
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
        order_kind_scope: Literal["normal_only", "returns_only", "all"] = "normal_only",
        material_id: uuid.UUID | None = None,
        delivery_date_from: date | None = None,
        delivery_date_to: date | None = None,
        invoice_date_from: date | None = None,
        invoice_date_to: date | None = None,
        include_draft_documents: bool = False,
    ) -> SalesDocumentFlowReportResponse:
        orders = await self._order_repo.list_orders_for_document_flow_report(
            skip=skip,
            limit=limit,
            statuses=statuses,
            partner_id=partner_id,
            order_date_from=order_date_from,
            order_date_to=order_date_to,
            document_no=document_no,
            currency_code=currency_code,
            order_kind_scope=order_kind_scope,
            material_id=material_id,
            delivery_date_from=delivery_date_from,
            delivery_date_to=delivery_date_to,
            invoice_date_from=invoice_date_from,
            invoice_date_to=invoice_date_to,
        )

        standard_ids_all: list[uuid.UUID] = []
        include_drafts = include_draft_documents

        for h in orders:
            for inv in h.invoices or []:
                ik = str(inv.invoice_kind or "").strip().upper()
                if ik != "STANDARD":
                    continue
                if _doc_status_allowed(inv.status, include_drafts=include_drafts):
                    standard_ids_all.append(inv.id)

        credit_headers = await self._load_credit_notes(standard_ids_all, include_drafts=include_drafts)
        cn_by_source: dict[uuid.UUID, list[SalesInvoiceHeader]] = defaultdict(list)
        for cn in credit_headers:
            sid = cn.source_invoice_id
            if sid is not None:
                cn_by_source[sid].append(cn)

        items = [self._build_order_payload(h, cn_by_source, include_drafts=include_drafts) for h in orders]
        summary = self._summarize(items)

        return SalesDocumentFlowReportResponse(items=items, summary=summary)
