"""Malzeme fiyat geçmişine olay yazımı — mal kabul, kart, satış."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.material_price_history import MaterialPriceHistory


async def append_material_price_history(
    session: AsyncSession,
    *,
    material_id: uuid.UUID,
    effective_date: date,
    unit_price: Decimal,
    currency: str,
    source: str,
    entry_kind: str,
    reference_id: uuid.UUID | None = None,
    partner_id: uuid.UUID | None = None,
    quantity: Decimal | None = None,
    moving_average_unit_price: Decimal | None = None,
    notes: str | None = None,
    created_by: uuid.UUID | None = None,
) -> MaterialPriceHistory:
    row = MaterialPriceHistory(
        material_id=material_id,
        effective_date=effective_date,
        unit_price=unit_price,
        currency=currency.strip().upper()[:3],
        source=source[:40],
        reference_id=reference_id,
        notes=notes,
        entry_kind=entry_kind[:40],
        partner_id=partner_id,
        quantity=quantity,
        moving_average_unit_price=moving_average_unit_price,
        created_by=created_by,
    )
    session.add(row)
    await session.flush()
    return row


async def record_purchase_receipt_line(
    session: AsyncSession,
    *,
    material_id: uuid.UUID,
    receipt_date: date,
    unit_price: Decimal,
    currency_code: str,
    receipt_line_id: uuid.UUID,
    partner_id: uuid.UUID | None,
    quantity: Decimal,
    moving_average_after: Decimal,
    document_note: str | None,
    created_by: uuid.UUID | None,
) -> None:
    await append_material_price_history(
        session,
        material_id=material_id,
        effective_date=receipt_date,
        unit_price=unit_price,
        currency=currency_code,
        source="PURCHASE_RECEIPT",
        entry_kind="purchase_receipt_line",
        reference_id=receipt_line_id,
        partner_id=partner_id,
        quantity=quantity,
        moving_average_unit_price=moving_average_after,
        notes=document_note,
        created_by=created_by,
    )


async def record_material_card_price_change(
    session: AsyncSession,
    *,
    material_id: uuid.UUID,
    effective_date: date,
    unit_price: Decimal,
    currency: str,
    price_kind: Literal["purchase", "sales"],
    created_by: uuid.UUID | None,
) -> None:
    entry_kind = "material_card_purchase" if price_kind == "purchase" else "material_card_sales"
    notes = (
        "Liste alış fiyatı (malzeme kartı)"
        if price_kind == "purchase"
        else "Liste satış fiyatı (malzeme kartı)"
    )
    await append_material_price_history(
        session,
        material_id=material_id,
        effective_date=effective_date,
        unit_price=unit_price,
        currency=currency,
        source="MANUAL",
        entry_kind=entry_kind,
        notes=notes,
        created_by=created_by,
    )


async def record_sales_order_line_price_event(
    session: AsyncSession,
    *,
    material_id: uuid.UUID,
    effective_date: date,
    unit_price: Decimal,
    currency_code: str,
    quantity: Decimal,
    entry_kind: Literal["sales_delivery_line", "sales_invoice_line"],
    reference_id: uuid.UUID,
    partner_id: uuid.UUID | None,
    notes: str | None,
    created_by: uuid.UUID | None,
) -> None:
    await append_material_price_history(
        session,
        material_id=material_id,
        effective_date=effective_date,
        unit_price=unit_price,
        currency=currency_code,
        source="SALE",
        entry_kind=entry_kind,
        reference_id=reference_id,
        partner_id=partner_id,
        quantity=quantity,
        notes=notes,
        created_by=created_by,
    )
