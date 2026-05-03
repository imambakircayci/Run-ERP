"""Mal kabul belgesi: taslak oluşturma ve post (101 + MAP / son alış)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.core.procurement_constants import PURCHASE_RECEIPT_LINE_REF
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.material_price_history import MaterialPriceHistory
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.repositories.purchase_order_repository import PurchaseOrderLineRepository
from app.repositories.purchase_receipt_repository import PurchaseReceiptRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.procurement import PurchaseReceiptCreate, RegisterSupplierPurchaseInvoice, RegisterSupplierPurchaseInvoiceLine
from app.schemas.voucher_entry import TotalMoneyIn, VoucherEntryCreate
from app.services.accounting_setup_service import AccountingSetupService
from app.services.tcmb_exchange_rate_service import TcmbExchangeRateService
from app.services.voucher_entry_service import VoucherEntryService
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

    async def _assign_mak_document_number(self, header: PurchaseReceiptHeader) -> None:
        """Taslak / yeni: ``MAK-YYYY-NNNNNN`` (mevcut koda eş: ``ensure_mak``)."""
        await self.ensure_mak_document_number(header)

    async def ensure_mak_document_number(self, header: PurchaseReceiptHeader) -> bool:
        """Boş ``document_no`` için ``MAK-YYYY-NNNNNN``."""
        if (header.document_no or "").strip():
            return False
        y = int(header.receipt_date.year)
        prefix = f"MAK-{y}-"
        stmt = select(PurchaseReceiptHeader.document_no).where(
            PurchaseReceiptHeader.document_no.isnot(None),
            PurchaseReceiptHeader.document_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        next_n = max_numeric_suffix([d[0] for d in res.all()], prefix) + 1
        header.document_no = procurement_doc_number("MAK", y, next_n)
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
        """Boş ``SAF-`` için atama: yalnızca ``posted`` ve tedarikçi fatura no kayıtlı iken (mal kabul postunda değil)."""
        if (header.purchase_invoice_document_no or "").strip():
            return False
        if (header.status or "").lower() != "posted":
            return False
        if not (header.supplier_purchase_invoice_no or "").strip():
            return False
        y = int(header.receipt_date.year)
        prefix = f"SAF-{y}-"
        stmt = select(PurchaseReceiptHeader.purchase_invoice_document_no).where(
            PurchaseReceiptHeader.purchase_invoice_document_no.isnot(None),
            PurchaseReceiptHeader.purchase_invoice_document_no.like(f"{prefix}%"),
        )
        res = await self._session.execute(stmt)
        next_n = max_numeric_suffix([d[0] for d in res.all() if d[0]], prefix) + 1
        header.purchase_invoice_document_no = procurement_doc_number("SAF", y, next_n)
        await self._session.flush()
        return True

    async def ensure_header_document_numbers(self, header: PurchaseReceiptHeader) -> None:
        """Listeden / GET: eksik ``MAK-``; ``SAF-`` yalnızca tedarikçi faturası no varsa (kayıtta atanır)."""
        await self.ensure_mak_document_number(header)
        await self._reconcile_saf_with_supplier_invoice(header)
        await self.ensure_saf_document_number(header)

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
        await self._assign_mak_document_number(header)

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
    ) -> list[PurchaseReceiptHeader]:
        return await self._header_repo.list_recent(
            skip=skip,
            limit=limit,
            partner_id=partner_id,
            status=status,
            has_supplier_purchase_invoice=has_supplier_purchase_invoice,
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
                # Teslim fazlasına izin verilir; `received_quantity` sipariş miktarını aşabilir. Başlık durumu
                # `compute_status_from_lines` içinde rec >= ord ile kapanır.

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
    ) -> PurchaseReceiptHeader:
        """Tedarikçi fatura no + PARTNER_CREDIT cari fişi (satış faturasındaki PARTNER_DEBIT ile simetrik)."""
        inv_no = body.supplier_purchase_invoice_no.strip()
        if not inv_no:
            raise ERPException(status_code=400, detail="Fatura numarası zorunludur.")

        header = await self._header_repo.get_with_lines(header_id)
        if not header:
            raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
        if (header.status or "").lower() != "posted":
            raise ERPException(status_code=400, detail="Yalnızca post edilmiş mal kabul belgeleri için tedarikçi faturası girilebilir.")

        if header.partner_id is None:
            raise ERPException(status_code=400, detail="Mal kabulde tedarikçi (cari) tanımlı değil.")

        partner = await self._partner_repo.get_by_id(header.partner_id)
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
            if not (header.supplier_purchase_invoice_no or "").strip():
                header.supplier_purchase_invoice_no = inv_no
                await self._session.flush()
            await self.ensure_saf_document_number(header)
            out = await self._header_repo.get_with_lines(header_id)
            return out or header

        if (header.supplier_purchase_invoice_no or "").strip():
            await self.ensure_saf_document_number(header)
            out = await self._header_repo.get_with_lines(header_id)
            return out or header

        lines = sorted(header.lines, key=lambda x: x.line_no)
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

        # Matrah-ağırlıklı efektif oranlar (karışık oranlı belgelerde tek bir özet oran üretir).
        if taxable_total > Decimal("0"):
            effective_vat_rate = (vat_total / taxable_total * Decimal("100")).quantize(Decimal("0.01"))
            effective_otv_rate = (otv_total / taxable_total * Decimal("100")).quantize(Decimal("0.01"))
        else:
            effective_vat_rate = None
            effective_otv_rate = None
        taxable_amount_q = taxable_total.quantize(Decimal("0.01")) if taxable_total > 0 else None

        branch = await AccountingSetupService(self._session).get_default_branch()
        if not branch:
            raise ERPException(
                status_code=400,
                detail="Varsayılan şube bulunamadı; tedarikçi cari fişi oluşturulamadı.",
            )

        fx, cur = await self._resolve_fx_for_receipt(
            currency_code=header.currency_code,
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

        voucher_body = VoucherEntryCreate(
            branch_id=branch.id,
            voucher_type="SUPPLIER_PURCHASE_INVOICE",
            series_code="PI",
            fiscal_year=body.invoice_date.year,
            document_date=body.invoice_date,
            total_money=TotalMoneyIn(
                currency_code=cur,
                fx_rate=fx,
                amount_local=gross,
            ),
            partner_id=header.partner_id,
            header_text=marker,
            supplier_invoice_no=inv_no,
            supplier_invoice_date=body.invoice_date,
            supplier_invoice_doc_kind=inv_doc_kind,
            payment_term_days=body.payment_term_days,
            due_date=resolved_due_date,
            taxable_amount=taxable_amount_q,
            vat_rate=effective_vat_rate,
            otv_rate=effective_otv_rate,
            gross_amount=gross,
            linked_purchase_receipt_id=header.id,
        )
        try:
            await VoucherEntryService(self._session).create_posted(voucher_body, user_id=user_id)
        except ValueError as exc:
            raise ERPException(status_code=400, detail=f"Tedarikçi cari fişi oluşturulamadı: {exc}") from exc

        header.supplier_purchase_invoice_no = inv_no
        header.supplier_invoice_date = body.invoice_date
        await self.ensure_saf_document_number(header)
        await self._session.flush()
        out = await self._header_repo.get_with_lines(header.id)
        return out or header

    @staticmethod
    def _supplier_purchase_invoice_marker(receipt_id: uuid.UUID) -> str:
        return f"AUTO_SUPPLIER_PURCHASE_INVOICE:{receipt_id}"

    async def _voucher_id_for_supplier_purchase_invoice(self, receipt_id: uuid.UUID) -> uuid.UUID | None:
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
            .limit(1),
        )
        return result.scalar_one_or_none()

    async def _has_supplier_purchase_invoice_lock(self, header: PurchaseReceiptHeader) -> bool:
        if (header.supplier_purchase_invoice_no or "").strip():
            return True
        vid = await self._voucher_id_for_supplier_purchase_invoice(header.id)
        return vid is not None

    async def _refresh_material_purchase_aggregates(self, material_ids: set[uuid.UUID]) -> None:
        for mid in material_ids:
            mat = await self._session.get(MaterialMaster, mid)
            if not mat:
                continue
            last_stmt = (
                select(MaterialPriceHistory)
                .where(
                    MaterialPriceHistory.material_id == mid,
                    MaterialPriceHistory.source == "PURCHASE_RECEIPT",
                    MaterialPriceHistory.entry_kind == "purchase_receipt_line",
                )
                .order_by(
                    MaterialPriceHistory.effective_date.desc(),
                    MaterialPriceHistory.created_at.desc(),
                )
                .limit(1)
            )
            r = (await self._session.execute(last_stmt)).scalars().first()
            if r is not None:
                mx = r.moving_average_unit_price
                uu = r.unit_price
                mat.average_purchase_unit_price = float(mx) if mx is not None else float(uu)
                mat.last_purchase_unit_price = float(uu)
                mat.last_purchase_at = r.created_at
            else:
                if mat.purchase_price is not None:
                    mat.average_purchase_unit_price = float(mat.purchase_price)
                else:
                    mat.average_purchase_unit_price = None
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
        if await self._has_supplier_purchase_invoice_lock(header):
            raise ERPException(
                status_code=409,
                detail="Tedarikçi faturası / cari fişi kaydı varken mal kabul silinemez; önce tedarikçi faturası kaydını kaldırın.",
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

        vid = await self._voucher_id_for_supplier_purchase_invoice(header_id)
        if vid is None and not (header.supplier_purchase_invoice_no or "").strip():
            raise ERPException(
                status_code=400,
                detail="Bu belgede kaldırılacak tedarikçi faturası / cari fişi kaydı yok.",
            )
        vsvc = VoucherEntryService(self._session)
        if vid is not None:
            try:
                await vsvc.cancel(vid)
                await vsvc.delete_voucher(vid)
            except ValueError as exc:
                raise ERPException(status_code=400, detail=str(exc)) from exc
        header.supplier_purchase_invoice_no = None
        header.purchase_invoice_document_no = None
        await self._session.flush()
        out = await self._header_repo.get_with_lines(header.id)
        return out or header
