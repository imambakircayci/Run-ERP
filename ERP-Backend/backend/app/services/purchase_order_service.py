"""Satınalma siparişi (SAS) — taslak oluşturma ve listeleme; teslim mal kabul post ile güncellenir."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import extract, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.services.material_usage_guard import assert_material_usable, assert_uom_for_material
from app.services.partner_usage_guard import assert_partner_usable
from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.core.procurement_constants import (
    PO_STATUS_CANCELLED,
    PO_STATUS_CLOSED,
    PO_STATUS_OPEN,
    PO_STATUS_PARTIAL,
    PR_STATUS_APPROVED,
)
from app.models.finance.branch import Branch
from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.models.procurement.purchase_requisition_line import PurchaseRequisitionLine
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.repositories.purchase_order_repository import PurchaseOrderRepository
from app.repositories.purchase_requisition_repository import PurchaseRequisitionRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.procurement import PurchaseOrderCreate
from app.services.purchase_requisition_service import PurchaseRequisitionService


class PurchaseOrderService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._header_repo = PurchaseOrderRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._partner_repo = PartnerRepository(session)
        self._pr_repo = PurchaseRequisitionRepository(session)
        self._wh_repo = WarehouseRepository(session)

    async def create(
        self,
        data: PurchaseOrderCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseOrderHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir satır girilmelidir.")

        cur = (data.currency_code or "TRY").strip().upper()
        if len(cur) != 3 or not cur.isalpha():
            raise ERPException(status_code=400, detail="Para birimi üç harfli ISO kod olmalıdır (ör. TRY).")

        branch = await self._session.get(Branch, data.branch_id)
        if not branch:
            raise ERPException(status_code=400, detail="Şube bulunamadı.")
        if not branch.is_active:
            raise ERPException(status_code=400, detail="Şube aktif değil.")

        partner = await self._partner_repo.get_by_id(data.partner_id)
        if not partner:
            raise ERPException(status_code=400, detail="Cari kayıt bulunamadı.")
        # Tedarikçi rolü + satınalma bloğu + aktiflik (X-3): paylaşılan cari kapısı.
        assert_partner_usable(partner, "purchase")

        pr_header = None
        if data.purchase_requisition_id is not None:
            pr_header = await self._pr_repo.get_with_lines(data.purchase_requisition_id)
            if not pr_header:
                raise ERPException(status_code=400, detail="Bağlanan satın alma talebi bulunamadı.")
            if (pr_header.status or "").lower() != PR_STATUS_APPROVED:
                raise ERPException(
                    status_code=400,
                    detail="Yalnızca onaylanmış satın alma talepleri siparişe bağlanabilir.",
                )

        pr_line_by_id: dict[uuid.UUID, PurchaseRequisitionLine] = {}
        pr_header_by_line_id: dict[uuid.UUID, PurchaseRequisitionHeader] = {}
        if pr_header:
            pr_line_by_id = {ln.id: ln for ln in (pr_header.lines or [])}
            pr_header_by_line_id = {ln.id: pr_header for ln in (pr_header.lines or [])}

        for line_in in data.lines:
            plid = line_in.purchase_requisition_line_id
            if plid is not None:
                if plid not in pr_line_by_id:
                    stmt = (
                        select(PurchaseRequisitionLine, PurchaseRequisitionHeader)
                        .join(PurchaseRequisitionHeader, PurchaseRequisitionHeader.id == PurchaseRequisitionLine.header_id)
                        .where(PurchaseRequisitionLine.id == plid)
                    )
                    row = (await self._session.execute(stmt)).first()
                    if row is None:
                        raise ERPException(status_code=400, detail="Seçilen talep satırı bulunamadı.")
                    pr_line, pr_h = row
                    if (pr_h.status or "").lower() != PR_STATUS_APPROVED:
                        raise ERPException(
                            status_code=400,
                            detail="Yalnızca onaylanmış satın alma talepleri siparişe bağlanabilir.",
                        )
                    pr_line_by_id[plid] = pr_line
                    pr_header_by_line_id[plid] = pr_h

        # Sipariş şubesi talep (SAT) teslim şubesinden farklı olabilir; fiziksel teslim şubesi satır
        # teslimat deposu ve `wh_ln.branch_id == data.branch_id` ile sipariş şubesine bağlanır.
        # SAT başlığındaki partner_id = talep personeli; sipariş partner_id = tedarikçi (birbirine eşlenmez).

        doc_no = data.document_no.strip() if data.document_no else None
        ref_no = data.reference_no.strip() if data.reference_no else None
        if ref_no == "":
            ref_no = None
        if pr_header is not None and ref_no is None:
            await PurchaseRequisitionService(self._session).ensure_header_document_number(pr_header)
            dn = (pr_header.document_no or "").strip()
            if dn:
                ref_no = dn
            else:
                short = str(pr_header.id).replace("-", "")[:8].upper()
                ref_no = f"SAT-{short}"

        header = PurchaseOrderHeader(
            partner_id=data.partner_id,
            order_date=data.order_date,
            delivery_date=data.delivery_date,
            document_no=doc_no,
            reference_no=ref_no,
            purchase_requisition_id=data.purchase_requisition_id,
            branch_id=data.branch_id,
            status="open",
            currency_code=cur,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()

        for i, line_in in enumerate(data.lines, start=1):
            if line_in.ordered_quantity <= 0:
                raise ERPException(status_code=400, detail="Sipariş miktarı pozitif olmalıdır.")
            mat = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat:
                raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
            assert_material_usable(mat, "purchase", line_label=f"Satır {i}")
            if not await self._mat_repo.is_material_in_branch(mat, data.branch_id):
                raise ERPException(
                    status_code=400,
                    detail=f"Satır {i}: malzeme, seçilen sipariş şubesinde tanımlı değil.",
                )
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")
            assert_uom_for_material(mat, line_in.unit_of_measure_id, line_label=f"Satır {i}")

            pr_line_id = line_in.purchase_requisition_line_id
            if pr_line_id is not None:
                pr_line = pr_line_by_id[pr_line_id]
                if pr_line.material_id != line_in.material_id:
                    raise ERPException(status_code=400, detail="Sipariş satırı malzemesi talep satırı ile uyuşmuyor.")
                if pr_line.unit_of_measure_id != line_in.unit_of_measure_id:
                    raise ERPException(status_code=400, detail="Sipariş satırı birimi talep satırı ile uyuşmuyor.")
                if pr_line.warehouse_id is None:
                    raise ERPException(status_code=400, detail="Talep satırında teslimat deposu tanımlı değil.")
                # Sipariş satırı teslimat deposu talepten farklı olabilir; şube uyumu aşağıda doğrulanır.

            wh_ln = await self._wh_repo.get_by_id(line_in.warehouse_id)
            if not wh_ln:
                raise ERPException(status_code=400, detail=f"Satır {i}: teslimat deposu bulunamadı.")
            if not wh_ln.is_active:
                raise ERPException(status_code=400, detail=f"Satır {i}: teslimat deposu aktif değil.")
            if wh_ln.branch_id != data.branch_id:
                raise ERPException(
                    status_code=400,
                    detail=f"Satır {i}: teslimat deposu seçilen sipariş şubesine ait olmalıdır.",
                )

            up = line_in.unit_price
            line = PurchaseOrderLine(
                header_id=header.id,
                line_no=i,
                material_id=line_in.material_id,
                unit_of_measure_id=line_in.unit_of_measure_id,
                ordered_quantity=line_in.ordered_quantity,
                unit_price=up,
                received_quantity=Decimal("0"),
                purchase_requisition_line_id=pr_line_id,
                branch_id=data.branch_id,
                warehouse_id=line_in.warehouse_id,
            )
            self._session.add(line)

        await self._session.flush()

        if not header.document_no:
            year = int(header.order_date.year)
            prefix = f"SAS-{year}-"
            stmt = select(PurchaseOrderHeader.document_no).where(
                extract("year", PurchaseOrderHeader.order_date) == year,
                PurchaseOrderHeader.document_no.isnot(None),
                PurchaseOrderHeader.document_no.like(f"{prefix}%"),
            )
            res = await self._session.execute(stmt)
            next_n = max_numeric_suffix([d[0] for d in res.all()], prefix) + 1
            header.document_no = procurement_doc_number("SAS", year, next_n)
            await self._session.flush()

        out = await self._header_repo.get_with_lines(header.id)
        return out or header

    async def ensure_header_document_number(self, header: PurchaseOrderHeader) -> bool:
        """Boş belge no için ``SAS-YYYY-NNNNNN``; doluysa değişmez."""
        if (header.document_no or "").strip():
            return False
        y = int(header.order_date.year)
        prefix = f"SAS-{y}-"
        stmt = select(PurchaseOrderHeader.document_no).where(
            extract("year", PurchaseOrderHeader.order_date) == y,
            PurchaseOrderHeader.document_no.isnot(None),
            PurchaseOrderHeader.document_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        next_n = max_numeric_suffix([d[0] for d in res.all()], prefix) + 1
        header.document_no = procurement_doc_number("SAS", y, next_n)
        await self._session.flush()
        return True

    async def get(self, header_id: uuid.UUID) -> PurchaseOrderHeader | None:
        row = await self._header_repo.get_with_lines(header_id)
        if row is not None:
            await self.ensure_header_document_number(row)
        return row

    async def get_by_line_id(self, line_id: uuid.UUID) -> PurchaseOrderHeader | None:
        """Satın alma siparişi satırına göre başlık (liste limiti dışında kalan belgeler için)."""
        row = await self._header_repo.get_header_by_line_id(line_id)
        if row is not None:
            await self.ensure_header_document_number(row)
        return row

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        purchase_requisition_id: uuid.UUID | None = None,
    ) -> list[PurchaseOrderHeader]:
        return await self._header_repo.list_recent(
            skip=skip,
            limit=limit,
            purchase_requisition_id=purchase_requisition_id,
        )

    @staticmethod
    def compute_status_from_lines(lines: list[PurchaseOrderLine]) -> str:
        """Doküman §4.2: açık / kısmi / kapalı (iptal ayrı tutulur)."""
        if not lines:
            return PO_STATUS_OPEN
        pairs: list[tuple[Decimal, Decimal]] = []
        for line in lines:
            ord_q = Decimal(line.ordered_quantity)
            rec_q = Decimal(line.received_quantity or 0)
            pairs.append((ord_q, rec_q))
        if all(rec >= ord_q for ord_q, rec in pairs):
            return PO_STATUS_CLOSED
        if any(rec > 0 for _, rec in pairs):
            return PO_STATUS_PARTIAL
        return PO_STATUS_OPEN

    async def sync_header_status_from_lines(self, header_id: uuid.UUID) -> None:
        """Mal kabul post sonrası SAS başlık durumunu satır teslim miktarlarına göre günceller."""
        header = await self._header_repo.get_with_lines(header_id)
        if not header or header.status == PO_STATUS_CANCELLED:
            return
        ordered = sorted(header.lines, key=lambda x: x.line_no)
        new_status = self.compute_status_from_lines(ordered)
        if header.status != new_status:
            header.status = new_status
            await self._session.flush()

    async def delete_open(self, header_id: uuid.UUID) -> None:
        """Açık, teslim miktarı sıfır, post edilmemiş mal kabul ve tedarikçi faturası olmayan siparişi siler.

        Taslak mal kabul satırı bağlantısı varken silmeye izin verilir (satır FK'ları SET NULL olur).
        Post edilmiş mal kabul veya alış faturası varsa silinemez.
        """
        row = await self._header_repo.get_with_lines(header_id)
        if not row:
            raise ERPException(status_code=404, detail="Satınalma siparişi bulunamadı.")
        if (row.status or "").lower() != PO_STATUS_OPEN:
            raise ERPException(
                status_code=409,
                detail="Yalnızca açık durumdaki siparişler silinebilir (kısmi teslim veya kapalı kayıtlar silinemez).",
            )
        for line in row.lines or []:
            if Decimal(line.received_quantity or 0) > 0:
                raise ERPException(
                    status_code=409,
                    detail="Teslim alınmış sipariş silinemez.",
                )
        posted = await self._header_repo.header_ids_with_posted_purchase_receipt_links([header_id])
        if header_id in posted:
            raise ERPException(
                status_code=409,
                detail="Post edilmiş mal kabul kaydı ile ilişkili sipariş silinemez.",
            )
        invoiced = await self._header_repo.header_ids_with_supplier_purchase_invoice_for_po([header_id])
        if header_id in invoiced:
            raise ERPException(
                status_code=409,
                detail="Tedarikçi alış faturasına bağlı sipariş silinemez.",
            )
        await self._session.delete(row)
        await self._session.flush()

    async def header_ids_with_purchase_receipt_links(self, header_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        return await self._header_repo.header_ids_with_purchase_receipt_links(header_ids)

    async def header_ids_with_posted_purchase_receipt_links(self, header_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        return await self._header_repo.header_ids_with_posted_purchase_receipt_links(header_ids)

    async def header_ids_with_supplier_purchase_invoice_for_po(self, header_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        return await self._header_repo.header_ids_with_supplier_purchase_invoice_for_po(header_ids)
