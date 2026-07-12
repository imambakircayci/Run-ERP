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

from app.models.partner import Partner
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.services.ebelge_ubl import UblInvoice, UblLine, UblParty


def partner_display_name(p: Partner | None) -> str:
    if p is None:
        return "—"
    if p.legal_name:
        return p.legal_name
    full = " ".join(x for x in [p.first_name, p.last_name] if x).strip()
    return full or p.search_name or "—"


def _first_address(p: Partner | None) -> dict[str, str]:
    if p is None or not isinstance(p.addresses, list) or not p.addresses:
        return {}
    a = p.addresses[0]
    if not isinstance(a, dict):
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
        "street": pick("street", "address", "line1", "addressLine", "fullAddress"),
        "building_number": pick("building_number", "buildingNumber", "no", "doorNo"),
        "postal_zone": pick("postal_zone", "postalZone", "zip", "postalCode", "posta_kodu"),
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


def sales_to_ubl(
    *,
    header: SalesInvoiceHeader,
    partner: Partner | None,
    supplier_vkn: str,
    supplier_name: str,
    profile: str,
    invoice_id: str,
) -> UblInvoice:
    addr = _first_address(partner)
    lines: list[UblLine] = []
    for ln in header.lines:
        eff_price, qty, vat = _line_amounts(ln)
        lines.append(
            UblLine(
                name=ln.material_name_snapshot or ln.description_snapshot or "Kalem",
                quantity=qty,
                unit_code="C62",
                unit_price=eff_price,
                vat_rate=vat,
                note=(ln.description_snapshot or "") if ln.material_name_snapshot else "",
            )
        )
    return UblInvoice(
        invoice_id=invoice_id,
        profile_id=profile,
        invoice_type_code="SATIS",
        currency=header.currency_code or "TRY",
        supplier=UblParty(vkn=supplier_vkn, name=supplier_name),
        customer=UblParty(
            vkn=(partner.tax_id if partner else "") or "11111111111",
            name=partner_display_name(partner),
            tax_office=(partner.tax_office if partner else "") or "",
            city=addr.get("city", ""),
            district=addr.get("district", ""),
            street=addr.get("street", ""),
            building_number=addr.get("building_number", ""),
            postal_zone=addr.get("postal_zone", ""),
            phone=(partner.phone1 if partner else "") or "",
            email=(partner.email1 if partner else "") or "",
        ),
        lines=lines or [UblLine(name="Kalem", quantity=Decimal("1"), unit_code="C62", unit_price=Decimal("0"), vat_rate=Decimal("0"))],
        issue_date=header.invoice_date.isoformat() if header.invoice_date else datetime.now().strftime("%Y-%m-%d"),
    )
