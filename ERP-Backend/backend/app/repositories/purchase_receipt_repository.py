import uuid

from sqlalchemy import func, select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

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

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        partner_id: uuid.UUID | None = None,
        status: str | None = None,
        has_supplier_purchase_invoice: bool | None = None,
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
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())

    async def count_by_status(self, status: str) -> int:
        stmt = select(func.count()).select_from(PurchaseReceiptHeader).where(
            PurchaseReceiptHeader.status == status,
        )
        result = await self._session.execute(stmt)
        return int(result.scalar_one() or 0)


class PurchaseReceiptLineRepository(BaseRepository[PurchaseReceiptLine]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseReceiptLine, session)
