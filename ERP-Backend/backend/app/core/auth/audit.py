"""Denetim izi yazma servisi (append-only).

Tek giriş noktası: write_audit(). Principal-soyut — actor bir Principal veya None
(break-glass/CLI) olabilir. Bkz. app.models.admin_audit_log.
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.principal import Principal
from app.models.admin_audit_log import AdminAuditLog


async def write_audit(
    session: AsyncSession,
    *,
    action: str,
    actor: Principal | None = None,
    actor_ip: str | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    tenant_id: uuid.UUID | str | None = None,
    detail: dict[str, Any] | None = None,
) -> None:
    """Bir denetim kaydı ekler. Çağıran commit'i yönetir (uç/CLI kendi commit'ler)."""
    actor_uuid: uuid.UUID | None = None
    if actor is not None:
        try:
            actor_uuid = uuid.UUID(str(actor.id))
        except (ValueError, TypeError):
            actor_uuid = None

    tenant_uuid: uuid.UUID | None = None
    if tenant_id is not None:
        try:
            tenant_uuid = uuid.UUID(str(tenant_id))
        except (ValueError, TypeError):
            tenant_uuid = None

    session.add(
        AdminAuditLog(
            action=action,
            actor_id=actor_uuid,
            actor_email=actor.email if actor else None,
            actor_ip=actor_ip,
            target_type=target_type,
            target_id=str(target_id) if target_id is not None else None,
            tenant_id=tenant_uuid,
            detail=detail,
        ),
    )
