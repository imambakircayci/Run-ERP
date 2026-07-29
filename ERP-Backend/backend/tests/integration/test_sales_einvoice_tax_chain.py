"""Gerçek DB entegrasyon testi — satış faturası vergi zinciri (ÖTV + tevkifat).

Throwaway tenant şeması içinde: malzeme (ÖTV oranı+kodu, tevkifat kodu) + cari + şube seed edilir,
`SalesInvoiceService.create_standalone_draft` çağrılır ve GERÇEK DB'de:
  1) fatura satırında ÖTV/tevkifat kodu snapshot'ı doğrulanır (oluşturma yolu boşluğu),
  2) yüklenen fatura+cari ile sales_to_ubl→build_invoice_ubl UBL üretimi doğrulanır
     (TEVKIFAT tipi, ÖTV 0071, tevkifat 624, şubeden gönderen).

Gereksinim: INTEGRATION_DATABASE_URL (postgresql+asyncpg://...). Yoksa skip.
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

import app.models  # noqa: F401 — TenantBase.metadata dolsun
from app.db.base import TenantBase
from app.models.finance.branch import Branch
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.unit_of_measure import UnitOfMeasure
from app.models.partner import Partner
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_invoice_line import SalesInvoiceLine
from app.schemas.sales import SalesInvoiceStandaloneLineInput, SalesInvoiceStandaloneUpsert
from app.services.accounting_setup_service import AccountingSetupService
from app.services.ebelge_sales_service import build_supplier_party, sales_to_ubl
from app.services.ebelge_ubl import build_invoice_ubl
from app.services.sales_invoice_service import SalesInvoiceService

pytestmark = pytest.mark.integration


@pytest.mark.asyncio
async def test_standalone_invoice_otv_tevkifat_snapshot_and_ubl(integration_engine) -> None:
    schema = f"tenant_{uuid.uuid4().hex[:12]}"
    try:
        # 1) Tenant şeması + tüm tenant tabloları (modellerden — yeni kolonlar dahil, alembic gerekmez).
        async with integration_engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.execute(text(f'SET search_path TO "{schema}"'))
            await conn.run_sync(TenantBase.metadata.create_all)

        factory = async_sessionmaker(integration_engine, expire_on_commit=False, class_=AsyncSession)
        async with factory() as session:
            await session.execute(text(f'SET search_path TO "{schema}", public'))
            # search_path teyidi
            sp = (await session.execute(text("SHOW search_path"))).scalar_one()
            assert schema in sp, f"search_path beklenmedik: {sp!r}"

            uom = UnitOfMeasure(id=uuid.uuid4(), code="ADET", name="Adet", international_code="NIU", is_active=True)
            branch = Branch(
                id=uuid.uuid4(), code="MERKEZ", name="Merkez", is_active=True, is_default=True, sort_order=0,
                legal_name="BİZ SANAYİ VE TİCARET A.Ş.", tax_office="Boğaziçi Kurumlar",
                address_line="Atatürk OSB 10. Cad. No:5", city="İzmir", district="Çiğli",
                postal_code="35620", country="TR",
            )
            material = MaterialMaster(
                id=uuid.uuid4(), material_number="HZM-NAKLIYE", name="Yük Taşımacılığı Hizmeti",
                material_type="HIZMET", procurement_type="DAHILI", base_unit_of_measure_id=uom.id,
                sales_price=1000, vat_rate=20,
                special_consumption_tax_rate=10, special_consumption_tax_code="0071",  # ÖTV oranı + kodu
                withholding_tax_code="624",  # KDV tevkifatı (2/10)
                is_active=True,
            )
            partner = Partner(
                id=uuid.uuid4(), code="C-0001", partner_type="ORGANIZATION", status="ACTIVE",
                legal_name="MÜŞTERİ TEKSTİL A.Ş.", country="TR", tax_id="1234567890", tax_office="Konak VD",
                addresses=[{
                    "label": "Merkez", "address_type": "INVOICE", "city": "İzmir", "district": "Konak",
                    "line1": "Bağdat Cd. 1", "postal_code": "35000", "is_default_invoice": True,
                }],
                contacts=[], is_customer=True,
            )
            session.add(uom)
            await session.flush()  # UoM önce (material FK'si için)
            session.add_all([branch, material, partner])
            await session.flush()

            # 2) Serbest fatura taslağı — servis üzerinden (gerçek snapshot yolu)
            data = SalesInvoiceStandaloneUpsert(
                partner_id=partner.id, invoice_date=date(2026, 7, 25),
                lines=[SalesInvoiceStandaloneLineInput(
                    line_no=1, material_id=material.id, unit_of_measure_id=uom.id,
                    quantity=Decimal("1"), unit_price=Decimal("1000"),
                    vat_rate=Decimal("20"), otv_rate=Decimal("10"),
                )],
            )
            svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
            header = await svc.create_standalone_draft(data)

            # 3) DB'DEN satırı çek → snapshot doğrula (oluşturma yolu boşluğu kapandı mı)
            line = (
                await session.execute(
                    select(SalesInvoiceLine).where(SalesInvoiceLine.header_id == header.id),
                )
            ).scalar_one()
            assert line.otv_tax_type_code == "0071", "ÖTV kodu malzemeden faturaya snapshot olmadı"
            assert line.withholding_tax_code == "624", "tevkifat kodu snapshot olmadı"
            assert Decimal(str(line.otv_rate)) == Decimal("10")

            # 4) Yüklenip UBL üret (gerçek DB nesneleriyle)
            loaded = (
                await session.execute(
                    select(SalesInvoiceHeader)
                    .where(SalesInvoiceHeader.id == header.id)
                    .options(selectinload(SalesInvoiceHeader.lines)),
                )
            ).scalar_one()
            partner_obj = await session.get(Partner, partner.id)
            default_branch = await AccountingSetupService(session).get_default_branch()
            assert default_branch is not None and default_branch.legal_name == "BİZ SANAYİ VE TİCARET A.Ş."

            supplier = build_supplier_party(vkn="9999999999", branch=default_branch, fallback_name="Yedek")
            inv = sales_to_ubl(
                header=loaded, partner=partner_obj, supplier=supplier, profile="TEMELFATURA",
                invoice_id="AAA2026000000001", uom_codes={uom.id: "NIU"},
            )
            xml = build_invoice_ubl(inv)

            # tevkifatlı → belge tipi TEVKIFAT
            assert inv.invoice_type_code == "TEVKIFAT"
            # ÖTV 0071 + KDV 0015 + tevkifat 624 kodları UBL'de
            assert "<cbc:TaxTypeCode>0071</cbc:TaxTypeCode>" in xml
            assert "<cbc:TaxTypeCode>624</cbc:TaxTypeCode>" in xml
            # gönderen bilgisi şubeden
            sp = xml.split("AccountingSupplierParty")[1].split("AccountingCustomerParty")[0]
            assert "BİZ SANAYİ VE TİCARET A.Ş." in sp and "Çiğli" in sp and "35620" in sp
            # net 1000, ÖTV %10=100, KDV matrahı 1100, KDV %20=220, tevkifat 624(2/10)=44 → ödenecek 1276
            assert '<cbc:PayableAmount currencyID="TRY">1276.00</cbc:PayableAmount>' in xml

            await session.rollback()
    finally:
        async with integration_engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))


@pytest.mark.asyncio
async def test_material_patch_otv_rate_requires_code(integration_engine) -> None:
    """MaterialPatch'te 'ÖTV oranı>0 ⇒ kod zorunlu' guard'ı (efektif değer) — düzenleme yolu tuzağı."""
    from app.core.exceptions import ERPException
    from app.schemas.material import MaterialPatch
    from app.services.material_service import MaterialService

    schema = f"tenant_{uuid.uuid4().hex[:12]}"
    try:
        async with integration_engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.execute(text(f'SET search_path TO "{schema}"'))
            await conn.run_sync(TenantBase.metadata.create_all)

        factory = async_sessionmaker(integration_engine, expire_on_commit=False, class_=AsyncSession)
        async with factory() as session:
            await session.execute(text(f'SET search_path TO "{schema}", public'))
            uom = UnitOfMeasure(id=uuid.uuid4(), code="ADET", name="Adet", international_code="NIU", is_active=True)
            mat = MaterialMaster(
                id=uuid.uuid4(), material_number="M-OTV-PATCH", name="ÖTV patch test",
                material_type="finished_good", procurement_type="production",
                base_unit_of_measure_id=uom.id, sales_price=100, vat_rate=20,
                special_consumption_tax_rate=0, special_consumption_tax_code=None, is_active=True,
            )
            session.add(uom)
            await session.flush()
            session.add(mat)
            await session.flush()

            svc = MaterialService(session)
            # (1) oran>0, kod yok → 400 (tuzak engellenir)
            with pytest.raises(ERPException):
                await svc.patch(mat.id, MaterialPatch(special_consumption_tax_rate=Decimal("18")))
            # (2) oran>0 + kod → geçer
            await svc.patch(mat.id, MaterialPatch(
                special_consumption_tax_rate=Decimal("18"), special_consumption_tax_code="0071",
            ))
            refreshed = await session.get(MaterialMaster, mat.id)
            assert refreshed.special_consumption_tax_code == "0071"
            # (3) sadece ad değişikliği (oran 0) → guard tetiklenmez
            await svc.patch(mat.id, MaterialPatch(name="Yeni ad"))

            await session.rollback()
    finally:
        async with integration_engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
