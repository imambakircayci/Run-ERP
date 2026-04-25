"""Mal kabul belgesi: taslak oluşturma ve post (101 + MAP / son alış)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.core.procurement_constants import PURCHASE_RECEIPT_LINE_REF
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.repositories.purchase_order_repository import PurchaseOrderLineRepository
from app.repositories.purchase_receipt_repository import PurchaseReceiptRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.procurement import PurchaseReceiptCreate
from app.services.material_price_history_writer import record_purchase_receipt_line
from app.services.purchase_order_service import PurchaseOrderService
from app.services.stock_service import StockService


class PurchaseReceiptService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._header_repo = PurchaseReceiptRepository(session)
        self._po_line_repo = PurchaseOrderLineRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._wh_repo = WarehouseRepository(session)
        self._partner_repo = PartnerRepository(session)
        self._stock = StockService(session, tenant_id=tenant_id)

    async def create_draft(
        self,
        data: PurchaseReceiptCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseReceiptHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir satır girilmelidir.")

        partner = await self._partner_repo.get_by_id(data.partner_id)
        if not partner:
            raise ERPException(status_code=400, detail="Tedarikçi (iş ortağı) bulunamadı.")
        if not partner.is_supplier:
            raise ERPException(
                status_code=400,
                detail="Mal kabul için yalnızca cari kartında tedarikçi rolü tanımlı iş ortakları seçilebilir.",
            )

        wh = await self._wh_repo.get_by_id(data.warehouse_id)
        if not wh:
            raise ERPException(status_code=400, detail="Geçersiz depo.")
        if not wh.is_active:
            raise ERPException(status_code=400, detail="Pasif depoya mal kabul yapılamaz.")
        wh_id = wh.id

        header = PurchaseReceiptHeader(
            partner_id=data.partner_id,
            receipt_date=data.receipt_date,
            document_no=data.document_no.strip() if data.document_no else None,
            reference_no=data.reference_no.strip() if data.reference_no else None,
            status="draft",
            currency_code=data.currency_code.strip().upper(),
            warehouse_id=wh_id,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()

        for i, line_in in enumerate(data.lines, start=1):
            mat_line = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat_line:
                raise ERPException(status_code=400, detail=f"Satır {i}: malzeme bulunamadı.")
            if getattr(mat_line, "bundle_type", None) == "DYNAMIC":
                raise ERPException(
                    status_code=400,
                    detail=f"Dinamik paket malzemesine mal kabul satırı eklenemez: {mat_line.material_number}",
                )

            qty = line_in.quantity
            if qty <= 0:
                raise ERPException(status_code=400, detail="Satır miktarı pozitif olmalıdır.")
            unit_price = line_in.unit_price
            if unit_price < 0:
                raise ERPException(status_code=400, detail="Birim fiyat negatif olamaz.")
            line_amount = qty * unit_price if line_in.line_amount is None else line_in.line_amount

            line = PurchaseReceiptLine(
                header_id=header.id,
                line_no=i,
                material_id=line_in.material_id,
                unit_of_measure_id=line_in.unit_of_measure_id,
                quantity=qty,
                unit_price=unit_price,
                line_amount=line_amount,
                vat_rate_percent=line_in.vat_rate_percent,
                additional_tax_rate_percent=line_in.additional_tax_rate_percent,
                purchase_order_line_id=line_in.purchase_order_line_id,
            )
            self._session.add(line)

        await self._session.flush()
        await self._session.refresh(header)
        return await self._header_repo.get_with_lines(header.id) or header

    async def get(self, header_id: uuid.UUID) -> PurchaseReceiptHeader | None:
        return await self._header_repo.get_with_lines(header_id)

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        partner_id: uuid.UUID | None = None,
    ) -> list[PurchaseReceiptHeader]:
        return await self._header_repo.list_recent(
            skip=skip,
            limit=limit,
            partner_id=partner_id,
        )

    async def create_and_post(
        self,
        data: PurchaseReceiptCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseReceiptHeader:
        """Taslak oluşturup aynı transaction içinde post eder (tek HTTP isteği)."""
        header = await self.create_draft(data, user_id=user_id)
        return await self.post(header.id, user_id=user_id)

    async def post(
        self,
        header_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseReceiptHeader:
        header = await self._header_repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
        if header.status != "draft":
            raise ERPException(status_code=409, detail="Bu belge zaten post edilmiş veya iptal durumunda.")

        lines = sorted(header.lines, key=lambda x: x.line_no)
        if not lines:
            raise ERPException(status_code=400, detail="Post edilecek satır yok.")

        posted_at = datetime.now(timezone.utc)
        affected_po_headers: set[uuid.UUID] = set()

        for line in lines:
            if line.stock_movement_id is not None:
                raise ERPException(
                    status_code=409,
                    detail="Belge tutarsız: bazı satırlar zaten stok hareketi ile bağlı.",
                )

            mat = await self._mat_repo.get_by_id(line.material_id)
            if not mat:
                raise ERPException(status_code=400, detail="Satırda malzeme bulunamadı.")
            if not mat.stock_management_enabled:
                raise ERPException(
                    status_code=400,
                    detail=f"Malzeme stok yönetimi kapalı: {mat.material_number}",
                )

            u = await self._uom_repo.get_by_id(line.unit_of_measure_id)
            if not u:
                raise ERPException(status_code=400, detail="Geçersiz ölçü birimi.")

            balance = await self._stock.get_or_create_balance_for_material(
                mat,
                warehouse_id=header.warehouse_id,
            )
            if balance.unit_of_measure_id != line.unit_of_measure_id:
                raise ERPException(
                    status_code=400,
                    detail=f"Satır birimi stok bakiyesi birimi ile aynı olmalı: {mat.material_number}",
                )

            old_qty = Decimal(balance.on_hand_quantity)
            old_avg = mat.average_purchase_unit_price
            old_avg_eff = (
                Decimal(str(old_avg))
                if old_avg is not None
                else Decimal(str(mat.purchase_price or 0))
            )
            unit_price_dec = Decimal(line.unit_price)
            qty_dec = Decimal(line.quantity)

            po_line: PurchaseOrderLine | None = None
            if line.purchase_order_line_id is not None:
                po_line = await self._po_line_repo.get_by_id(line.purchase_order_line_id)
                if not po_line:
                    raise ERPException(status_code=400, detail="Satınalma sipariş satırı bulunamadı.")
                if po_line.material_id != line.material_id:
                    raise ERPException(
                        status_code=400,
                        detail="SAS satırı malzemesi mal kabul satırı ile uyuşmuyor.",
                    )
                if po_line.unit_of_measure_id != line.unit_of_measure_id:
                    raise ERPException(
                        status_code=400,
                        detail="SAS satırı birimi mal kabul satırı ile uyuşmuyor.",
                    )
                remaining = Decimal(po_line.ordered_quantity) - Decimal(po_line.received_quantity)
                if qty_dec > remaining:
                    raise ERPException(
                        status_code=409,
                        detail="SAS satırı için teslim miktarı siparişi aşıyor.",
                    )

            movement = await self._stock.post_goods_receipt_movement(
                material_id=line.material_id,
                quantity=qty_dec,
                unit_of_measure_id=line.unit_of_measure_id,
                reference_id=line.id,
                reference_type=PURCHASE_RECEIPT_LINE_REF,
                user_id=user_id,
                movement_type="101",
                warehouse_id=header.warehouse_id,
            )
            line.stock_movement_id = movement.id

            new_qty = old_qty + qty_dec
            if new_qty > 0:
                if old_qty <= 0:
                    new_avg = unit_price_dec
                else:
                    new_avg = (old_qty * old_avg_eff + qty_dec * unit_price_dec) / new_qty
            else:
                new_avg = unit_price_dec

            mat.last_purchase_unit_price = float(unit_price_dec)
            mat.last_purchase_at = posted_at
            mat.average_purchase_unit_price = float(new_avg)

            if po_line is not None:
                po_line.received_quantity = Decimal(po_line.received_quantity) + qty_dec
                affected_po_headers.add(po_line.header_id)

            doc_note = (
                f"Mal kabul {header.document_no.strip()}"
                if header.document_no and header.document_no.strip()
                else f"Mal kabul belgesi ({str(header.id)[:8]}…)"
            )
            await record_purchase_receipt_line(
                self._session,
                material_id=line.material_id,
                receipt_date=header.receipt_date,
                unit_price=unit_price_dec,
                currency_code=(header.currency_code or "TRY").strip().upper()[:3],
                receipt_line_id=line.id,
                partner_id=header.partner_id,
                quantity=qty_dec,
                moving_average_after=new_avg,
                document_note=doc_note[:500],
                created_by=user_id,
            )

        header.status = "posted"
        header.posted_at = posted_at
        await self._session.flush()

        if affected_po_headers:
            po_sync = PurchaseOrderService(self._session)
            for hid in affected_po_headers:
                await po_sync.sync_header_status_from_lines(hid)

        out = await self._header_repo.get_with_lines(header.id)
        return out or header
