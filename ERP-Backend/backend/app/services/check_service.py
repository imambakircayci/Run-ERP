"""Çek (cek) servisi — CRUD + status transitions."""

from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.check import Check
from app.schemas.check import (
    CheckBounce,
    CheckCollect,
    CheckCreate,
    CheckDeposit,
    CheckEndorse,
    CheckPatch,
)


class CheckService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ---------------- list / get ----------------

    async def list_checks(
        self,
        *,
        type_: str | None = None,
        status: str | None = None,
        partner_id: uuid.UUID | None = None,
        due_before: date | None = None,
        due_after: date | None = None,
    ) -> list[Check]:
        stmt = select(Check)
        if type_:
            stmt = stmt.where(Check.type == type_)
        if status:
            stmt = stmt.where(Check.status == status)
        if partner_id:
            stmt = stmt.where(Check.partner_id == partner_id)
        if due_before:
            stmt = stmt.where(Check.due_date <= due_before)
        if due_after:
            stmt = stmt.where(Check.due_date >= due_after)
        stmt = stmt.order_by(Check.due_date.asc())
        res = await self._session.execute(stmt)
        return list(res.scalars().all())

    async def get_check(self, check_id: uuid.UUID) -> Check | None:
        return await self._session.get(Check, check_id)

    # ---------------- create / update ----------------

    async def create_check(self, body: CheckCreate) -> Check:
        existing = await self._session.execute(select(Check).where(Check.code == body.code))
        if existing.scalar_one_or_none() is not None:
            raise ValueError(f"'{body.code}' kodlu çek zaten kayıtlı.")
        if body.type == "verilen" and body.partner_id is None and not body.payee:
            raise ValueError("Verilen çek için partner_id veya payee gerekli.")
        row = Check(
            code=body.code.strip(),
            type=body.type,
            partner_id=body.partner_id,
            drawer=body.drawer.strip(),
            bank=body.bank.strip().upper(),
            branch=(body.branch or None),
            account=(body.account or None),
            no=body.no.strip(),
            issue_date=body.issue_date,
            due_date=body.due_date,
            amount=body.amount,
            currency_code=body.currency_code.upper(),
            note=body.note,
            payee=(body.payee or None),
            status="portfoy",
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def patch_check(self, check_id: uuid.UUID, body: CheckPatch) -> Check:
        row = await self._require(check_id)
        if row.status in {"tahsil", "karsiliksiz", "ciro"}:
            raise ValueError(
                "Kapanmış çek (tahsil / karşılıksız / ciro) üzerinde alan güncellemesi yapılamaz.",
            )
        data = body.model_dump(exclude_unset=True)
        for k, v in data.items():
            if k == "bank" and v:
                v = v.upper()
            if k == "currency_code" and v:
                v = v.upper()
            setattr(row, k, v)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    # ---------------- status transitions ----------------

    async def deposit(self, check_id: uuid.UUID, body: CheckDeposit) -> Check:
        row = await self._require(check_id)
        if row.status != "portfoy":
            raise ValueError(f"İbraza ancak portföydeki çekler verilebilir (mevcut: {row.status}).")
        row.status = "ibrazda"
        row.deposit_bank = body.deposit_bank.upper()
        row.deposit_date = body.deposit_date
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def collect(self, check_id: uuid.UUID, body: CheckCollect) -> Check:
        row = await self._require(check_id)
        if row.status != "ibrazda":
            raise ValueError(f"Tahsile ancak ibraz edilmiş çekler alınabilir (mevcut: {row.status}).")
        row.status = "tahsil"
        row.collected_date = body.collected_date
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def bounce(self, check_id: uuid.UUID, body: CheckBounce) -> Check:
        row = await self._require(check_id)
        if row.status != "ibrazda":
            raise ValueError(
                f"Karşılıksız işaretleme için çek önce ibrazda olmalı (mevcut: {row.status}).",
            )
        if body.partial_paid > row.amount:
            raise ValueError("Kısmi ödeme tutarı çek tutarından büyük olamaz.")
        row.status = "karsiliksiz"
        row.protested = body.protested
        row.partial_paid = body.partial_paid
        if body.note is not None:
            row.note = body.note
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def endorse(self, check_id: uuid.UUID, body: CheckEndorse) -> Check:
        row = await self._require(check_id)
        if row.type != "alinan":
            raise ValueError("Sadece alınan çekler ciro edilebilir.")
        if row.status != "portfoy":
            raise ValueError(f"Ciro için portföyde olmalı (mevcut: {row.status}).")
        row.status = "ciro"
        row.endorsed_to = body.endorsed_to.strip()
        await self._session.flush()
        await self._session.refresh(row)
        return row

    # ---------------- helpers ----------------

    async def _require(self, check_id: uuid.UUID) -> Check:
        row = await self._session.get(Check, check_id)
        if row is None:
            raise ValueError("Çek bulunamadı.")
        return row
