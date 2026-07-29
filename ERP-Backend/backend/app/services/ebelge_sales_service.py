"""Satış faturasını (sales_invoice_headers) e-Belge (UBL-TR) için hazırlama.

e-Belge modülü, gönderilmeye uygun satış faturalarını listeler ve seçileni NES'e
gönderir. Sonuç `sales_invoice_headers.e_invoice_*` alanlarına yazılır.
"""

from __future__ import annotations

import uuid as uuidlib
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ERPException
from app.core.otv_codes import OTV_CODE_BY_CODE
from app.core.withholding_codes import WITHHOLDING_CODE_BY_CODE
from app.models.inventory.unit_of_measure import UnitOfMeasure
from app.models.partner import Partner
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.services.ebelge_ubl import UblInvoice, UblLine, UblParty, UblReturnRef


# G4 — UBL ülke adı (cbc:Name) Türkçe bekler; cari 2 harfli ISO kodu tutar.
_COUNTRY_NAMES: dict[str, str] = {
    "TR": "Türkiye", "DE": "Almanya", "US": "Amerika Birleşik Devletleri", "GB": "Birleşik Krallık",
    "FR": "Fransa", "IT": "İtalya", "NL": "Hollanda", "ES": "İspanya", "RU": "Rusya",
    "CN": "Çin", "IR": "İran", "IQ": "Irak", "SA": "Suudi Arabistan", "AE": "Birleşik Arap Emirlikleri",
    "AZ": "Azerbaycan", "BG": "Bulgaristan", "GR": "Yunanistan", "RO": "Romanya", "UA": "Ukrayna",
    "BE": "Belçika", "AT": "Avusturya", "CH": "İsviçre", "PL": "Polonya", "SE": "İsveç",
}


def _country_name(code: str | None) -> str:
    c = (code or "").strip().upper()
    if not c:
        return "Türkiye"
    return _COUNTRY_NAMES.get(c, c)


def partner_display_name(p: Partner | None) -> str:
    if p is None:
        return "—"
    if p.legal_name:
        return p.legal_name
    full = " ".join(x for x in [p.first_name, p.last_name] if x).strip()
    return full or p.search_name or "—"


def _pick_invoice_address(addresses: object) -> dict[str, object]:
    """G1 — Fatura adresini seç: önce is_default_invoice, sonra INVOICE tipli, yoksa ilk adres."""
    if not isinstance(addresses, list):
        return {}
    dicts = [a for a in addresses if isinstance(a, dict)]
    if not dicts:
        return {}
    for a in dicts:
        if a.get("is_default_invoice"):
            return a
    for a in dicts:
        # Cari adres JSONB'unda tip anahtarı 'type' (PartnerAddressCreate.type). Bazı eski/harici
        # kayıtlar 'address_type' kullanabilir — ikisini de tara (aksi halde INVOICE dalı ölürdü).
        if str(a.get("type") or a.get("address_type") or "").strip().upper() == "INVOICE":
            return a
    return dicts[0]


def _first_address(p: Partner | None) -> dict[str, str]:
    """Cari'nin fatura adresini UBL PostalAddress alanlarına eşler."""
    if p is None:
        return {}
    a = _pick_invoice_address(p.addresses)
    if not a:
        return {}

    def pick(*keys: str) -> str:
        for k in keys:
            v = a.get(k)
            if isinstance(v, str) and v.strip():
                return v.strip()
        return ""

    return {
        "city": pick("city", "il", "province", "cityName"),
        "district": pick("district", "ilce", "town", "citySubdivision"),
        # G2 — cari 'line1' + 'line2' saklar; posta kodu anahtarı 'postal_code' (snake_case).
        "street": pick("street", "address", "line1", "addressLine", "fullAddress"),
        "building_number": pick("building_number", "buildingNumber", "no", "doorNo"),
        "postal_zone": pick("postal_code", "postal_zone", "postalZone", "zip", "postalCode", "posta_kodu"),
    }


def _line_amounts(line: Any) -> tuple[Decimal, Decimal, Decimal]:
    """(efektif birim fiyat, miktar, kdv oranı) — indirim birim fiyata yansıtılır."""
    qty = Decimal(str(line.quantity or 0))
    price = Decimal(str(line.unit_price or 0))
    gross = qty * price
    disc = Decimal("0")
    if line.line_discount_amount:
        disc = Decimal(str(line.line_discount_amount))
    elif line.line_discount_percent:
        disc = gross * Decimal(str(line.line_discount_percent)) / Decimal("100")
    net = gross - disc
    eff_price = (net / qty) if qty else net
    return eff_price, qty, Decimal(str(line.vat_rate or 0))


async def list_sendable(session: AsyncSession, *, limit: int = 100) -> list[dict[str, Any]]:
    """Gönderilmeye uygun (POSTED + henüz e-fatura yapılmamış) satış faturaları."""
    stmt = (
        select(SalesInvoiceHeader)
        .where(SalesInvoiceHeader.status == "POSTED")
        .options(selectinload(SalesInvoiceHeader.lines))
        .order_by(SalesInvoiceHeader.invoice_date.desc())
        .limit(limit)
    )
    headers = list((await session.execute(stmt)).scalars().all())
    partner_ids = {h.partner_id for h in headers}
    partners: dict[uuidlib.UUID, Partner] = {}
    if partner_ids:
        prows = (await session.execute(select(Partner).where(Partner.id.in_(partner_ids)))).scalars().all()
        partners = {p.id: p for p in prows}

    items: list[dict[str, Any]] = []
    for h in headers:
        p = partners.get(h.partner_id)
        gross = Decimal("0")
        for ln in h.lines:
            eff, qty, vat = _line_amounts(ln)
            net = eff * qty
            gross += net + (net * vat / Decimal("100"))
        items.append(
            {
                "id": str(h.id),
                "document_no": h.document_no or "—",
                "invoice_date": h.invoice_date.isoformat() if h.invoice_date else None,
                "partner_name": partner_display_name(p),
                "partner_vkn": (p.tax_id if p else None) or "—",
                "amount": f"{gross.quantize(Decimal('0.01')):,.2f} ₺".replace(",", "X").replace(".", ",").replace("X", "."),
                "currency": h.currency_code,
                "line_count": len(h.lines),
                "e_invoice_status": h.e_invoice_status,
                "e_invoice_uuid": h.e_invoice_uuid,
                "already_sent": bool(h.e_invoice_uuid),
            }
        )
    return items


async def load_invoice(session: AsyncSession, invoice_id: str) -> tuple[SalesInvoiceHeader, Partner | None] | None:
    try:
        iid = uuidlib.UUID(invoice_id)
    except ValueError:
        return None
    stmt = (
        select(SalesInvoiceHeader)
        .where(SalesInvoiceHeader.id == iid)
        .options(selectinload(SalesInvoiceHeader.lines))
    )
    header = (await session.execute(stmt)).scalar_one_or_none()
    if header is None:
        return None
    partner = await session.get(Partner, header.partner_id)
    return header, partner


async def load_line_uom_codes(session: AsyncSession, header: SalesInvoiceHeader) -> dict[uuidlib.UUID, str]:
    """Satır birim id'leri → UBL/UNECE birim kodu (international_code); yoksa yerel kod."""
    uom_ids = {ln.unit_of_measure_id for ln in header.lines if ln.unit_of_measure_id}
    if not uom_ids:
        return {}
    rows = (await session.execute(select(UnitOfMeasure).where(UnitOfMeasure.id.in_(uom_ids)))).scalars().all()
    return {u.id: (u.international_code or u.code or "") for u in rows}


async def load_return_ref(session: AsyncSession, header: SalesInvoiceHeader) -> UblReturnRef | None:
    """İade faturası (CREDIT_NOTE) ise UBL BillingReference için kaynak faturayı çözer."""
    if (header.invoice_kind or "").strip().upper() != "CREDIT_NOTE" or header.source_invoice_id is None:
        return None
    src = await session.get(SalesInvoiceHeader, header.source_invoice_id)
    if src is None:
        return None
    ref_no = (src.document_no or "").strip() or str(src.id)
    issue = src.invoice_date.isoformat() if src.invoice_date else ""
    return UblReturnRef(invoice_id=ref_no, issue_date=issue)


def build_supplier_party(*, vkn: str, branch: object | None, fallback_name: str) -> UblParty:
    """GİB gönderen (supplier) UBL partisi — ünvan/adres/vergi dairesi şubeden (Item 1)."""
    def bf(attr: str) -> str:
        return (getattr(branch, attr, None) or "") if branch is not None else ""

    return UblParty(
        vkn=vkn,
        name=(bf("legal_name") or fallback_name or "Şirket"),
        tax_office=bf("tax_office"),
        city=bf("city"),
        district=bf("district"),
        street=bf("address_line"),
        postal_zone=bf("postal_code"),
        country=_country_name(getattr(branch, "country", None) if branch is not None else None),
    )


def sales_to_ubl(
    *,
    header: SalesInvoiceHeader,
    partner: Partner | None,
    supplier: UblParty,
    profile: str,
    invoice_id: str,
    uom_codes: dict[uuidlib.UUID, str] | None = None,
    return_ref: UblReturnRef | None = None,
) -> UblInvoice:
    addr = _first_address(partner)
    uom_map = uom_codes or {}
    any_withholding = False
    lines: list[UblLine] = []
    for ln in header.lines:
        eff_price, qty, vat = _line_amounts(ln)
        name = ln.material_name_snapshot or ln.description_snapshot or "Kalem"
        # #3 — birim kodu: satırın UoM'unun UBL/UNECE kodu; yoksa C62 (adet).
        unit_code = uom_map.get(ln.unit_of_measure_id) if ln.unit_of_measure_id else None
        # #4 — ÖTV: oran + GİB vergi türü kodu. Oran varsa kod zorunlu (aksi halde belge GİB'den döner).
        otv_rate = Decimal(str(ln.otv_rate or 0))
        otv_code = (getattr(ln, "otv_tax_type_code", None) or "").strip()
        if otv_rate > 0:
            if not otv_code:
                raise ERPException(
                    status_code=400,
                    detail=(
                        f"'{name}' kaleminde ÖTV oranı (%{otv_rate}) var ama ÖTV vergi türü kodu tanımlı değil. "
                        "Malzeme kartında ÖTV kodunu (ör. 0071/0073/0074) seçin."
                    ),
                )
            if otv_code not in OTV_CODE_BY_CODE:
                raise ERPException(
                    status_code=400,
                    detail=(
                        f"'{name}' kaleminde geçersiz ÖTV vergi türü kodu ({otv_code}); "
                        "malzeme kartında geçerli bir GİB ÖTV kodu (0071/0073/0074/0075/0076/0077/9077) seçin."
                    ),
                )
        # Item 4 — KDV tevkifatı: kodun oranını (rate_numerator/10) katalogdan çöz.
        wht_code = (getattr(ln, "withholding_tax_code", None) or "").strip()
        wht_ratio = Decimal("0")
        if wht_code:
            cat = WITHHOLDING_CODE_BY_CODE.get(wht_code)
            if cat is None:
                raise ERPException(
                    status_code=400,
                    detail=f"'{name}' kaleminde geçersiz tevkifat kodu ({wht_code}); malzeme kartında geçerli bir kod seçin.",
                )
            wht_ratio = Decimal(cat.rate_numerator) / Decimal("10")
            any_withholding = True

        lines.append(
            UblLine(
                name=name,
                quantity=qty,
                unit_code=unit_code or "C62",
                unit_price=eff_price,
                vat_rate=vat,
                note=(ln.description_snapshot or "") if ln.material_name_snapshot else "",
                otv_rate=otv_rate,
                otv_tax_type_code=otv_code,
                withholding_tax_code=wht_code,
                withholding_ratio=wht_ratio,
            )
        )

    # #2 — iade faturasında belge tipi IADE + orijinal faturaya BillingReference.
    # Item 4 — tevkifatlı satışta belge tipi TEVKIFAT (iade tevkifatı hariç, o IADE kalır).
    is_credit = (header.invoice_kind or "").strip().upper() == "CREDIT_NOTE"
    if is_credit:
        invoice_type_code = "IADE"
    elif any_withholding:
        invoice_type_code = "TEVKIFAT"
    else:
        invoice_type_code = "SATIS"
    return_refs = [return_ref] if (is_credit and return_ref is not None) else []

    # #5 — dövizli faturada kur (TL dışı belge için PricingExchangeRate üretilir).
    currency = (header.currency_code or "TRY").strip().upper()[:3] or "TRY"
    exchange_rate = header.exchange_rate if currency != "TRY" else None
    # TL dışı belgede kur zorunlu: kursuz UBL yabancı para tutarlarını taşır ama GİB döviz
    # kuru olmadan reddeder. Kursuz gönderip GİB'de takılmaktansa erkenden net hata ver.
    if currency != "TRY" and not exchange_rate:
        raise ERPException(
            status_code=400,
            detail=(
                f"Dövizli fatura ({currency}) için döviz kuru zorunlu; "
                "faturada kur bilgisini girin (aksi halde e-Belge GİB tarafından reddedilir)."
            ),
        )

    # #6 — alıcı VKN/TCKN: e-Fatura'da zorunlu; e-Arşiv'de yoksa GİB nihai tüketici kodu.
    raw_vkn = ((partner.tax_id if partner else "") or "").strip()
    if not raw_vkn:
        if profile == "EARSIVFATURA":
            customer_vkn = "11111111111"  # e-Arşiv nihai tüketici (GİB kabul ettiği kod).
        else:
            raise ERPException(
                status_code=400,
                detail="e-Fatura için alıcının VKN/TCKN bilgisi zorunlu; cari kartında vergi numarası girin.",
            )
    else:
        customer_vkn = raw_vkn

    # Item 3 — fatura başlık notu UBL'e taşınır.
    header_notes = [header.note.strip()] if getattr(header, "note", None) and header.note.strip() else []

    return UblInvoice(
        invoice_id=invoice_id,
        profile_id=profile,
        invoice_type_code=invoice_type_code,
        currency=currency,
        exchange_rate=exchange_rate,
        return_refs=return_refs,
        notes=header_notes,
        supplier=supplier,
        customer=UblParty(
            vkn=customer_vkn,
            name=partner_display_name(partner),
            tax_office=(partner.tax_office if partner else "") or "",
            city=addr.get("city", ""),
            district=addr.get("district", ""),
            street=addr.get("street", ""),
            country=_country_name(partner.country if partner else None),
            building_number=addr.get("building_number", ""),
            postal_zone=addr.get("postal_zone", ""),
            phone=(partner.phone1 if partner else "") or "",
            email=(partner.email1 if partner else "") or "",
        ),
        lines=lines or [UblLine(name="Kalem", quantity=Decimal("1"), unit_code="C62", unit_price=Decimal("0"), vat_rate=Decimal("0"))],
        issue_date=header.invoice_date.isoformat() if header.invoice_date else datetime.now().strftime("%Y-%m-%d"),
    )
