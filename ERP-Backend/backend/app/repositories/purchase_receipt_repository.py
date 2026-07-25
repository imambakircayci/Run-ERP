import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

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
        year: int | None = None,
    ) -> list[PurchaseReceiptHeader]:
        stmt = self._recent_filters(
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .order_by(PurchaseReceiptHeader.created_at.desc()),
            partner_id=partner_id,
            status=status,
            has_supplier_purchase_invoice=has_supplier_purchase_invoice,
            kind=kind,
            source_purchase_receipt_id=source_purchase_receipt_id,
            year=year,
        )
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())

    def _recent_filters(
        self,
        stmt,
        *,
        partner_id: uuid.UUID | None,
        status: str | None,
        has_supplier_purchase_invoice: bool | None,
        kind: str | None,
        source_purchase_receipt_id: uuid.UUID | None,
        year: int | None = None,
    ):
        """`list_recent` ve `count_recent` için ORTAK filtreler.

        Tek yerde tutulur: liste ile sayım farklı filtrelenirse toplam yalan söyler
        (ör. "sayfa 1/8" yazıp 3. sayfada bitmek).
        """
        if partner_id is not None:
            stmt = stmt.where(PurchaseReceiptHeader.partner_id == partner_id)
        if status is not None:
            stmt = stmt.where(PurchaseReceiptHeader.status == status)
        if has_supplier_purchase_invoice is True:
            sp = PurchaseReceiptHeader.supplier_purchase_invoice_no
            stmt = stmt.where(and_(sp.isnot(None), func.length(func.btrim(sp)) > 0))
        elif has_supplier_purchase_invoice is False:
            sp = PurchaseReceiptHeader.supplier_purchase_invoice_no
            stmt = stmt.where(or_(sp.is_(None), func.length(func.btrim(sp)) == 0))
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
        if year is not None:
            # Yıl filtresi: mal kabul tarihi o yıl içinde. `receipt_date` indexli
            # olduğu için aralık karşılaştırması extract(year..)'dan hızlıdır.
            stmt = stmt.where(
                PurchaseReceiptHeader.receipt_date >= date(year, 1, 1),
                PurchaseReceiptHeader.receipt_date <= date(year, 12, 31),
            )
        return stmt

    async def count_recent(
        self,
        *,
        partner_id: uuid.UUID | None = None,
        status: str | None = None,
        has_supplier_purchase_invoice: bool | None = None,
        kind: str | None = None,
        source_purchase_receipt_id: uuid.UUID | None = None,
        year: int | None = None,
    ) -> int:
        """Filtreye uyan TOPLAM belge sayısı (sayfalama için; satırları çekmez)."""
        stmt = self._recent_filters(
            select(func.count()).select_from(PurchaseReceiptHeader),
            partner_id=partner_id,
            status=status,
            has_supplier_purchase_invoice=has_supplier_purchase_invoice,
            kind=kind,
            source_purchase_receipt_id=source_purchase_receipt_id,
            year=year,
        )
        return int((await self._session.execute(stmt)).scalar() or 0)

    async def list_returns_referencing_source_header(
        self,
        source_header_id: uuid.UUID,
        *,
        skip: int = 0,
        limit: int = 200,
    ) -> list[PurchaseReceiptHeader]:
        """Kaynak SAF'ın herhangi bir satırına iade satırı ile bağlı RETURN/RETURN_INV başlıkları.

        Çoklu kaynak tek SAFI senaryosunda ``source_purchase_receipt_id`` yalnızca birincil SAF'ı
        gösterir; mükerrer iade no ve liste için satır referansına göre arama gerekir.
        """
        src_line = aliased(PurchaseReceiptLine)
        ret_line = aliased(PurchaseReceiptLine)
        stmt = (
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .where(
                PurchaseReceiptHeader.kind.in_(PURCHASE_HEADER_RETURN_KINDS),
                PurchaseReceiptHeader.status.in_(("draft", "posted")),
                exists(
                    select(1)
                    .select_from(ret_line)
                    .where(
                        ret_line.header_id == PurchaseReceiptHeader.id,
                        ret_line.source_purchase_receipt_line_id.is_not(None),
                        ret_line.source_purchase_receipt_line_id.in_(
                            select(src_line.id).where(src_line.header_id == source_header_id),
                        ),
                    ),
                ),
            )
            .order_by(PurchaseReceiptHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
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
        Filtre, iade başlığındaki ``source_purchase_receipt_id`` yerine kaynak satır id'sine
        dayanır (çoklu SAF tek SAFI: FK yalnızca birincil SAF'ı işaret edebilir).
        """
        src_line = aliased(PurchaseReceiptLine)
        ret_line = aliased(PurchaseReceiptLine)
        stmt = (
            select(
                ret_line.source_purchase_receipt_line_id,
                func.coalesce(func.sum(ret_line.quantity), 0),
            )
            .join(
                PurchaseReceiptHeader,
                PurchaseReceiptHeader.id == ret_line.header_id,
            )
            .where(
                PurchaseReceiptHeader.kind.in_(PURCHASE_HEADER_RETURN_KINDS),
                ret_line.source_purchase_receipt_line_id.is_not(None),
                PurchaseReceiptHeader.status.in_(("draft", "posted")),
                ret_line.source_purchase_receipt_line_id.in_(
                    select(src_line.id).where(src_line.header_id == source_header_id),
                ),
            )
            .group_by(ret_line.source_purchase_receipt_line_id)
        )
        rows = (await self._session.execute(stmt)).all()
        out: dict[uuid.UUID, Decimal] = {}
        for sid, qty in rows:
            if sid is not None:
                out[sid] = Decimal(str(qty or 0))
        return out

    async def has_active_returns(self, source_header_id: uuid.UUID) -> bool:
        """Kaynak SAF'a bağlı en az bir DRAFT/POSTED iade belgesi var mı (silme kilidi)."""
        src_line = aliased(PurchaseReceiptLine)
        ret_line = aliased(PurchaseReceiptLine)
        stmt = (
            select(func.count())
            .select_from(PurchaseReceiptHeader)
            .join(ret_line, ret_line.header_id == PurchaseReceiptHeader.id)
            .where(
                PurchaseReceiptHeader.kind.in_(PURCHASE_HEADER_RETURN_KINDS),
                PurchaseReceiptHeader.status.in_(("draft", "posted")),
                ret_line.source_purchase_receipt_line_id.is_not(None),
                ret_line.source_purchase_receipt_line_id.in_(
                    select(src_line.id).where(src_line.header_id == source_header_id),
                ),
            )
        )
        n = int((await self._session.execute(stmt)).scalar_one() or 0)
        return n > 0


class PurchaseReceiptLineRepository(BaseRepository[PurchaseReceiptLine]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseReceiptLine, session)

    async def map_po_linked_by_line_ids(self, line_ids: list[uuid.UUID]) -> dict[uuid.UUID, bool]:
        """MAK satırı bir SAS satırına bağlı mı (101 stok etiketi için)."""
        if not line_ids:
            return {}
        uniq = list(dict.fromkeys(line_ids))
        stmt = select(PurchaseReceiptLine.id, PurchaseReceiptLine.purchase_order_line_id).where(
            PurchaseReceiptLine.id.in_(uniq),
        )
        result = await self._session.execute(stmt)
        return {row[0]: row[1] is not None for row in result.all()}
