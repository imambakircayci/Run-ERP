"""Tenant tarafı destek şeffaflığı — `GET /api/v1/support-sessions`.

"Onaysız erişim + tam şeffaflık" kararının ikinci yarısı: admin izin istemeden
bağlanabilir, ama müşteri kimin, ne zaman, hangi gerekçeyle bağlandığını KENDİ
panelinden görebilir.

Görünürlük kuralı:
  * şirket yöneticisi (superuser / ana yönetici) → şirketin tüm destek oturumları,
  * diğer kullanıcılar → yalnız kendi adlarına açılmış oturumlar.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 4 (§6.5).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.models.support_session import SupportSession
from app.models.user import User
from app.schemas.common import APIResponse
from app.services.support_session_service import is_session_active

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_my_tenant_support_sessions(
    request: Request,
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    tenant_id = getattr(request.state, "tenant_id", None)

    conditions = [SupportSession.tenant_id == tenant_id]
    if not (current_user.is_superuser or current_user.is_primary_admin):
        conditions.append(SupportSession.target_user_id == current_user.id)

    rows = (
        await session.execute(
            select(SupportSession)
            .where(*conditions)
            .order_by(SupportSession.started_at.desc())
            .limit(limit),
        )
    ).scalars().all()

    return APIResponse(
        data=[
            {
                "id": str(row.id),
                "admin_email": row.admin_email,
                "target_email": row.target_email,
                "reason": row.reason,
                "started_at": row.started_at.isoformat(),
                "expires_at": row.expires_at.isoformat(),
                "ended_at": row.ended_at.isoformat() if row.ended_at else None,
                "write_count": row.write_count,
                "is_active": is_session_active(row),
            }
            for row in rows
        ],
        message=None if rows else "Hesabınıza açılmış destek oturumu yok.",
    )
