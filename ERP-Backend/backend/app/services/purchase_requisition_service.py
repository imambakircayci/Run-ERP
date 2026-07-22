"""Satınalma talebi (SAT) — oluşturma, güncelleme, silme, onaya iletim ve onaylama."""

from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import delete as sa_delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.services.material_usage_guard import assert_material_usable, assert_uom_for_material
from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.core.procurement_constants import PR_STATUS_APPROVED, PR_STATUS_DRAFT, PR_STATUS_SUBMITTED
from app.models.finance.branch import Branch
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.models.procurement.purchase_requisition_line import PurchaseRequisitionLine
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.repositories.purchase_order_repository import PurchaseOrderRepository
from app.repositories.purchase_requisition_repository import PurchaseRequisitionRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.procurement import PurchaseRequisitionCreate


class PurchaseRequisitionService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = PurchaseRequisitionRepository(session)
        self._po_repo = PurchaseOrderRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._wh_repo = WarehouseRepository(session)
        self._partner_repo = PartnerRepository(session)

    async def _resolve_branch_id(self, branch_id: uuid.UUID) -> uuid.UUID:
        row = await self._session.get(Branch, branch_id)
        if not row:
            raise ERPException(status_code=400, detail="Seçilen şube bulunamadı.")
        if not row.is_active:
            raise ERPException(status_code=400, detail="Seçilen şube aktif değil.")
        return branch_id

    async def _resolve_branch_partner(
        self,
        data: PurchaseRequisitionCreate,
    ) -> tuple[uuid.UUID, uuid.UUID | None, str | None]:
        br_id = await self._resolve_branch_id(data.branch_id)
        pr_id: uuid.UUID | None = None
        if data.partner_id is not None:
            pr = await self._partner_repo.get_by_id(data.partner_id)
            if not pr:
                raise ERPException(status_code=400, detail="Seçilen personel kaydı bulunamadı.")
            if not pr.is_personnel:
                raise ERPException(
                    status_code=400,
                    detail="Talep için yalnızca cari kartında 'personel' rolü işaretli kayıtlar seçilebilir.",
                )
            pr_id = data.partner_id
        contact = data.contact_person.strip() if data.contact_person else None
        if contact == "":
            contact = None
        return br_id, pr_id, contact

    async def _validate_line_warehouse(
        self,
        *,
        branch_id: uuid.UUID,
        warehouse_id: uuid.UUID,
        line_index: int,
    ) -> None:
        wh = await self._wh_repo.get_by_id(warehouse_id)
        if not wh:
            raise ERPException(status_code=400, detail=f"Satır {line_index}: seçilen depo bulunamadı.")
        if not wh.is_active:
            raise ERPException(status_code=400, detail=f"Satır {line_index}: seçilen depo aktif değil.")
        if wh.branch_id != branch_id:
            raise ERPException(
                status_code=400,
                detail=f"Satır {line_index}: depo, seçilen şubeye ait olmalıdır.",
            )

    async def _assign_new_document_number(self, header: PurchaseRequisitionHeader) -> None:
        """İlk taslak: aynı yıl ``SAT-YYYY-NNNNNN`` serisinde sonraki sıra."""
        if (header.document_no or "").strip():
            return
        y = int(header.request_date.year)
        prefix = f"SAT-{y}-"
        stmt = select(PurchaseRequisitionHeader.document_no).where(
            PurchaseRequisitionHeader.document_no.isnot(None),
            PurchaseRequisitionHeader.document_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        max_n = max_numeric_suffix([d[0] for d in res.all()], prefix)
        header.document_no = procurement_doc_number("SAT", y, max_n + 1)
        await self._session.flush()

    async def ensure_header_document_number(self, header: PurchaseRequisitionHeader) -> bool:
        """Boş belge no için mevcut ``SAT-YYYY-NNNNNN`` serisine göre yeni numara; doluysa değişmez."""
        if (header.document_no or "").strip():
            return False
        y = int(header.request_date.year)
        prefix = f"SAT-{y}-"
        stmt = select(PurchaseRequisitionHeader.document_no).where(
            PurchaseRequisitionHeader.document_no.isnot(None),
            PurchaseRequisitionHeader.document_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        next_n = max_numeric_suffix([d[0] for d in res.all()], prefix) + 1
        header.document_no = procurement_doc_number("SAT", y, next_n)
        await self._session.flush()
        return True

    async def create_draft(
        self,
        data: PurchaseRequisitionCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseRequisitionHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir talep satırı girilmelidir.")

        br_id, pr_id, contact = await self._resolve_branch_partner(data)

        header = PurchaseRequisitionHeader(
            request_date=data.request_date,
            priority=data.priority,
            currency_code=(data.currency_code or "TRY").upper(),
            status=PR_STATUS_DRAFT,
            notes=data.notes.strip() if data.notes else None,
            branch_id=br_id,
            partner_id=pr_id,
            contact_person=contact,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()
        await self._assign_new_document_number(header)

        for i, line_in in enumerate(data.lines, start=1):
            mat = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat:
                raise ERPException(status_code=400, detail=f"Satır {i}: malzeme bulunamadı.")
            assert_material_usable(mat, "purchase", line_label=f"Satır {i}")
            if not await self._mat_repo.is_material_in_branch(mat, br_id):
                raise ERPException(
                    status_code=400,
                    detail=f"Satır {i}: malzeme, seçilen şubede tanımlı değil.",
                )
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail=f"Satır {i}: ölçü birimi geçersiz.")
            assert_uom_for_material(mat, line_in.unit_of_measure_id, line_label=f"Satır {i}")
            qty = line_in.quantity
            if qty <= 0:
                raise ERPException(status_code=400, detail=f"Satır {i}: miktar pozitif olmalıdır.")
            up = line_in.unit_price
            if up is None:
                # İhtiyaç planlaması / üretim akışından otomatik oluşan talep satırlarında
                # birim fiyat boş gelir; malzeme ana verisindeki alış fiyatından devralınır.
                up = mat.purchase_price
            await self._validate_line_warehouse(
                branch_id=br_id,
                warehouse_id=line_in.warehouse_id,
                line_index=i,
            )
            line = PurchaseRequisitionLine(
                header_id=header.id,
                line_no=i,
                material_id=line_in.material_id,
                unit_of_measure_id=line_in.unit_of_measure_id,
                quantity=qty,
                unit_price=up,
                warehouse_id=line_in.warehouse_id,
                sales_order_header_id=line_in.sales_order_header_id,
                sales_order_line_id=line_in.sales_order_line_id,
                supplier_partner_id=line_in.supplier_partner_id,
            )
            self._session.add(line)

        await self._session.flush()
        row = await self._repo.get_with_lines(header.id)
        return row or header

    async def get(self, header_id: uuid.UUID) -> PurchaseRequisitionHeader | None:
        row = await self._repo.get_with_lines(header_id)
        if row is not None:
            await self.ensure_header_document_number(row)
        return row

    async def list_paged(
        self,
        *,
        skip: int = 0,
        limit: int = 50,
        status: str | None = None,
        search: str | None = None,
        request_date_from: date | None = None,
        request_date_to: date | None = None,
        eligible_for_po: bool = False,
        partner_id: uuid.UUID | None = None,
        has_linked_purchase_order: bool | None = None,
    ) -> tuple[list[PurchaseRequisitionHeader], int]:
        eff_status = status
        if eligible_for_po:
            eff_status = PR_STATUS_APPROVED
        total = await self._repo.count_all(
            status=eff_status,
            search=search,
            request_date_from=request_date_from,
            request_date_to=request_date_to,
            eligible_for_po=eligible_for_po,
            partner_id=partner_id,
            has_linked_purchase_order=has_linked_purchase_order,
        )
        rows = await self._repo.list_recent(
            skip=skip,
            limit=limit,
            status=eff_status,
            search=search,
            request_date_from=request_date_from,
            request_date_to=request_date_to,
            eligible_for_po=eligible_for_po,
            partner_id=partner_id,
            has_linked_purchase_order=has_linked_purchase_order,
        )
        for h in rows:
            if not (h.document_no or "").strip():
                await self.ensure_header_document_number(h)
        return rows, total

    async def update_draft(
        self,
        header_id: uuid.UUID,
        data: PurchaseRequisitionCreate,
    ) -> PurchaseRequisitionHeader:
        """Hazırlanmakta veya onay sürecindeki kaydın başlık ve satırlarını günceller."""
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir talep satırı girilmelidir.")
        row = await self._repo.get_with_lines(header_id)
        if not row:
            raise ERPException(status_code=404, detail="Satınalma talebi bulunamadı.")
        if row.status not in (PR_STATUS_DRAFT, PR_STATUS_SUBMITTED):
            raise ERPException(
                status_code=409,
                detail="Yalnızca hazırlanmakta veya onay sürecindeki kayıtlar düzenlenebilir.",
            )

        await self._session.execute(
            sa_delete(PurchaseRequisitionLine).where(PurchaseRequisitionLine.header_id == header_id),
        )
        await self._session.flush()

        br_id, pr_id, contact = await self._resolve_branch_partner(data)

        row.request_date = data.request_date
        row.priority = data.priority
        row.currency_code = (data.currency_code or "TRY").upper()
        row.notes = data.notes.strip() if data.notes else None
        row.branch_id = br_id
        row.partner_id = pr_id
        row.contact_person = contact

        for i, line_in in enumerate(data.lines, start=1):
            mat = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat:
                raise ERPException(status_code=400, detail=f"Satır {i}: malzeme bulunamadı.")
            assert_material_usable(mat, "purchase", line_label=f"Satır {i}")
            if not await self._mat_repo.is_material_in_branch(mat, br_id):
                raise ERPException(
                    status_code=400,
                    detail=f"Satır {i}: malzeme, seçilen şubede tanımlı değil.",
                )
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail=f"Satır {i}: ölçü birimi geçersiz.")
            assert_uom_for_material(mat, line_in.unit_of_measure_id, line_label=f"Satır {i}")
            qty = line_in.quantity
            if qty <= 0:
                raise ERPException(status_code=400, detail=f"Satır {i}: miktar pozitif olmalıdır.")
            up = line_in.unit_price
            if up is None:
                # İhtiyaç planlaması / üretim akışından otomatik oluşan talep satırlarında
                # birim fiyat boş gelir; malzeme ana verisindeki alış fiyatından devralınır.
                up = mat.purchase_price
            await self._validate_line_warehouse(
                branch_id=br_id,
                warehouse_id=line_in.warehouse_id,
                line_index=i,
            )
            line = PurchaseRequisitionLine(
                header_id=row.id,
                line_no=i,
                material_id=line_in.material_id,
                unit_of_measure_id=line_in.unit_of_measure_id,
                quantity=qty,
                unit_price=up,
                warehouse_id=line_in.warehouse_id,
                sales_order_header_id=line_in.sales_order_header_id,
                sales_order_line_id=line_in.sales_order_line_id,
                supplier_partner_id=line_in.supplier_partner_id,
            )
            self._session.add(line)

        await self._session.flush()
        await self.ensure_header_document_number(row)
        out = await self._repo.get_with_lines(row.id)
        return out or row

    async def delete_requisition(self, header_id: uuid.UUID) -> None:
        """Talebi siler: taslak / onay bekleyen; onaylı yalnızca bağlı satınalma siparişi yoksa."""
        row = await self._repo.get_with_lines(header_id)
        if not row:
            raise ERPException(status_code=404, detail="Satınalma talebi bulunamadı.")
        if row.status in (PR_STATUS_DRAFT, PR_STATUS_SUBMITTED):
            pass
        elif row.status == PR_STATUS_APPROVED:
            linked = await self._po_repo.requisition_ids_with_linked_po([row.id])
            if row.id in linked:
                raise ERPException(
                    status_code=409,
                    detail="Bu talebe bağlı satınalma siparişi (SAS) veya sipariş satırı referansı varken talep silinemez.",
                )
        else:
            raise ERPException(status_code=409, detail="Bu durumdaki satınalma talebi silinemez.")
        await self._session.delete(row)
        await self._session.flush()

    async def submit(self, header_id: uuid.UUID) -> PurchaseRequisitionHeader:
        """Taslak veya (eski akış) onay bekleyen kayıt doğrudan siparişe hazır duruma alınır (approved)."""
        header = await self._repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="Satınalma talebi bulunamadı.")
        await self.ensure_header_document_number(header)
        if header.status == PR_STATUS_SUBMITTED:
            header.status = PR_STATUS_APPROVED
            await self._session.flush()
            out = await self._repo.get_with_lines(header.id)
            return out or header
        if header.status != PR_STATUS_DRAFT:
            raise ERPException(
                status_code=409,
                detail="Yalnızca hazırlanmakta olan talepler siparişe hazırlanabilir.",
            )
        if not header.lines:
            raise ERPException(status_code=400, detail="Talep satırı bulunmuyor.")
        header.status = PR_STATUS_APPROVED
        await self._session.flush()
        out = await self._repo.get_with_lines(header.id)
        return out or header

    async def approve(self, header_id: uuid.UUID) -> PurchaseRequisitionHeader:
        """Onay bekleyen talep onaylanır (statü: approved)."""
        header = await self._repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="Satınalma talebi bulunamadı.")
        await self.ensure_header_document_number(header)
        if header.status != PR_STATUS_SUBMITTED:
            raise ERPException(status_code=409, detail="Yalnızca onay bekleyen talepler onaylanabilir.")
        header.status = PR_STATUS_APPROVED
        await self._session.flush()
        out = await self._repo.get_with_lines(header.id)
        return out or header
