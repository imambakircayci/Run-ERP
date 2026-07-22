"""Mal kabul belgesi: taslak oluşturma ve post (101 + MAP / son alış)."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.services.material_usage_guard import assert_material_usable, assert_uom_for_material
from app.services.partner_usage_guard import assert_partner_usable
from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.core.procurement_constants import (
    INVOICE_DOC_PREFIX_RETURN,
    INVOICE_DOC_PREFIX_STANDARD,
    PURCHASE_HEADER_RETURN_KINDS,
    PURCHASE_RECEIPT_LINE_REF,
    RECEIPT_DOC_PREFIX_RETURN,
    RECEIPT_DOC_PREFIX_STANDARD,
    RECEIPT_KIND_RETURN,
    RECEIPT_KIND_RETURN_INVOICE_ONLY,
    RECEIPT_KIND_STANDARD,
)
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.material_price_history import MaterialPriceHistory
from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.repositories.purchase_order_repository import PurchaseOrderLineRepository, PurchaseOrderRepository
from app.repositories.purchase_receipt_repository import PurchaseReceiptRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.procurement import (
    PurchaseReceiptCreate,
    PurchaseReturnableLine,
    PurchaseReturnableSourceResponse,
    PurchaseReturnCreate,
    RegisterSupplierPurchaseInvoice,
    RegisterSupplierPurchaseInvoiceLine,
)
from app.schemas.voucher_entry import TotalMoneyIn, VoucherEntryCreate
from app.services.accounting_setup_service import AccountingSetupService
from app.services.tcmb_exchange_rate_service import TcmbExchangeRateService
from app.services.voucher_entry_service import VoucherEntryService
from app.services.material_price_history_writer import record_purchase_receipt_line
from app.services.purchase_order_service import PurchaseOrderService
from app.services.stock_service import StockService

# Reference type sabiti — iade satırlarının ürettiği 122 hareketleri için.
PURCHASE_RETURN_LINE_REF = "PURCHASE_RETURN_LINE"


class PurchaseReceiptService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._header_repo = PurchaseReceiptRepository(session)
        self._po_repo = PurchaseOrderRepository(session)
        self._po_line_repo = PurchaseOrderLineRepository(session)
        self._mat_repo = MaterialRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._wh_repo = WarehouseRepository(session)
        self._partner_repo = PartnerRepository(session)
        self._stock = StockService(session, tenant_id=tenant_id)

    async def _assign_mak_document_number(self, header: PurchaseReceiptHeader) -> None:
        """Taslak / yeni: ``MAK-YYYY-NNNNNN`` (iade ise ``MIA-YYYY-NNNNNN``)."""
        await self.ensure_mak_document_number(header)

    async def ensure_mak_document_number(self, header: PurchaseReceiptHeader) -> bool:
        """Boş ``document_no`` için MAK / MIA prefiksiyle yıl bazlı sıra atar."""
        if (header.document_no or "").strip():
            return False
        kind = (header.kind or RECEIPT_KIND_STANDARD).upper()
        if kind == RECEIPT_KIND_RETURN_INVOICE_ONLY:
            return False
        prefix_code = (
            RECEIPT_DOC_PREFIX_RETURN if kind == RECEIPT_KIND_RETURN else RECEIPT_DOC_PREFIX_STANDARD
        )
        y = int(header.receipt_date.year)
        prefix = f"{prefix_code}-{y}-"
        stmt = select(PurchaseReceiptHeader.document_no).where(
            PurchaseReceiptHeader.document_no.isnot(None),
            PurchaseReceiptHeader.document_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        next_n = max_numeric_suffix([d[0] for d in res.all()], prefix) + 1
        header.document_no = procurement_doc_number(prefix_code, y, next_n)
        await self._session.flush()
        return True

    async def _reconcile_saf_with_supplier_invoice(self, header: PurchaseReceiptHeader) -> None:
        """Eski davranış: MAK postunda SAF atanabiliyordu. Tedarikçi faturası yoksa SAF kaldırılır."""
        if (header.status or "").lower() != "posted":
            return
        if (header.supplier_purchase_invoice_no or "").strip():
            return
        if not (header.purchase_invoice_document_no or "").strip():
            return
        header.purchase_invoice_document_no = None
        await self._session.flush()

    async def ensure_saf_document_number(self, header: PurchaseReceiptHeader) -> bool:
        """Sistem fatura belge no atama (SAF / SAFI). İade için SAFI- prefiksi kullanılır.

        Yalnızca ``posted`` ve tedarikçi fatura no kayıtlı iken atanır (post anında değil).
        """
        if (header.purchase_invoice_document_no or "").strip():
            return False
        if (header.status or "").lower() != "posted":
            return False
        if not (header.supplier_purchase_invoice_no or "").strip():
            return False
        kind = (header.kind or RECEIPT_KIND_STANDARD).upper()
        is_return_invoice = kind in (RECEIPT_KIND_RETURN, RECEIPT_KIND_RETURN_INVOICE_ONLY)
        prefix_code = (
            INVOICE_DOC_PREFIX_RETURN if is_return_invoice else INVOICE_DOC_PREFIX_STANDARD
        )
        y = int(header.receipt_date.year)
        prefix = f"{prefix_code}-{y}-"
        stmt = select(PurchaseReceiptHeader.purchase_invoice_document_no).where(
            PurchaseReceiptHeader.purchase_invoice_document_no.isnot(None),
            PurchaseReceiptHeader.purchase_invoice_document_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        next_n = max_numeric_suffix([d[0] for d in res.all() if d[0]], prefix) + 1
        header.purchase_invoice_document_no = procurement_doc_number(prefix_code, y, next_n)
        await self._session.flush()
        return True

    async def ensure_header_document_numbers(self, header: PurchaseReceiptHeader) -> None:
        """Listeden / GET: eksik ``MAK-``; ``SAF-`` yalnızca tedarikçi faturası no varsa (kayıtta atanır)."""
        await self.ensure_mak_document_number(header)
        await self._reconcile_saf_with_supplier_invoice(header)
        await self.ensure_saf_document_number(header)

    async def _warehouse_branch_or_raise(
        self,
        warehouse_id: uuid.UUID | None,
        *,
        line_index: int | None = None,
    ) -> tuple[uuid.UUID, uuid.UUID | None]:
        prefix = f"Satır {line_index}: " if line_index is not None else ""
        if warehouse_id is None:
            raise ERPException(status_code=400, detail=f"{prefix}giriş deposu zorunludur.")
        wh_ent = await self._wh_repo.get_by_id(warehouse_id)
        if not wh_ent:
            raise ERPException(status_code=400, detail=f"{prefix}geçersiz depo.")
        if not wh_ent.is_active:
            raise ERPException(status_code=400, detail=f"{prefix}pasif depoya mal kabul yapılamaz.")
        return wh_ent.id, wh_ent.branch_id

    async def _ensure_single_branch_across_receipt_headers(self, headers: list[PurchaseReceiptHeader]) -> None:
        branches: set[uuid.UUID] = set()
        for hdr in headers:
            full = await self._header_repo.get_with_lines(hdr.id)
            if full is None:
                raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
            for ln in sorted(full.lines, key=lambda x: x.line_no):
                if ln.warehouse_id is None:
                    raise ERPException(
                        status_code=400,
                        detail="Mal kabul satırında giriş deposu tanımlı değil.",
                    )
                wh_ent = await self._wh_repo.get_by_id(ln.warehouse_id)
                if wh_ent is None or not wh_ent.is_active:
                    raise ERPException(status_code=400, detail="Mal kabul satırında geçersiz veya pasif depo.")
                if wh_ent.branch_id is not None:
                    branches.add(wh_ent.branch_id)
        if len(branches) > 1:
            raise ERPException(
                status_code=400,
                detail="Tek işlemde yalnız aynı şubeye ait mal kabul satırları birleştirilebilir.",
            )

    async def create_draft(
        self,
        data: PurchaseReceiptCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseReceiptHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir satır girilmelidir.")

        # Karışık MAK (en az bir satır SAS bağlı) ise header partner zorunludur; aksi halde aşağıdaki
        # po_hdr.partner_id != None karşılaştırması yanıltıcı "farklı cari" hatasıyla patlar.
        if data.partner_id is None and any(
            ln.purchase_order_line_id is not None for ln in data.lines
        ):
            raise ERPException(
                status_code=400,
                detail="Sipariş satırına bağlanan mal kabul için tedarikçi (cari) zorunludur.",
            )

        # Siparişsiz mal kabulde tedarikçi seçilmeyebilir; seçildiyse tedarikçi rolü doğrulanır.
        if data.partner_id is not None:
            partner = await self._partner_repo.get_by_id(data.partner_id)
            if not partner:
                raise ERPException(status_code=400, detail="Tedarikçi (iş ortağı) bulunamadı.")
            # Tedarikçi rolü + satınalma bloğu + aktiflik (X-3): paylaşılan cari kapısı.
            assert_partner_usable(partner, "purchase")

        req_cur = (data.currency_code or "TRY").strip().upper()[:3] or "TRY"

        header = PurchaseReceiptHeader(
            partner_id=data.partner_id,
            receipt_date=data.receipt_date,
            document_no=data.document_no.strip() if data.document_no else None,
            reference_no=data.reference_no.strip() if data.reference_no else None,
            status="draft",
            currency_code=req_cur,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()
        await self._assign_mak_document_number(header)

        for i, line_in in enumerate(data.lines, start=1):
            line_wh_id, line_branch_id = await self._warehouse_branch_or_raise(
                line_in.warehouse_id,
                line_index=i,
            )

            mat_line = await self._mat_repo.get_by_id(line_in.material_id)
            if not mat_line:
                raise ERPException(status_code=400, detail=f"Satır {i}: malzeme bulunamadı.")
            assert_material_usable(mat_line, "purchase", line_label=f"Satır {i}")
            # PO'ya bağlı satırlarda birim uyumu, aşağıdaki PO-satır birim eşitlik
            # kontrolü (:263) ile zaten garanti; membership guard yalnız irsaliyesiz
            # (standalone) mal kabul satırlarında ekstra koruma sağlar.
            if line_in.purchase_order_line_id is None:
                assert_uom_for_material(mat_line, line_in.unit_of_measure_id, line_label=f"Satır {i}")
            if getattr(mat_line, "bundle_type", None) == "DYNAMIC":
                raise ERPException(
                    status_code=400,
                    detail=f"Dinamik paket malzemesine mal kabul satırı eklenemez: {mat_line.material_number}",
                )
            if line_branch_id is not None and not await self._mat_repo.is_material_in_branch(
                mat_line, line_branch_id
            ):
                raise ERPException(
                    status_code=400,
                    detail=f"Satır {i}: malzeme, mal kabul deposunun şubesinde tanımlı değil.",
                )

            qty = line_in.quantity
            if qty <= 0:
                raise ERPException(status_code=400, detail=f"Satır {i}: miktar pozitif olmalıdır.")
            unit_price = line_in.unit_price
            if unit_price < 0:
                raise ERPException(status_code=400, detail=f"Satır {i}: birim fiyat negatif olamaz.")
            line_amount = qty * unit_price if line_in.line_amount is None else line_in.line_amount

            if line_in.purchase_order_line_id is not None:
                po_line = await self._po_line_repo.get_by_id(line_in.purchase_order_line_id)
                if po_line is None:
                    raise ERPException(status_code=400, detail=f"Satır {i}: satınalma sipariş satırı bulunamadı.")
                if po_line.material_id != line_in.material_id:
                    raise ERPException(status_code=400, detail=f"Satır {i}: SAS satırı malzemesi uyuşmuyor.")
                if po_line.unit_of_measure_id != line_in.unit_of_measure_id:
                    raise ERPException(status_code=400, detail=f"Satır {i}: SAS satırı birimi uyuşmuyor.")

                po_hdr = await self._po_repo.get_header_by_line_id(line_in.purchase_order_line_id)
                if not po_hdr:
                    raise ERPException(
                        status_code=400,
                        detail=f"Satır {i}: bağlı sipariş başlığı bulunamadı.",
                    )
                if po_hdr.partner_id != data.partner_id:
                    raise ERPException(
                        status_code=400,
                        detail=(
                            "Bağlı siparişler aynı tedarikçi ile birleştirilebilir; "
                            f"sipariş belgesi (id: {po_hdr.id}) farklı cari kartına ait."
                        ),
                    )
                po_cur = (po_hdr.currency_code or "TRY").strip().upper()[:3] or "TRY"
                if po_cur != req_cur:
                    raise ERPException(
                        status_code=400,
                        detail=(
                            "Bağlı siparişler aynı para biriminde olmalıdır; "
                            f"sipariş belgesi (id: {po_hdr.id}) farklı para birimi kullanıyor."
                        ),
                    )
                po_wh = po_line.warehouse_id
                if po_wh is None:
                    raise ERPException(
                        status_code=400,
                        detail=(
                            f"Sipariş satırında teslimat deposu tanımlı değil (sipariş id: {po_hdr.id})."
                        ),
                    )
                # Mal kabul giriş deposu satırda seçilir; SAS teslimat deposundan farklı olabilir (aynı şube politikası
                # `post` içinde depo–şube doğrulaması ve stok malzeme–şube kuralları ile korunur).

                if po_hdr.branch_id is not None and line_branch_id is not None and po_hdr.branch_id != line_branch_id:
                    raise ERPException(
                        status_code=400,
                        detail=(
                            "Mal kabul deposunun şubesi ile sipariş şubesi uyumlu olmalıdır; "
                            f"sipariş belgesi (id: {po_hdr.id})."
                        ),
                    )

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
                branch_id=line_branch_id,
                warehouse_id=line_wh_id,
            )
            self._session.add(line)

        await self._session.flush()
        await self._session.refresh(header)
        return await self._header_repo.get_with_lines(header.id) or header

    async def get(self, header_id: uuid.UUID) -> PurchaseReceiptHeader | None:
        row = await self._header_repo.get_with_lines(header_id)
        if row is None:
            return None
        await self.ensure_header_document_numbers(row)
        # flush sonrası expire olan özniteliklerde senkron lazy load → async MissingGreenlet; satırı yeniden yükle.
        return await self._header_repo.get_with_lines(header_id)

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
        return await self._header_repo.list_recent(
            skip=skip,
            limit=limit,
            partner_id=partner_id,
            status=status,
            has_supplier_purchase_invoice=has_supplier_purchase_invoice,
            kind=kind,
            source_purchase_receipt_id=source_purchase_receipt_id,
            year=year,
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

        await self.ensure_mak_document_number(header)

        lines = sorted(header.lines, key=lambda x: x.line_no)
        if not lines:
            raise ERPException(status_code=400, detail="Post edilecek satır yok.")

        for line in lines:
            if line.warehouse_id is None:
                raise ERPException(status_code=400, detail="Post için satırda giriş deposu tanımlı olmalıdır.")
            wh_line = await self._wh_repo.get_by_id(line.warehouse_id)
            if wh_line is None or not wh_line.is_active:
                raise ERPException(status_code=400, detail="Satırda geçersiz veya pasif depo.")
            line.branch_id = wh_line.branch_id
        await self._session.flush()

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

            line_wh_id = line.warehouse_id
            if line_wh_id is None:
                raise ERPException(status_code=400, detail="Satırda giriş deposu tanımlı değil.")

            balance = await self._stock.get_or_create_balance_for_material(
                mat,
                warehouse_id=line_wh_id,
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
                # Teslim fazlasına izin verilir; `received_quantity` sipariş miktarını aşabilir. Başlık durumu
                # `compute_status_from_lines` içinde rec >= ord ile kapanır.

            po_delivery_wh: uuid.UUID | None = po_line.warehouse_id if po_line is not None else None

            movement = await self._stock.post_goods_receipt_movement(
                material_id=line.material_id,
                quantity=qty_dec,
                unit_of_measure_id=line.unit_of_measure_id,
                reference_id=line.id,
                reference_type=PURCHASE_RECEIPT_LINE_REF,
                user_id=user_id,
                movement_type="101",
                warehouse_id=line_wh_id,
                po_delivery_warehouse_id=po_delivery_wh,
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
            # Alış fiyatı da hareketli ağırlıklı ortalamayı yansıtır: stok > 0 ise
            # ağırlıklı ortalama, stok <= 0 ise yeni alış fiyatı (new_avg yukarıda buna göre hesaplandı).
            mat.purchase_price = float(new_avg)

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

    @staticmethod
    def _gross_from_supplier_invoice_register_lines(
        items: list[RegisterSupplierPurchaseInvoiceLine],
    ) -> Decimal:
        gross = Decimal("0")
        for item in items:
            n = Decimal(str(item.line_amount))
            vp = Decimal(str(item.vat_rate_percent or 0)) / Decimal("100")
            ep = Decimal(str(item.additional_tax_rate_percent or 0)) / Decimal("100")
            gross += n + (n * vp) + (n * ep)
        return gross.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    @staticmethod
    def _receipt_gross_for_supplier_voucher(lines: list[PurchaseReceiptLine]) -> Decimal:
        """Mal kabul satırlarından KDV/ÖTV dahil brüt; frontend `makTaxTotals.gross` ile aynı."""
        gross = Decimal("0")
        for line in lines:
            n = Decimal(str(line.line_amount or 0))
            vp = Decimal(str(line.vat_rate_percent or 0)) / Decimal("100")
            ep = Decimal(str(line.additional_tax_rate_percent or 0)) / Decimal("100")
            gross += n + (n * vp) + (n * ep)
        return gross.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    async def _resolve_fx_for_receipt(
        self,
        *,
        currency_code: str,
        invoice_date: date,
        body_fx: Decimal | None,
    ) -> tuple[Decimal, str]:
        cur = (currency_code or "TRY").strip().upper()[:3]
        if len(cur) != 3:
            cur = "TRY"
        if cur == "TRY":
            return Decimal("1"), cur
        if body_fx is not None and body_fx > 0:
            return Decimal(str(body_fx)).quantize(Decimal("0.0001")), cur
        try:
            res = await TcmbExchangeRateService(self._session).get_rates_by_date(
                requested_date=invoice_date,
                currency_code=cur,
                max_fallback_days=7,
            )
        except ERPException as exc:
            raise ERPException(
                status_code=400,
                detail="Döviz belgeleri için genel kurlar bulunamadı; `fx_rate` alanını gönderin veya kurları güncelleyin. "
                + (str(exc.detail) if exc.detail else ""),
            ) from exc
        if not res.rates:
            raise ERPException(
                status_code=400,
                detail=f"{cur} için fatura tarihine uygun kur yok; istekte `fx_rate` belirtin.",
            )
        r = res.rates[0]
        unit = int(r.unit) if r.unit else 1
        if unit <= 0:
            unit = 1
        fx = (Decimal(str(r.value)) / Decimal(unit)).quantize(Decimal("0.0001"))
        if fx <= 0:
            raise ERPException(status_code=400, detail="Geçersiz kur değeri.")
        return fx, cur

    async def register_supplier_purchase_invoice(
        self,
        header_id: uuid.UUID,
        body: RegisterSupplierPurchaseInvoice,
        *,
        user_id: uuid.UUID | None = None,
        allow_orderless: bool = False,
    ) -> PurchaseReceiptHeader:
        """Tedarikçi fatura no + PARTNER_CREDIT cari fişi (satış faturasındaki PARTNER_DEBIT ile simetrik).

        ``allow_orderless``: gelen e-fatura akışlarında (sıfırdan MAK+SAF oluşturma /
        mutabakat) mal kabul siparişe bağlı olmayabilir; bu akışlarda siparişsiz kontrolü atlanır.
        """
        inv_no = body.supplier_purchase_invoice_no.strip()
        if not inv_no:
            raise ERPException(status_code=400, detail="Fatura numarası zorunludur.")

        header = await self._header_repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")

        requested_ids: list[uuid.UUID] = []
        for rid in body.receipt_ids or []:
            if rid not in requested_ids:
                requested_ids.append(rid)
        if header_id not in requested_ids:
            requested_ids.insert(0, header_id)
        target_headers = await self._header_repo.list_by_ids_with_lines(requested_ids)
        if len(target_headers) != len(requested_ids):
            raise ERPException(status_code=404, detail="Seçilen mal kabul belgelerinden biri bulunamadı.")
        is_multi_receipt_invoice = len(target_headers) > 1

        partner_id = header.partner_id
        currency_code = (header.currency_code or "TRY").strip().upper()
        for target in target_headers:
            if (target.status or "").lower() != "posted":
                raise ERPException(
                    status_code=400,
                    detail="Yalnızca post edilmiş mal kabul belgeleri için tedarikçi faturası girilebilir.",
                )
            if (target.kind or RECEIPT_KIND_STANDARD).upper() != RECEIPT_KIND_STANDARD:
                raise ERPException(status_code=400, detail="Yalnız standart mal kabul belgeleri faturaya bağlanabilir.")
            # Siparişsiz (serbest) mal kabul fatura akışına girmemeli: tüm satırlar SAS bağsızsa reddet.
            # İstisna: gelen e-fatura akışları (allow_orderless) — e-faturadan oluşan MAK siparişsiz olabilir.
            target_lines = target.lines or []
            if not allow_orderless and target_lines and all(ln.purchase_order_line_id is None for ln in target_lines):
                raise ERPException(
                    status_code=400,
                    detail=(
                        "Siparişsiz mal kabul belgesine tedarikçi faturası kesilemez; "
                        f"belge {target.document_no or target.id} satınalma siparişine bağlı değil."
                    ),
                )
            if target.partner_id is None:
                raise ERPException(status_code=400, detail="Seçilen mal kabulde tedarikçi (cari) tanımlı değil.")
            if partner_id is None:
                partner_id = target.partner_id
            if target.partner_id != partner_id:
                raise ERPException(
                    status_code=400,
                    detail="Tek tedarikçi faturasında yalnız aynı tedarikçiye ait mal kabul belgeleri birleştirilebilir.",
                )
            if (target.currency_code or "TRY").strip().upper() != currency_code:
                raise ERPException(
                    status_code=400,
                    detail="Tek tedarikçi faturasında yalnız aynı para birimindeki mal kabul belgeleri birleştirilebilir.",
                )

        await self._ensure_single_branch_across_receipt_headers(target_headers)

        if partner_id is None:
            raise ERPException(status_code=400, detail="Mal kabulde tedarikçi (cari) tanımlı değil.")

        partner = await self._partner_repo.get_by_id(partner_id)
        if not partner:
            raise ERPException(status_code=400, detail="Tedarikçi cari kaydı bulunamadı.")
        if not partner.is_supplier:
            raise ERPException(
                status_code=400,
                detail="Cari kartında tedarikçi rolü yok; tedarikçi faturası kaydı açılamaz.",
            )

        marker = self._supplier_purchase_invoice_marker(header.id)
        # Geri uyumluluk: eski kayıtlarda voucher_type == 'PARTNER_CREDIT' ile basılan
        # otomatik fişler de aynı marker'ı taşır; her iki türü de eşleştir.
        existing_stmt = (
            select(VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.voucher_type.in_(
                    ["SUPPLIER_PURCHASE_INVOICE", "PARTNER_CREDIT"],
                ),
                VoucherEntryHeader.header_text == marker,
            )
            .limit(1)
        )
        if (await self._session.execute(existing_stmt)).scalar_one_or_none() is not None:
            if is_multi_receipt_invoice:
                raise ERPException(status_code=409, detail="Bu mal kabul grubu için tedarikçi faturası zaten kayıtlı.")
            existing_no = (header.supplier_purchase_invoice_no or "").strip()
            # Aynı no ile çağrı idempotent; FARKLI no ile çağrı sessizce yutulmaz, 409 döner.
            if existing_no and existing_no.lower() != inv_no.lower():
                raise ERPException(
                    status_code=409,
                    detail=(
                        f"Bu mal kabule zaten «{existing_no}» numaralı tedarikçi faturası kayıtlı. "
                        "Farklı bir fatura numarası girmek için önce mevcut faturayı kaldırın."
                    ),
                )
            if not existing_no:
                header.supplier_purchase_invoice_no = inv_no
                await self._session.flush()
            await self.ensure_saf_document_number(header)
            out = await self._header_repo.get_with_lines(header_id)
            return out or header

        existing_no = (header.supplier_purchase_invoice_no or "").strip()
        if existing_no:
            if is_multi_receipt_invoice:
                raise ERPException(status_code=409, detail="Seçilen mal kabullerden biri zaten faturalanmış.")
            # Voucher bulunmasa da header'da fatura no varsa: farklı no ile gelen istek sessizce yutulmamalı.
            if existing_no.lower() != inv_no.lower():
                raise ERPException(
                    status_code=409,
                    detail=(
                        f"Bu mal kabule zaten «{existing_no}» numaralı tedarikçi faturası kayıtlı. "
                        "Farklı bir fatura numarası girmek için önce mevcut faturayı kaldırın."
                    ),
                )
            await self.ensure_saf_document_number(header)
            out = await self._header_repo.get_with_lines(header_id)
            return out or header
        if is_multi_receipt_invoice:
            for target in target_headers:
                if (target.supplier_purchase_invoice_no or "").strip():
                    raise ERPException(status_code=409, detail="Seçilen mal kabullerden biri zaten faturalanmış.")

        lines = [
            ln
            for target in target_headers
            for ln in sorted(target.lines, key=lambda x: x.line_no)
        ]
        if not lines:
            raise ERPException(status_code=400, detail="Mal kabulde satır yok.")

        if body.lines is not None:
            linked = [x for x in body.lines if x.receipt_line_id is not None]
            ids_linked = [x.receipt_line_id for x in linked]
            if len(ids_linked) != len(set(ids_linked)):
                raise ERPException(
                    status_code=400,
                    detail="Aynı mal kabul satırı birden fazla fatura satırına bağlanamaz.",
                )
            ids_db = {ln.id for ln in lines}
            if len(linked) != len(lines) or set(ids_linked) != ids_db:
                raise ERPException(
                    status_code=400,
                    detail="receipt_line_id dolu satırlar, mal kabul satırları ile birebir (her biri bir kez) eşleşmelidir; ek kalemler receipt_line_id olmadan gönderilebilir.",
                )
            lines_by_id = {ln.id: ln for ln in lines}
            for item in linked:
                if item.receipt_line_id is None:
                    continue
                receipt_line = lines_by_id[item.receipt_line_id]
                qty = Decimal(str(receipt_line.quantity or 0))
                unit_price = (
                    Decimal(str(item.unit_price))
                    if item.unit_price is not None
                    else (Decimal(str(item.line_amount)) / qty if qty > 0 else Decimal("0"))
                )
                receipt_line.supplier_invoice_unit_price = unit_price.quantize(Decimal("0.0001"))
                receipt_line.supplier_invoice_line_amount = Decimal(str(item.line_amount)).quantize(Decimal("0.0001"))
                receipt_line.supplier_invoice_vat_rate_percent = Decimal(str(item.vat_rate_percent or 0)).quantize(
                    Decimal("0.01"),
                )
                receipt_line.supplier_invoice_additional_tax_rate_percent = Decimal(
                    str(item.additional_tax_rate_percent or 0),
                ).quantize(Decimal("0.01"))
            gross = self._gross_from_supplier_invoice_register_lines(body.lines)
            # Voucher header'a yansıyacak özet metrikler (matrah / efektif KDV-ÖTV oranları).
            taxable_total = sum((Decimal(str(ln.line_amount or 0)) for ln in body.lines), Decimal("0"))
            vat_total = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.vat_rate_percent or 0))
                    / Decimal("100")
                    for ln in body.lines
                ),
                Decimal("0"),
            )
            otv_total = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.additional_tax_rate_percent or 0))
                    / Decimal("100")
                    for ln in body.lines
                ),
                Decimal("0"),
            )
        else:
            gross = self._receipt_gross_for_supplier_voucher(lines)
            taxable_total = sum(
                (Decimal(str(ln.line_amount or 0)) for ln in lines),
                Decimal("0"),
            )
            vat_total = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.vat_rate_percent or 0))
                    / Decimal("100")
                    for ln in lines
                ),
                Decimal("0"),
            )
            otv_total = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.additional_tax_rate_percent or 0))
                    / Decimal("100")
                    for ln in lines
                ),
                Decimal("0"),
            )
        if gross <= Decimal("0"):
            raise ERPException(
                status_code=400,
                detail="Cari fişi için toplam tutar sıfır veya negatif; mal kabul satırlarını kontrol edin.",
            )

        # Voucher header'a aktarılan matrah ve oranlar her grup için ayrıca hesaplanır (aşağıdaki for döngüsü).
        # Buradaki toplamlar yalnız `gross > 0` validasyonu için kullanılır.

        default_branch = await AccountingSetupService(self._session).get_default_branch()
        if not default_branch:
            raise ERPException(
                status_code=400,
                detail="Varsayılan şube bulunamadı; tedarikçi cari fişi oluşturulamadı.",
            )

        fx, cur = await self._resolve_fx_for_receipt(
            currency_code=currency_code,
            invoice_date=body.invoice_date,
            body_fx=body.fx_rate,
        )

        # Vade tarihi: body'de açık verildiyse onu kullan; verilmediyse ödeme koşulundan hesapla.
        from datetime import timedelta as _td

        resolved_due_date = body.due_date
        if resolved_due_date is None and body.payment_term_days is not None:
            try:
                resolved_due_date = body.invoice_date + _td(days=int(body.payment_term_days))
            except (TypeError, ValueError):
                resolved_due_date = None

        inv_doc_kind = body.supplier_invoice_doc_kind or "E_INVOICE"

        line_branch_by_ln_id: dict[uuid.UUID, uuid.UUID] = {}
        for ln in lines:
            if ln.warehouse_id is None:
                raise ERPException(status_code=400, detail="Mal kabul satırında giriş deposu tanımlı değil.")
            wh_ent = await self._wh_repo.get_by_id(ln.warehouse_id)
            if wh_ent is None:
                raise ERPException(status_code=400, detail="Mal kabul satırında geçersiz depo.")
            line_branch_by_ln_id[ln.id] = wh_ent.branch_id if wh_ent.branch_id else default_branch.id

        voucher_line_groups: dict[uuid.UUID, list[RegisterSupplierPurchaseInvoiceLine]] = defaultdict(list)
        if body.lines is not None:
            for item in body.lines:
                bid = default_branch.id
                if item.receipt_line_id is not None:
                    bid = line_branch_by_ln_id.get(item.receipt_line_id, default_branch.id)
                voucher_line_groups[bid].append(item)
        else:
            for line in lines:
                item = RegisterSupplierPurchaseInvoiceLine(
                    receipt_line_id=line.id,
                    line_amount=line.line_amount,
                    vat_rate_percent=line.vat_rate_percent,
                    additional_tax_rate_percent=line.additional_tax_rate_percent,
                    unit_price=line.unit_price,
                )
                voucher_line_groups[line_branch_by_ln_id[line.id]].append(item)

        vsvc = VoucherEntryService(self._session)
        for branch_id, group_items in voucher_line_groups.items():
            group_gross = self._gross_from_supplier_invoice_register_lines(group_items)
            group_taxable = sum((Decimal(str(ln.line_amount or 0)) for ln in group_items), Decimal("0"))
            group_vat = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.vat_rate_percent or 0))
                    / Decimal("100")
                    for ln in group_items
                ),
                Decimal("0"),
            )
            group_otv = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.additional_tax_rate_percent or 0))
                    / Decimal("100")
                    for ln in group_items
                ),
                Decimal("0"),
            )
            group_vat_rate = (group_vat / group_taxable * Decimal("100")).quantize(Decimal("0.01")) if group_taxable > 0 else None
            group_otv_rate = (group_otv / group_taxable * Decimal("100")).quantize(Decimal("0.01")) if group_taxable > 0 else None
            voucher_body = VoucherEntryCreate(
                branch_id=branch_id,
                voucher_type="SUPPLIER_PURCHASE_INVOICE",
                series_code="PI",
                fiscal_year=body.invoice_date.year,
                document_date=body.invoice_date,
                total_money=TotalMoneyIn(
                    currency_code=cur,
                    fx_rate=fx,
                    amount_local=group_gross,
                ),
                partner_id=header.partner_id,
                header_text=marker,
                supplier_invoice_no=inv_no,
                supplier_invoice_date=body.invoice_date,
                supplier_invoice_doc_kind=inv_doc_kind,
                payment_term_days=body.payment_term_days,
                due_date=resolved_due_date,
                taxable_amount=group_taxable.quantize(Decimal("0.01")) if group_taxable > 0 else None,
                vat_rate=group_vat_rate,
                otv_rate=group_otv_rate,
                gross_amount=group_gross,
                linked_purchase_receipt_id=header.id,
            )
            try:
                await vsvc.create_posted(voucher_body, user_id=user_id)
            except ValueError as exc:
                raise ERPException(status_code=400, detail=f"Tedarikçi cari fişi oluşturulamadı: {exc}") from exc

        group_id = header.supplier_purchase_invoice_group_id or uuid.uuid4()
        header.supplier_purchase_invoice_no = inv_no
        header.supplier_invoice_date = body.invoice_date
        header.supplier_purchase_invoice_group_id = group_id
        header.supplier_purchase_invoice_primary_receipt_id = header.id
        await self.ensure_saf_document_number(header)
        saf_doc_no = header.purchase_invoice_document_no
        for target in target_headers:
            target.supplier_purchase_invoice_no = inv_no
            target.supplier_invoice_date = body.invoice_date
            target.purchase_invoice_document_no = saf_doc_no
            target.supplier_purchase_invoice_group_id = group_id
            target.supplier_purchase_invoice_primary_receipt_id = header.id
        await self._session.flush()
        out = await self._header_repo.get_with_lines(header.id)
        return out or header

    @staticmethod
    def _supplier_purchase_invoice_marker(receipt_id: uuid.UUID) -> str:
        return f"AUTO_SUPPLIER_PURCHASE_INVOICE:{receipt_id}"

    async def _voucher_id_for_supplier_purchase_invoice(self, receipt_id: uuid.UUID) -> uuid.UUID | None:
        ids = await self._voucher_ids_for_supplier_purchase_invoice(receipt_id)
        return ids[0] if ids else None

    async def _voucher_ids_for_supplier_purchase_invoice(self, receipt_id: uuid.UUID) -> list[uuid.UUID]:
        marker = self._supplier_purchase_invoice_marker(receipt_id)
        # Geri uyumluluk için hem yeni SUPPLIER_PURCHASE_INVOICE hem eski PARTNER_CREDIT
        # marker'ı taranır; eski otomatik kayıtlar bu yolla bulunup silinebilir.
        result = await self._session.execute(
            select(VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.voucher_type.in_(
                    ["SUPPLIER_PURCHASE_INVOICE", "PARTNER_CREDIT"],
                ),
                VoucherEntryHeader.header_text == marker,
            )
        )
        return list(result.scalars().all())

    async def _has_supplier_purchase_invoice_lock(self, header: PurchaseReceiptHeader) -> bool:
        if (header.supplier_purchase_invoice_no or "").strip():
            return True
        vid = await self._voucher_id_for_supplier_purchase_invoice(header.id)
        return vid is not None

    @staticmethod
    def _q4(value: Decimal) -> Decimal:
        return value.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

    async def _refresh_material_purchase_aggregates(self, material_ids: set[uuid.UUID]) -> None:
        """Rebuild purchase MAP snapshots chronologically for the affected materials."""
        for mid in material_ids:
            mat = await self._session.get(MaterialMaster, mid)
            if not mat:
                continue
            history_stmt = (
                select(MaterialPriceHistory)
                .where(
                    MaterialPriceHistory.material_id == mid,
                    MaterialPriceHistory.source == "PURCHASE_RECEIPT",
                    MaterialPriceHistory.entry_kind == "purchase_receipt_line",
                )
                .order_by(
                    MaterialPriceHistory.effective_date.asc(),
                    MaterialPriceHistory.created_at.asc(),
                    MaterialPriceHistory.id.asc(),
                )
            )
            rows = list((await self._session.execute(history_stmt)).scalars().all())
            if not rows:
                if mat.purchase_price is not None:
                    mat.average_purchase_unit_price = float(mat.purchase_price)
                else:
                    mat.average_purchase_unit_price = None
                mat.last_purchase_unit_price = None
                mat.last_purchase_at = None
                continue

            running_qty = Decimal("0")
            running_avg: Decimal | None = None
            last_positive_receipt: MaterialPriceHistory | None = None
            latest_avg: Decimal | None = None

            for row in rows:
                qty = Decimal(str(row.quantity or 0))
                unit_price = Decimal(str(row.unit_price or 0))
                if qty > 0:
                    last_positive_receipt = row

                if running_avg is None or running_qty <= 0:
                    next_avg = unit_price if qty > 0 else (running_avg or unit_price)
                else:
                    next_qty = running_qty + qty
                    if qty > 0 and next_qty > 0:
                        next_avg = ((running_qty * running_avg) + (qty * unit_price)) / next_qty
                    elif qty < 0 and next_qty > 0:
                        next_avg = ((running_qty * running_avg) + (qty * unit_price)) / next_qty
                    else:
                        next_avg = running_avg

                running_qty += qty
                running_avg = next_avg
                latest_avg = self._q4(next_avg)
                row.moving_average_unit_price = latest_avg

            mat.average_purchase_unit_price = float(latest_avg) if latest_avg is not None else None
            # Alış fiyatı, kronolojik olarak yeniden hesaplanan ağırlıklı ortalamayı izler.
            if latest_avg is not None:
                mat.purchase_price = float(latest_avg)
            if last_positive_receipt is not None:
                mat.last_purchase_unit_price = float(last_positive_receipt.unit_price)
                mat.last_purchase_at = last_positive_receipt.created_at
            else:
                mat.last_purchase_unit_price = None
                mat.last_purchase_at = None
        await self._session.flush()

    async def delete_draft(self, header_id: uuid.UUID) -> None:
        row = await self._header_repo.get_with_lines(header_id)
        if not row:
            raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
        if (row.status or "").lower() != "draft":
            raise ERPException(
                status_code=409,
                detail="Yalnızca taslak mal kabul belgeleri silinebilir (post edilmiş belge için silme/iptal kullanın).",
            )
        await self._session.delete(row)
        await self._session.flush()

    async def delete_posted(
        self,
        header_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> None:
        """Post edilmiş mal kabulü: 102, SAS geri al, fiyat geçmişi, malzeme MAP; belge silinir (tedarikçi faturası yoksa)."""
        header = await self._header_repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
        if (header.status or "").lower() != "posted":
            raise ERPException(status_code=409, detail="Yalnızca post edilmiş (stok işlenmiş) belgeler bu yolla kaldırılır.")
        k = (header.kind or RECEIPT_KIND_STANDARD).upper()
        if k in PURCHASE_HEADER_RETURN_KINDS:
            raise ERPException(
                status_code=409,
                detail="Satınalma iade kaydı bu uçtan silinemez; iade silmek için iade fatura silme uçunu kullanın.",
            )
        if await self._has_supplier_purchase_invoice_lock(header):
            raise ERPException(
                status_code=409,
                detail="Tedarikçi faturası / cari fişi kaydı varken mal kabul silinemez; önce tedarikçi faturası kaydını kaldırın.",
            )
        if await self._header_repo.has_active_returns(header.id):
            raise ERPException(
                status_code=409,
                detail="Bu mal kabul belgesine bağlı iade kayıtları varken silinemez; önce iadeleri kaldırın.",
            )

        lines = sorted(header.lines, key=lambda x: x.line_no)
        if not lines:
            raise ERPException(status_code=400, detail="Belgede satır yok.")
        line_ids = [ln.id for ln in lines]
        material_ids: set[uuid.UUID] = {ln.material_id for ln in lines}
        affected_po: set[uuid.UUID] = set()

        for line in lines:
            if line.stock_movement_id is None:
                raise ERPException(
                    status_code=409,
                    detail="Belge satırlarında stok hareketi eksik; manuel müdahale gerekir.",
                )
            await self._stock.reverse_goods_receipt_101(
                original_movement_101_id=line.stock_movement_id,
                user_id=user_id,
            )
            if line.purchase_order_line_id is not None:
                po_line = await self._po_line_repo.get_by_id(line.purchase_order_line_id)
                if not po_line:
                    raise ERPException(status_code=400, detail="SAS satırı bulunamadı.")
                new_r = Decimal(po_line.received_quantity) - Decimal(line.quantity)
                if new_r < 0:
                    raise ERPException(
                        status_code=409,
                        detail="Sipariş teslim miktarı tutarsız; mal kabul iptali yapılamıyor.",
                    )
                po_line.received_quantity = new_r
                affected_po.add(po_line.header_id)

        await self._session.execute(
            delete(MaterialPriceHistory).where(
                MaterialPriceHistory.entry_kind == "purchase_receipt_line",
                MaterialPriceHistory.reference_id.in_(line_ids),
            ),
        )
        await self._refresh_material_purchase_aggregates(material_ids)
        if affected_po:
            po_sync = PurchaseOrderService(self._session)
            for hid in affected_po:
                await po_sync.sync_header_status_from_lines(hid)

        await self._session.delete(header)
        await self._session.flush()

    async def delete_supplier_purchase_invoice(
        self,
        header_id: uuid.UUID,
    ) -> PurchaseReceiptHeader:
        """Tedarikçi fatura no + PARTNER_CREDIT fişini kaldırır (önce iptal, sonra sil)."""
        header = await self._header_repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
        if (header.status or "").lower() != "posted":
            raise ERPException(
                status_code=400,
                detail="Tedarikçi faturası yalnızca post edilmiş mal kabul belgelerinde kaldırılabilir.",
            )
        k = (header.kind or RECEIPT_KIND_STANDARD).upper()
        if k in PURCHASE_HEADER_RETURN_KINDS:
            raise ERPException(
                status_code=409,
                detail="İade fatura kaydı bu uçtan kaldırılmaz; iade fatura silme uçunu kullanın.",
            )
        group_headers = [header]
        if header.supplier_purchase_invoice_group_id is not None:
            group_headers = await self._header_repo.list_supplier_invoice_group(header.supplier_purchase_invoice_group_id)
            if not group_headers:
                group_headers = [header]
        for target in group_headers:
            if await self._header_repo.has_active_returns(target.id):
                raise ERPException(
                    status_code=409,
                    detail="Bu faturanın iade kayıtları varken tedarikçi faturası kaldırılamaz; önce iadeleri silin.",
                )

        primary_id = header.supplier_purchase_invoice_primary_receipt_id or header.id
        vids = await self._voucher_ids_for_supplier_purchase_invoice(primary_id)
        if not vids and not (header.supplier_purchase_invoice_no or "").strip():
            raise ERPException(
                status_code=400,
                detail="Bu belgede kaldırılacak tedarikçi faturası / cari fişi kaydı yok.",
            )
        vsvc = VoucherEntryService(self._session)
        for vid in vids:
            try:
                await vsvc.cancel(vid)
                await vsvc.delete_voucher(vid)
            except ValueError as exc:
                raise ERPException(status_code=400, detail=str(exc)) from exc
        for target in group_headers:
            for line in target.lines:
                line.supplier_invoice_unit_price = None
                line.supplier_invoice_line_amount = None
                line.supplier_invoice_vat_rate_percent = None
                line.supplier_invoice_additional_tax_rate_percent = None
            target.supplier_purchase_invoice_no = None
            target.supplier_invoice_date = None
            target.purchase_invoice_document_no = None
            target.supplier_purchase_invoice_group_id = None
            target.supplier_purchase_invoice_primary_receipt_id = None
        await self._session.flush()
        out = await self._header_repo.get_with_lines(header.id)
        return out or header

    # ------------------------------------------------------------------
    # Satınalma iade faturası akışı (kind=RETURN_INV: SAFI + 122, ayrı MIA yok)
    # ------------------------------------------------------------------

    @staticmethod
    def _supplier_purchase_return_invoice_marker(receipt_id: uuid.UUID) -> str:
        return f"AUTO_SUPPLIER_PURCHASE_RETURN_INVOICE:{receipt_id}"

    async def _voucher_id_for_supplier_purchase_return_invoice(
        self,
        receipt_id: uuid.UUID,
    ) -> uuid.UUID | None:
        ids = await self._voucher_ids_for_supplier_purchase_return_invoice(receipt_id)
        return ids[0] if ids else None

    async def _voucher_ids_for_supplier_purchase_return_invoice(
        self,
        receipt_id: uuid.UUID,
    ) -> list[uuid.UUID]:
        marker = self._supplier_purchase_return_invoice_marker(receipt_id)
        result = await self._session.execute(
            select(VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.voucher_type == "SUPPLIER_PURCHASE_RETURN_INVOICE",
                VoucherEntryHeader.header_text == marker,
            )
        )
        return list(result.scalars().all())

    async def returnable_source(
        self,
        source_receipt_id: uuid.UUID,
    ) -> PurchaseReturnableSourceResponse:
        """İade ekranı için: kaynak SAF + her satırın kalan iade tavanı."""
        src = await self._header_repo.get_with_lines(source_receipt_id)
        if not src:
            raise ERPException(status_code=404, detail="Kaynak SAF belgesi bulunamadı.")
        if (src.kind or RECEIPT_KIND_STANDARD).upper() != RECEIPT_KIND_STANDARD:
            raise ERPException(
                status_code=400,
                detail="Yalnızca standart mal kabul (SAF) belgeleri için iade açılabilir.",
            )
        if (src.status or "").lower() != "posted":
            raise ERPException(
                status_code=400,
                detail="İade için kaynak SAF post edilmiş olmalıdır.",
            )
        if not (src.supplier_purchase_invoice_no or "").strip():
            raise ERPException(
                status_code=400,
                detail="İade için kaynak belgeye tedarikçi alış faturası girilmiş olmalıdır.",
            )

        await self.ensure_header_document_numbers(src)
        source_headers = [src]
        if src.supplier_purchase_invoice_group_id is not None:
            source_headers = await self._header_repo.list_supplier_invoice_group(src.supplier_purchase_invoice_group_id)
            if not source_headers:
                source_headers = [src]
        primary_src = next(
            (h for h in source_headers if h.id == (src.supplier_purchase_invoice_primary_receipt_id or src.id)),
            src,
        )
        for h in source_headers:
            await self.ensure_header_document_numbers(h)
        already_by_header = {
            h.id: await self._header_repo.cumulative_returned_qty_by_source_line(h.id)
            for h in source_headers
        }
        lines_payload: list[PurchaseReturnableLine] = []
        line_no = 1
        for source_header in source_headers:
            already = already_by_header.get(source_header.id, {})
            for ln in sorted(source_header.lines, key=lambda x: x.line_no):
                invoiced = Decimal(str(ln.quantity or 0))
                ret = Decimal(str(already.get(ln.id, Decimal("0"))))
                remaining = invoiced - ret
                if remaining < 0:
                    remaining = Decimal("0")
                lines_payload.append(
                    PurchaseReturnableLine(
                        source_purchase_receipt_line_id=ln.id,
                        line_no=line_no,
                        material_id=ln.material_id,
                        unit_of_measure_id=ln.unit_of_measure_id,
                        invoiced_quantity=invoiced,
                        already_returned_quantity=ret,
                        remaining_quantity=remaining,
                        unit_price=Decimal(
                            str(
                                ln.supplier_invoice_unit_price
                                if ln.supplier_invoice_unit_price is not None
                                else (ln.unit_price or 0)
                            ),
                        ),
                        vat_rate_percent=Decimal(
                            str(
                                ln.supplier_invoice_vat_rate_percent
                                if ln.supplier_invoice_vat_rate_percent is not None
                                else (ln.vat_rate_percent or 0)
                            ),
                        ),
                        additional_tax_rate_percent=Decimal(
                            str(
                                ln.supplier_invoice_additional_tax_rate_percent
                                if ln.supplier_invoice_additional_tax_rate_percent is not None
                                else (ln.additional_tax_rate_percent or 0)
                            ),
                        ),
                        branch_id=ln.branch_id,
                        warehouse_id=ln.warehouse_id,
                    ),
                )
                line_no += 1

        return PurchaseReturnableSourceResponse(
            source_purchase_receipt_id=primary_src.id,
            source_document_no=primary_src.document_no,
            source_supplier_invoice_no=primary_src.supplier_purchase_invoice_no,
            source_invoice_date=primary_src.supplier_invoice_date or primary_src.receipt_date,
            partner_id=primary_src.partner_id,
            currency_code=primary_src.currency_code or "TRY",
            lines=lines_payload,
        )

    async def create_and_post_return(
        self,
        body: PurchaseReturnCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> PurchaseReceiptHeader:
        """Tek atışta iade başlığı (RETURN_INV) + 122 stok çıkışı + tedarikçi iade fişi (SAFI); MIA belge no yok."""
        if not body.lines:
            raise ERPException(status_code=400, detail="En az bir iade satırı girilmelidir.")

        requested_source_ids: list[uuid.UUID] = []
        for sid in body.source_purchase_receipt_ids or []:
            if sid not in requested_source_ids:
                requested_source_ids.append(sid)
        if body.source_purchase_receipt_id not in requested_source_ids:
            requested_source_ids.insert(0, body.source_purchase_receipt_id)

        requested_headers = await self._header_repo.list_by_ids_with_lines(requested_source_ids)
        if len(requested_headers) != len(requested_source_ids):
            raise ERPException(status_code=404, detail="Kaynak SAF belgesi bulunamadı.")

        source_headers: list[PurchaseReceiptHeader] = []
        seen_source_headers: set[uuid.UUID] = set()
        for requested_header in requested_headers:
            expanded = [requested_header]
            if requested_header.supplier_purchase_invoice_group_id is not None:
                expanded = await self._header_repo.list_supplier_invoice_group(
                    requested_header.supplier_purchase_invoice_group_id,
                )
                if not expanded:
                    expanded = [requested_header]
            for h in expanded:
                if h.id in seen_source_headers:
                    continue
                seen_source_headers.add(h.id)
                source_headers.append(h)

        src = source_headers[0]
        for h in source_headers:
            if (h.kind or RECEIPT_KIND_STANDARD).upper() != RECEIPT_KIND_STANDARD:
                raise ERPException(
                    status_code=400,
                    detail="Yalnızca standart mal kabul (SAF) belgeleri için iade açılabilir.",
                )
            if (h.status or "").lower() != "posted":
                raise ERPException(
                    status_code=400,
                    detail="İade için kaynak SAF post edilmiş olmalıdır.",
                )
            if not (h.supplier_purchase_invoice_no or "").strip():
                raise ERPException(
                    status_code=400,
                    detail="İade için kaynak SAF'a tedarikçi alış faturası girilmiş olmalıdır.",
                )
            if h.partner_id is None:
                raise ERPException(
                    status_code=400,
                    detail="Kaynak SAF'ta tedarikçi (cari) tanımlı değil.",
                )
            for ln in h.lines:
                if ln.warehouse_id is None:
                    raise ERPException(
                        status_code=400,
                        detail="Kaynak mal kabul satırında giriş deposu tanımlı değil.",
                    )
            if h.partner_id != src.partner_id:
                raise ERPException(
                    status_code=400,
                    detail="Tek iade faturasında yalnız aynı tedarikçiye ait SAF belgeleri birleştirilebilir.",
                )
            if (h.currency_code or "TRY").strip().upper() != (src.currency_code or "TRY").strip().upper():
                raise ERPException(
                    status_code=400,
                    detail="Tek iade faturasında yalnız aynı para birimindeki SAF belgeleri birleştirilebilir.",
                )

        await self._ensure_single_branch_across_receipt_headers(source_headers)

        partner = await self._partner_repo.get_by_id(src.partner_id)
        if not partner or not partner.is_supplier:
            raise ERPException(
                status_code=400,
                detail="Tedarikçi cari kaydı bulunamadı veya tedarikçi rolü yok.",
            )

        # Aynı kaynak SAF için aynı tedarikçi iade fatura no tek kez kullanılabilir.
        inv_no = body.supplier_purchase_invoice_no.strip()
        for source_header in source_headers:
            existing = await self._header_repo.list_returns_referencing_source_header(
                source_header.id,
                limit=200,
            )
            for ex in existing:
                if (ex.supplier_purchase_invoice_no or "").strip().lower() == inv_no.lower():
                    raise ERPException(
                        status_code=409,
                        detail="Bu kaynak SAF için aynı tedarikçi iade fatura no zaten kayıtlı.",
                    )

        # Cap kontrolü: zaten iade edilmiş + bu istekteki miktar <= faturadaki miktar.
        already_by_header = {
            h.id: await self._header_repo.cumulative_returned_qty_by_source_line(h.id)
            for h in source_headers
        }
        src_lines_by_id = {ln.id: ln for h in source_headers for ln in h.lines}

        def _hdr_created_ts(hd: PurchaseReceiptHeader) -> float:
            ts = hd.created_at
            if ts is None:
                return 0.0
            try:
                return ts.timestamp()
            except Exception:
                return 0.0

        src_line_order = {
            ln.id: (_hdr_created_ts(h), str(h.id), ln.line_no)
            for h in source_headers
            for ln in h.lines
        }
        eps = Decimal("0.0001")
        per_request: dict[uuid.UUID, Decimal] = {}
        for li in body.lines:
            sid = li.source_purchase_receipt_line_id
            if sid in per_request:
                raise ERPException(
                    status_code=400,
                    detail="Aynı kaynak satır birden fazla iade satırında yer alamaz.",
                )
            if sid not in src_lines_by_id:
                raise ERPException(
                    status_code=400,
                    detail="İade satırı kaynak SAF satırına ait değil.",
                )
            qty = Decimal(str(li.quantity or 0))
            if qty <= 0:
                raise ERPException(
                    status_code=400,
                    detail="İade miktarı pozitif olmalıdır.",
                )
            per_request[sid] = qty

        for sid, qty in per_request.items():
            source_line = src_lines_by_id[sid]
            invoiced = Decimal(str(source_line.quantity or 0))
            already = already_by_header.get(source_line.header_id, {})
            already_qty = Decimal(str(already.get(sid, Decimal("0"))))
            remaining = invoiced - already_qty
            if qty - remaining > eps:
                raise ERPException(
                    status_code=409,
                    detail=(
                        "İade miktarı kaynak satırın kalan iade tavanını aşıyor "
                        f"(kalan: {remaining})."
                    ),
                )

        # İade fatura başlığı (RETURN_INV): kaynak SAF'a bağlı; ayrı MIA ``document_no`` atanmaz.
        header = PurchaseReceiptHeader(
            partner_id=src.partner_id,
            receipt_date=body.receipt_date,
            status="draft",
            currency_code=(src.currency_code or "TRY").strip().upper()[:3] or "TRY",
            kind=RECEIPT_KIND_RETURN_INVOICE_ONLY,
            source_purchase_receipt_id=src.id,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()

        # Satırları sırala: kaynak satır numarasına göre.
        sorted_lines = sorted(
            body.lines,
            key=lambda x: src_line_order[x.source_purchase_receipt_line_id],
        )
        for i, li in enumerate(sorted_lines, start=1):
            src_line = src_lines_by_id[li.source_purchase_receipt_line_id]
            qty = Decimal(str(li.quantity))
            unit_price = Decimal(
                str(
                    src_line.supplier_invoice_unit_price
                    if src_line.supplier_invoice_unit_price is not None
                    else (src_line.unit_price or 0)
                ),
            )
            line_amount = (qty * unit_price).quantize(Decimal("0.0001"))
            raw_vat = (
                src_line.supplier_invoice_vat_rate_percent
                if src_line.supplier_invoice_vat_rate_percent is not None
                else src_line.vat_rate_percent
            )
            raw_otv = (
                src_line.supplier_invoice_additional_tax_rate_percent
                if src_line.supplier_invoice_additional_tax_rate_percent is not None
                else src_line.additional_tax_rate_percent
            )
            try:
                vat_pct = Decimal(str(raw_vat)) if raw_vat is not None else Decimal("0")
            except Exception:
                vat_pct = Decimal("0")
            try:
                otv_pct = Decimal(str(raw_otv)) if raw_otv is not None else Decimal("0")
            except Exception:
                otv_pct = Decimal("0")

            if src_line.warehouse_id is None:
                raise ERPException(status_code=400, detail="Kaynak mal kabul satırında giriş deposu tanımlı değil.")

            line = PurchaseReceiptLine(
                header_id=header.id,
                line_no=i,
                material_id=src_line.material_id,
                unit_of_measure_id=src_line.unit_of_measure_id,
                quantity=qty,
                unit_price=unit_price,
                line_amount=line_amount,
                vat_rate_percent=vat_pct,
                additional_tax_rate_percent=otv_pct,
                purchase_order_line_id=None,
                source_purchase_receipt_line_id=src_line.id,
                branch_id=src_line.branch_id,
                warehouse_id=src_line.warehouse_id,
            )
            self._session.add(line)
        await self._session.flush()

        # Async ORM: `header.lines` koleksiyonu yalnızca header_id ile eklenen satırlarda
        # dolmayabilir; sorted(header.lines) lazy load tetikler → MissingGreenlet (500).
        # Mal kabul taslağında olduğu gibi satırları selectinload ile yeniden yükle.
        return_header = await self._header_repo.get_with_lines(header.id)
        if not return_header:
            raise ERPException(
                status_code=500,
                detail="İade belgesi oluşturuldu ancak satırlarla birlikte yeniden yüklenemedi.",
            )

        # 122 stok çıkışı + MAP geri hesaplaması.
        await self._post_purchase_return_lines(return_header, user_id=user_id)

        # Tedarikçi iade fişi (PARTNER_DEBIT yönünde, SUPPLIER_PURCHASE_RETURN_INVOICE).
        await self._register_supplier_return_voucher(return_header, body, user_id=user_id)

        # SAFI- belge numarası ata.
        await self.ensure_saf_document_number(return_header)

        out = await self._header_repo.get_with_lines(return_header.id)
        return out or return_header

    async def _post_purchase_return_lines(
        self,
        header: PurchaseReceiptHeader,
        *,
        user_id: uuid.UUID | None,
    ) -> None:
        """İade satırlarını 122 hareketi ile stoktan düşer, MAP'i etkileyecek negatif fiyat geçmişi
        kaydı yazar ve malzeme MAP'ini yeniden hesaplar.
        """
        lines = sorted(header.lines, key=lambda x: x.line_no)
        material_ids: set[uuid.UUID] = set()
        posted_at = datetime.now(timezone.utc)

        for line in lines:
            mat = await self._mat_repo.get_by_id(line.material_id)
            if not mat:
                raise ERPException(
                    status_code=400,
                    detail="İade satırında malzeme bulunamadı.",
                )
            if not mat.stock_management_enabled:
                raise ERPException(
                    status_code=400,
                    detail=f"Malzeme stok yönetimi kapalı: {mat.material_number}",
                )

            # 122 stok çıkışı (kaynak deposu kullanılır).
            if line.warehouse_id is None:
                raise ERPException(status_code=400, detail="İade satırında giriş deposu tanımlı değil.")
            movement = await self._stock.post_purchase_return_122(
                material_id=line.material_id,
                quantity=Decimal(str(line.quantity)),
                unit_of_measure_id=line.unit_of_measure_id,
                warehouse_id=line.warehouse_id,
                reference_id=line.id,
                reference_type=PURCHASE_RETURN_LINE_REF,
                user_id=user_id,
            )
            line.stock_movement_id = movement.id

            # Fiyat geçmişine negatif miktar kaydı; MAP yeniden hesaplama bu kayıtları görür.
            doc_note = (
                f"Satınalma iade {header.document_no.strip()}"
                if header.document_no and header.document_no.strip()
                else f"Satınalma fatura iadesi ({str(header.id)[:8]}…)"
            )
            await record_purchase_receipt_line(
                self._session,
                material_id=line.material_id,
                receipt_date=header.receipt_date,
                unit_price=Decimal(str(line.unit_price)),
                currency_code=(header.currency_code or "TRY").strip().upper()[:3],
                receipt_line_id=line.id,
                partner_id=header.partner_id,
                quantity=-Decimal(str(line.quantity)),
                moving_average_after=Decimal(
                    str(mat.average_purchase_unit_price or mat.purchase_price or 0)
                ),
                document_note=doc_note[:500],
                created_by=user_id,
            )
            material_ids.add(line.material_id)

        header.status = "posted"
        header.posted_at = posted_at
        await self._session.flush()
        # MAP'i mevcut fiyat geçmişine göre yeniden hesapla; iade hareketleri sayesinde dengelenir.
        await self._refresh_material_purchase_aggregates(material_ids)

    async def _register_supplier_return_voucher(
        self,
        header: PurchaseReceiptHeader,
        body: PurchaseReturnCreate,
        *,
        user_id: uuid.UUID | None,
    ) -> None:
        """SUPPLIER_PURCHASE_RETURN_INVOICE türünde otomatik fiş — yön borç (tedarikçi alacağını azaltır)."""
        lines = sorted(header.lines, key=lambda x: x.line_no)
        if not lines:
            raise ERPException(status_code=400, detail="İade belgesinde satır yok.")

        gross = self._receipt_gross_for_supplier_voucher(lines)
        taxable_total = sum(
            (Decimal(str(ln.line_amount or 0)) for ln in lines),
            Decimal("0"),
        )
        vat_total = sum(
            (
                Decimal(str(ln.line_amount or 0))
                * Decimal(str(ln.vat_rate_percent or 0))
                / Decimal("100")
                for ln in lines
            ),
            Decimal("0"),
        )
        otv_total = sum(
            (
                Decimal(str(ln.line_amount or 0))
                * Decimal(str(ln.additional_tax_rate_percent or 0))
                / Decimal("100")
                for ln in lines
            ),
            Decimal("0"),
        )

        if gross <= Decimal("0"):
            raise ERPException(
                status_code=400,
                detail="İade fişi için toplam tutar sıfır veya negatif; satırları kontrol edin.",
            )

        # İade voucher'ı her grup için ayrı taxable/vat/otv hesaplar; yukarıdaki toplamlar yalnız `gross > 0` validasyonu için.

        default_branch = await AccountingSetupService(self._session).get_default_branch()
        if not default_branch:
            raise ERPException(
                status_code=400,
                detail="Varsayılan şube bulunamadı; tedarikçi iade fişi oluşturulamadı.",
            )

        fx, cur = await self._resolve_fx_for_receipt(
            currency_code=header.currency_code,
            invoice_date=body.invoice_date,
            body_fx=body.fx_rate,
        )

        from datetime import timedelta as _td

        resolved_due_date = body.due_date
        if resolved_due_date is None and body.payment_term_days is not None:
            try:
                resolved_due_date = body.invoice_date + _td(days=int(body.payment_term_days))
            except (TypeError, ValueError):
                resolved_due_date = None

        marker = self._supplier_purchase_return_invoice_marker(header.id)
        inv_doc_kind = body.supplier_invoice_doc_kind or "INVOICE_RETURN"

        header.supplier_purchase_invoice_no = body.supplier_purchase_invoice_no.strip()
        header.supplier_invoice_date = body.invoice_date
        await self._session.flush()

        line_groups: defaultdict[uuid.UUID, list[PurchaseReceiptLine]] = defaultdict(list)
        for ln in lines:
            bid = default_branch.id
            if ln.warehouse_id:
                wh_ent = await self._wh_repo.get_by_id(ln.warehouse_id)
                if wh_ent and wh_ent.branch_id:
                    bid = wh_ent.branch_id
            line_groups[bid].append(ln)

        vsvc = VoucherEntryService(self._session)
        for branch_id, group_lines in line_groups.items():
            group_gross = self._receipt_gross_for_supplier_voucher(group_lines)
            group_taxable = sum((Decimal(str(ln.line_amount or 0)) for ln in group_lines), Decimal("0"))
            group_vat = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.vat_rate_percent or 0))
                    / Decimal("100")
                    for ln in group_lines
                ),
                Decimal("0"),
            )
            group_otv = sum(
                (
                    Decimal(str(ln.line_amount or 0))
                    * Decimal(str(ln.additional_tax_rate_percent or 0))
                    / Decimal("100")
                    for ln in group_lines
                ),
                Decimal("0"),
            )
            group_vat_rate = (group_vat / group_taxable * Decimal("100")).quantize(Decimal("0.01")) if group_taxable > 0 else None
            group_otv_rate = (group_otv / group_taxable * Decimal("100")).quantize(Decimal("0.01")) if group_taxable > 0 else None
            voucher_body = VoucherEntryCreate(
                branch_id=branch_id,
                voucher_type="SUPPLIER_PURCHASE_RETURN_INVOICE",
                # PI (satınalma fatura alacağı) ile aynı yapı alanları; seri kodu ile ayrışır (PRI).
                series_code="PRI",
                fiscal_year=body.invoice_date.year,
                document_date=body.invoice_date,
                total_money=TotalMoneyIn(
                    currency_code=cur,
                    fx_rate=fx,
                    amount_local=group_gross,
                ),
                partner_id=header.partner_id,
                header_text=marker,
                supplier_invoice_no=header.supplier_purchase_invoice_no,
                supplier_invoice_date=body.invoice_date,
                supplier_invoice_doc_kind=inv_doc_kind,
                payment_term_days=body.payment_term_days,
                due_date=resolved_due_date,
                taxable_amount=group_taxable.quantize(Decimal("0.01")) if group_taxable > 0 else None,
                vat_rate=group_vat_rate,
                otv_rate=group_otv_rate,
                gross_amount=group_gross,
                linked_purchase_receipt_id=header.id,
            )
            try:
                await vsvc.create_posted(voucher_body, user_id=user_id)
            except ValueError as exc:
                raise ERPException(
                    status_code=400,
                    detail=f"Tedarikçi iade fişi oluşturulamadı: {exc}",
                ) from exc

    async def delete_return(
        self,
        header_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> None:
        """İade belgesi: önce voucher iptal+sil, ardından 122 hareketleri 123 ile geri al, MAP yenile, başlığı sil."""
        header = await self._header_repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="İade belgesi bulunamadı.")
        if (header.kind or RECEIPT_KIND_STANDARD).upper() not in PURCHASE_HEADER_RETURN_KINDS:
            raise ERPException(
                status_code=400,
                detail="Bu uç yalnızca satınalma iade belgeleri (RETURN / RETURN_INV) için kullanılır.",
            )
        if (header.status or "").lower() != "posted":
            raise ERPException(
                status_code=400,
                detail="Yalnızca post edilmiş iade belgeleri silinebilir.",
            )

        vsvc = VoucherEntryService(self._session)
        vids = await self._voucher_ids_for_supplier_purchase_return_invoice(header.id)
        for vid in vids:
            try:
                await vsvc.cancel(vid)
                await vsvc.delete_voucher(vid)
            except ValueError as exc:
                raise ERPException(status_code=400, detail=str(exc)) from exc

        lines = sorted(header.lines, key=lambda x: x.line_no)
        line_ids = [ln.id for ln in lines]
        material_ids: set[uuid.UUID] = {ln.material_id for ln in lines}
        for line in lines:
            if line.stock_movement_id is None:
                raise ERPException(
                    status_code=409,
                    detail="İade satırlarında stok hareketi eksik; manuel müdahale gerekir.",
                )
            await self._stock.reverse_purchase_return_122(
                original_movement_122_id=line.stock_movement_id,
                user_id=user_id,
            )

        # İadeye ait fiyat geçmişi kayıtlarını da sil; MAP yeniden hesaplanırken sapma olmasın.
        await self._session.execute(
            delete(MaterialPriceHistory).where(
                MaterialPriceHistory.entry_kind == "purchase_receipt_line",
                MaterialPriceHistory.reference_id.in_(line_ids),
            ),
        )
        await self._refresh_material_purchase_aggregates(material_ids)

        await self._session.delete(header)
        await self._session.flush()
