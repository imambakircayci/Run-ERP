import uuid
from datetime import date, datetime

from sqlalchemy import String, and_, cast, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.models.procurement.purchase_requisition_line import PurchaseRequisitionLine
from app.repositories.base import BaseRepository


def _ilike_pattern(raw: str) -> str:
    """PostgreSQL ILIKE için % ve _ kaçışı."""
    s = raw.strip()
    escaped = s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _search_clause(q: str | None):
    if q is None or not (t := q.strip()):
        return None
    pattern = _ilike_pattern(t)
    parts = [
        PurchaseRequisitionHeader.notes.ilike(pattern, escape="\\"),
        PurchaseRequisitionHeader.document_no.ilike(pattern, escape="\\"),
        cast(PurchaseRequisitionHeader.id, String).ilike(pattern, escape="\\"),
    ]
    try:
        d = datetime.strptime(t, "%Y-%m-%d").date()
        parts.append(PurchaseRequisitionHeader.request_date == d)
    except ValueError:
        try:
            d2 = datetime.strptime(t, "%d.%m.%Y").date()
            parts.append(PurchaseRequisitionHeader.request_date == d2)
        except ValueError:
            pass
    return or_(*parts)


def _request_date_range_clause(request_date_from: date | None, request_date_to: date | None):
    if request_date_from is None and request_date_to is None:
        return None
    parts = []
    if request_date_from is not None:
        parts.append(PurchaseRequisitionHeader.request_date >= request_date_from)
    if request_date_to is not None:
        parts.append(PurchaseRequisitionHeader.request_date <= request_date_to)
    return and_(*parts) if parts else None


def _eligible_for_po_exists():
    """Onaylı talepte pozitif miktarlı en az bir talep satırı var mı (aynı SAT üzerinden çoklu SAS serbest)."""
    return exists(
        select(1)
        .select_from(PurchaseRequisitionLine)
        .where(PurchaseRequisitionLine.header_id == PurchaseRequisitionHeader.id)
        .where(PurchaseRequisitionLine.quantity > 0),
    )


def _has_linked_po_exists():
    """Talebin SAS ile bağı var mı: başlık (purchase_requisition_id) veya sipariş satırı referansı."""
    header_link = exists(
        select(1)
        .select_from(PurchaseOrderHeader)
        .where(PurchaseOrderHeader.purchase_requisition_id == PurchaseRequisitionHeader.id),
    )
    line_link = exists(
        select(1)
        .select_from(PurchaseOrderLine)
        .join(
            PurchaseRequisitionLine,
            PurchaseRequisitionLine.id == PurchaseOrderLine.purchase_requisition_line_id,
        )
        .where(PurchaseRequisitionLine.header_id == PurchaseRequisitionHeader.id),
    )
    return or_(header_link, line_link)


class PurchaseRequisitionRepository(BaseRepository[PurchaseRequisitionHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseRequisitionHeader, session)

    async def get_with_lines(self, header_id: uuid.UUID) -> PurchaseRequisitionHeader | None:
        stmt = (
            select(PurchaseRequisitionHeader)
            .options(selectinload(PurchaseRequisitionHeader.lines))
            .where(PurchaseRequisitionHeader.id == header_id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def count_all(
        self,
        *,
        status: str | None = None,
        search: str | None = None,
        request_date_from: date | None = None,
        request_date_to: date | None = None,
        eligible_for_po: bool = False,
        partner_id: uuid.UUID | None = None,
        has_linked_purchase_order: bool | None = None,
    ) -> int:
        stmt = select(func.count()).select_from(PurchaseRequisitionHeader)
        if status is not None:
            stmt = stmt.where(PurchaseRequisitionHeader.status == status)
        if partner_id is not None:
            stmt = stmt.where(PurchaseRequisitionHeader.partner_id == partner_id)
        sc = _search_clause(search)
        if sc is not None:
            stmt = stmt.where(sc)
        dr = _request_date_range_clause(request_date_from, request_date_to)
        if dr is not None:
            stmt = stmt.where(dr)
        if eligible_for_po:
            stmt = stmt.where(_eligible_for_po_exists())
        if has_linked_purchase_order is True:
            stmt = stmt.where(_has_linked_po_exists())
        elif has_linked_purchase_order is False:
            stmt = stmt.where(~_has_linked_po_exists())
        result = await self._session.execute(stmt)
        return int(result.scalar_one() or 0)

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        status: str | None = None,
        search: str | None = None,
        request_date_from: date | None = None,
        request_date_to: date | None = None,
        eligible_for_po: bool = False,
        partner_id: uuid.UUID | None = None,
        has_linked_purchase_order: bool | None = None,
    ) -> list[PurchaseRequisitionHeader]:
        stmt = (
            select(PurchaseRequisitionHeader)
            .options(selectinload(PurchaseRequisitionHeader.lines))
            .order_by(PurchaseRequisitionHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        if status is not None:
            stmt = stmt.where(PurchaseRequisitionHeader.status == status)
        if partner_id is not None:
            stmt = stmt.where(PurchaseRequisitionHeader.partner_id == partner_id)
        sc = _search_clause(search)
        if sc is not None:
            stmt = stmt.where(sc)
        dr = _request_date_range_clause(request_date_from, request_date_to)
        if dr is not None:
            stmt = stmt.where(dr)
        if eligible_for_po:
            stmt = stmt.where(_eligible_for_po_exists())
        if has_linked_purchase_order is True:
            stmt = stmt.where(_has_linked_po_exists())
        elif has_linked_purchase_order is False:
            stmt = stmt.where(~_has_linked_po_exists())
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())

    async def header_has_remaining_po_capacity(self, header_id: uuid.UUID) -> bool:
        """Çoklu sipariş serbest; pozitif talep satırı varsa ek SAS açılabilir (kalan miktar zorunlu değil)."""
        stmt = select(
            exists(
                select(1)
                .select_from(PurchaseRequisitionLine)
                .where(PurchaseRequisitionLine.header_id == header_id)
                .where(PurchaseRequisitionLine.quantity > 0),
            ),
        )
        result = await self._session.execute(stmt)
        return bool(result.scalar_one())

    async def count_by_status(self, status: str) -> int:
        stmt = select(func.count()).select_from(PurchaseRequisitionHeader).where(
            PurchaseRequisitionHeader.status == status,
        )
        result = await self._session.execute(stmt)
        return int(result.scalar_one() or 0)
