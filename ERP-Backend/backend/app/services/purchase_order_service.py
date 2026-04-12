"""Satınalma siparişi (SAS) — taslak oluşturma ve listeleme; teslim mal kabul post ile güncellenir."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.repositories.material_repository import MaterialRepository
from app.repositories.purchase_order_repository import PurchaseOrderRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.procurement import PurchaseOrderCreate


class PurchaseOrderService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._header_repo = PurchaseOrderRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)

    async def create(
        self,
        data: PurchaseOrderCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseOrderHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir satır girilmelidir.")

        header = PurchaseOrderHeader(
            partner_id=data.partner_id,
            order_date=data.order_date,
            document_no=data.document_no.strip() if data.document_no else None,
            reference_no=data.reference_no.strip() if data.reference_no else None,
            status="open",
            currency_code=data.currency_code.strip().upper(),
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
            u = await self._uom_repo.get_by_id(line_in.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail="Ölçü birimi geçersiz.")

            up = line_in.unit_price
            line = PurchaseOrderLine(
                header_id=header.id,
                line_no=i,
                material_id=line_in.material_id,
                unit_of_measure_id=line_in.unit_of_measure_id,
                ordered_quantity=line_in.ordered_quantity,
                unit_price=up,
                received_quantity=Decimal("0"),
            )
            self._session.add(line)

        await self._session.flush()
        out = await self._header_repo.get_with_lines(header.id)
        return out or header

    async def get(self, header_id: uuid.UUID) -> PurchaseOrderHeader | None:
        return await self._header_repo.get_with_lines(header_id)

    async def list_recent(self, *, skip: int = 0, limit: int = 100) -> list[PurchaseOrderHeader]:
        return await self._header_repo.list_recent(skip=skip, limit=limit)
