import uuid
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine
from app.models.procurement.purchase_requisition_line import PurchaseRequisitionLine
try:
    from app.models.procurement.supplier_purchase_invoice_header import SupplierPurchaseInvoiceHeader
except ModuleNotFoundError:
    SupplierPurchaseInvoiceHeader = None
from app.repositories.base import BaseRepository


class PurchaseOrderRepository(BaseRepository[PurchaseOrderHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseOrderHeader, session)

    async def get_with_lines(self, header_id: uuid.UUID) -> PurchaseOrderHeader | None:
        stmt = (
            select(PurchaseOrderHeader)
            .options(selectinload(PurchaseOrderHeader.lines))
            .where(PurchaseOrderHeader.id == header_id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        purchase_requisition_id: uuid.UUID | None = None,
    ) -> list[PurchaseOrderHeader]:
        stmt = select(PurchaseOrderHeader).options(selectinload(PurchaseOrderHeader.lines))
        if purchase_requisition_id is not None:
            stmt = stmt.where(PurchaseOrderHeader.purchase_requisition_id == purchase_requisition_id)
        stmt = stmt.order_by(PurchaseOrderHeader.created_at.desc()).offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())

    async def sum_ordered_for_requisition_line(self, pr_line_id: uuid.UUID) -> Decimal:
        stmt = select(func.coalesce(func.sum(PurchaseOrderLine.ordered_quantity), 0)).where(
            PurchaseOrderLine.purchase_requisition_line_id == pr_line_id,
        )
        result = await self._session.execute(stmt)
        raw = result.scalar_one()
        return Decimal(str(raw or 0))

    async def sum_line_amount_for_requisition_line(self, pr_line_id: uuid.UUID) -> Decimal:
        """Talep satırına bağlı tüm sipariş satırlarında toplam (miktar × birim fiyat); birim fiyat null ise 0 sayılır."""
        line_amt = PurchaseOrderLine.ordered_quantity * func.coalesce(PurchaseOrderLine.unit_price, 0)
        stmt = select(func.coalesce(func.sum(line_amt), 0)).where(
            PurchaseOrderLine.purchase_requisition_line_id == pr_line_id,
        )
        result = await self._session.execute(stmt)
        raw = result.scalar_one()
        return Decimal(str(raw or 0))

    async def count_open_pipeline(self) -> int:
        """Açık veya kısmi teslim (Kapalı ve İptal dışı) SAS sayısı."""
        stmt = select(func.count()).select_from(PurchaseOrderHeader).where(
            PurchaseOrderHeader.status.in_(("open", "partial")),
        )
        result = await self._session.execute(stmt)
        return int(result.scalar_one() or 0)

    async def count_by_purchase_requisition_id(self, purchase_requisition_id: uuid.UUID) -> int:
        """Bu onaylı taleple ilişkili (başlıkta) satınalma siparişi adedi."""
        stmt = select(func.count()).select_from(PurchaseOrderHeader).where(
            PurchaseOrderHeader.purchase_requisition_id == purchase_requisition_id,
        )
        result = await self._session.execute(stmt)
        return int(result.scalar_one() or 0)

    async def requisition_ids_with_linked_po(self, requisition_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        """Talep başlığı SAS ile bağlı veya herhangi bir SAS satırında talep satırı kullanılan talepler.

        Çoklu SAT → tek SAS birleşiminde `purchase_order_headers.purchase_requisition_id` yalnızca bir talebi
        gösterebilir; diğer talepler yalnızca sipariş satırı `purchase_requisition_line_id` ile bağlıdır.
        """
        if not requisition_ids:
            return set()
        out: set[uuid.UUID] = set()

        stmt_header = (
            select(PurchaseOrderHeader.purchase_requisition_id)
            .where(
                PurchaseOrderHeader.purchase_requisition_id.in_(requisition_ids),
                PurchaseOrderHeader.purchase_requisition_id.isnot(None),
            )
            .distinct()
        )
        result = await self._session.execute(stmt_header)
        out.update(row[0] for row in result.all() if row[0] is not None)

        stmt_via_lines = (
            select(PurchaseRequisitionLine.header_id)
            .select_from(PurchaseOrderLine)
            .join(
                PurchaseRequisitionLine,
                PurchaseRequisitionLine.id == PurchaseOrderLine.purchase_requisition_line_id,
            )
            .where(
                PurchaseOrderLine.purchase_requisition_line_id.isnot(None),
                PurchaseRequisitionLine.header_id.in_(requisition_ids),
            )
            .distinct()
        )
        result_lines = await self._session.execute(stmt_via_lines)
        out.update(row[0] for row in result_lines.all())
        return out

    async def get_header_by_line_id(self, line_id: uuid.UUID) -> PurchaseOrderHeader | None:
        """Sipariş satırı UUID ile başlığı (tüm satırlarla) getirir — mal kabul derin bağlantısı için."""
        stmt = (
            select(PurchaseOrderHeader)
            .options(selectinload(PurchaseOrderHeader.lines))
            .join(PurchaseOrderLine, PurchaseOrderLine.header_id == PurchaseOrderHeader.id)
            .where(PurchaseOrderLine.id == line_id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def header_ids_with_purchase_receipt_links(self, header_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        """Mal kabul satırında purchase_order_line_id ile bağlı sipariş başlıklarının id kümesi."""
        if not header_ids:
            return set()
        stmt = (
            select(PurchaseOrderLine.header_id)
            .join(PurchaseReceiptLine, PurchaseReceiptLine.purchase_order_line_id == PurchaseOrderLine.id)
            .where(PurchaseOrderLine.header_id.in_(header_ids))
            .distinct()
        )
        result = await self._session.execute(stmt)
        return {row[0] for row in result.all()}

    async def header_ids_with_posted_purchase_receipt_links(self, header_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        """Post edilmiş mal kabul ile bağlı sipariş başlıkları (stok/teslim etkisi olanlar)."""
        if not header_ids:
            return set()
        stmt = (
            select(PurchaseOrderLine.header_id)
            .join(PurchaseReceiptLine, PurchaseReceiptLine.purchase_order_line_id == PurchaseOrderLine.id)
            .join(PurchaseReceiptHeader, PurchaseReceiptHeader.id == PurchaseReceiptLine.header_id)
            .where(
                PurchaseOrderLine.header_id.in_(header_ids),
                PurchaseReceiptHeader.status == "posted",
            )
            .distinct()
        )
        result = await self._session.execute(stmt)
        return {row[0] for row in result.all()}

    async def header_ids_with_supplier_purchase_invoice_for_po(self, header_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        """SAS satırı üzerinden tedarikçi alış faturası kesilmiş sipariş başlıkları."""
        if not header_ids or SupplierPurchaseInvoiceHeader is None:
            return set()
        stmt = (
            select(PurchaseOrderLine.header_id)
            .join(PurchaseReceiptLine, PurchaseReceiptLine.purchase_order_line_id == PurchaseOrderLine.id)
            .join(PurchaseReceiptHeader, PurchaseReceiptHeader.id == PurchaseReceiptLine.header_id)
            .where(
                PurchaseOrderLine.header_id.in_(header_ids),
                PurchaseReceiptHeader.supplier_purchase_invoice_no.isnot(None),
                func.length(func.btrim(PurchaseReceiptHeader.supplier_purchase_invoice_no)) > 0,
            )
            .distinct()
        )
        result = await self._session.execute(stmt)
        return {row[0] for row in result.all()}


class PurchaseOrderLineRepository(BaseRepository[PurchaseOrderLine]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseOrderLine, session)
