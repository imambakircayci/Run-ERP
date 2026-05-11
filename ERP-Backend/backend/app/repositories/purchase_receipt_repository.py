import uuid
from decimal import Decimal

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.procurement_constants import (
    PURCHASE_HEADER_RETURN_KINDS,
    RECEIPT_KIND_RETURN,
)
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine
from app.repositories.base import BaseRepository


class PurchaseReceiptRepository(BaseRepository[PurchaseReceiptHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseReceiptHeader, session)

    async def get_with_lines(self, header_id: uuid.UUID) -> PurchaseReceiptHeader | None:
        stmt = (
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .where(PurchaseReceiptHeader.id == header_id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_ids_with_lines(self, header_ids: list[uuid.UUID]) -> list[PurchaseReceiptHeader]:
        if not header_ids:
            return []
        stmt = (
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .where(PurchaseReceiptHeader.id.in_(header_ids))
        )
        result = await self._session.execute(stmt)
        by_id = {h.id: h for h in result.scalars().unique().all()}
        return [by_id[h_id] for h_id in header_ids if h_id in by_id]

    async def list_supplier_invoice_group(self, group_id: uuid.UUID) -> list[PurchaseReceiptHeader]:
        stmt = (
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .where(PurchaseReceiptHeader.supplier_purchase_invoice_group_id == group_id)
            .order_by(PurchaseReceiptHeader.created_at.asc(), PurchaseReceiptHeader.id.asc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        partner_id: uuid.UUID | None = None,
        status: str | None = None,
        has_supplier_purchase_invoice: bool | None = None,
        kind: str | None = None,
        source_purchase_receipt_id: uuid.UUID | None = None,
    ) -> list[PurchaseReceiptHeader]:
        stmt = (
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .order_by(PurchaseReceiptHeader.created_at.desc())
        )
        if partner_id is not None:
            stmt = stmt.where(PurchaseReceiptHeader.partner_id == partner_id)
        if status is not None:
            stmt = stmt.where(PurchaseReceiptHeader.status == status)
        if has_supplier_purchase_invoice is True:
            sp = PurchaseReceiptHeader.supplier_purchase_invoice_no
            stmt = stmt.where(
                and_(
                    sp.isnot(None),
                    func.length(func.btrim(sp)) > 0,
                ),
            )
        if kind is not None:
            k_norm = (kind or "").strip().upper()
            if k_norm == RECEIPT_KIND_RETURN:
                stmt = stmt.where(PurchaseReceiptHeader.kind.in_(PURCHASE_HEADER_RETURN_KINDS))
            else:
                stmt = stmt.where(PurchaseReceiptHeader.kind == k_norm)
        if source_purchase_receipt_id is not None:
            stmt = stmt.where(
                PurchaseReceiptHeader.source_purchase_receipt_id == source_purchase_receipt_id,
            )
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())

    async def count_by_status(self, status: str) -> int:
        stmt = select(func.count()).select_from(PurchaseReceiptHeader).where(
            PurchaseReceiptHeader.status == status,
        )
        result = await self._session.execute(stmt)
        return int(result.scalar_one() or 0)

    async def cumulative_returned_qty_by_source_line(
        self,
        source_header_id: uuid.UUID,
    ) -> dict[uuid.UUID, Decimal]:
        """Bir SAF için, satır bazında daha önce iade edilen toplam miktar (DRAFT + POSTED).

        İade ekranında her kaynak satırın kalan iade tavanı = invoiced - bu toplam.
        """
        stmt = (
            select(
                PurchaseReceiptLine.source_purchase_receipt_line_id,
                func.coalesce(func.sum(PurchaseReceiptLine.quantity), 0),
            )
            .join(
                PurchaseReceiptHeader,
                PurchaseReceiptHeader.id == PurchaseReceiptLine.header_id,
            )
            .where(
                PurchaseReceiptHeader.kind.in_(PURCHASE_HEADER_RETURN_KINDS),
                PurchaseReceiptHeader.source_purchase_receipt_id == source_header_id,
                PurchaseReceiptLine.source_purchase_receipt_line_id.is_not(None),
                PurchaseReceiptHeader.status.in_(("draft", "posted")),
            )
            .group_by(PurchaseReceiptLine.source_purchase_receipt_line_id)
        )
        rows = (await self._session.execute(stmt)).all()
        out: dict[uuid.UUID, Decimal] = {}
        for sid, qty in rows:
            if sid is not None:
                out[sid] = Decimal(str(qty or 0))
        return out

    async def has_active_returns(self, source_header_id: uuid.UUID) -> bool:
        """Kaynak SAF'a bağlı en az bir DRAFT/POSTED iade belgesi var mı (silme kilidi)."""
        stmt = (
            select(func.count())
            .select_from(PurchaseReceiptHeader)
            .where(
                PurchaseReceiptHeader.kind.in_(PURCHASE_HEADER_RETURN_KINDS),
                PurchaseReceiptHeader.source_purchase_receipt_id == source_header_id,
                PurchaseReceiptHeader.status.in_(("draft", "posted")),
            )
        )
        n = (await self._session.execute(stmt)).scalar_one() or 0
        return int(n) > 0


class PurchaseReceiptLineRepository(BaseRepository[PurchaseReceiptLine]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseReceiptLine, session)
