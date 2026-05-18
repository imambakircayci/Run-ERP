"""Satın alma API yanıtlarında `created_by` → görünen ad çözümlemesi (SAT/SAS/MAK ortak)."""

from __future__ import annotations

import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User


async def creator_display_map(session: AsyncSession, user_ids: Iterable[uuid.UUID | None]) -> dict[uuid.UUID, str]:
    ids = {u for u in user_ids if u is not None}
    if not ids:
        return {}
    stmt = select(User.id, User.full_name, User.email).where(User.id.in_(ids))
    result = await session.execute(stmt)
    out: dict[uuid.UUID, str] = {}
    for uid, full_name, email in result.all():
        name = (full_name or "").strip()
        if not name and email:
            name = (email.split("@")[0] or "").strip() or email
        out[uid] = name or str(uid)
    return out
