"""Tenant başına sıralı e-Belge numarası tahsisi.

`{prefix}{year}{9 hane}` üretir. SELECT ... FOR UPDATE ile atomik artırır; flush eder
(commit etmez). Çağıran transaction başarısız olursa (NES hatası→raise) rollback ile
numara serbest kalır → boşluk oluşmaz.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ebelge_serial_counter import EBelgeSerialCounter


async def allocate_serial(session: AsyncSession, *, prefix: str, year: int) -> str:
    pfx = (prefix or "AAA")[:3]
    stmt = (
        select(EBelgeSerialCounter)
        .where(EBelgeSerialCounter.prefix == pfx, EBelgeSerialCounter.year == year)
        .with_for_update()
    )
    row = (await session.execute(stmt)).scalar_one_or_none()
    if row is None:
        n = 1
        session.add(EBelgeSerialCounter(prefix=pfx, year=year, last_number=n))
    else:
        n = row.last_number + 1
        row.last_number = n
    await session.flush()
    return f"{pfx}{year}{n:09d}"
