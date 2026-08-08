"""Destek portalı okuma servisi — aktivite, hata ve denetim izi sorguları.

Bu katman yalnız OKUR. Yazma (destek oturumu açma) Aşama 4'te ayrı serviste.
Tüm sorgular `public` şemasındaki merkezi tablolara gider; tek istisna tenant kullanıcı
listesidir (kullanıcılar her tenant'ın kendi şemasındadır).

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 3.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.exceptions import ERPException
from app.core.screen_catalog import resolve_screen
from app.models.activity_log import ActivityLog
from app.models.admin_audit_log import AdminAuditLog
from app.models.error_log import ErrorLog
from app.models.tenant import Tenant
from app.models.user import User

MAX_PER_PAGE = 200
DEFAULT_PER_PAGE = 50


def _serialize(value: Any) -> Any:
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _row_to_dict(obj: Any, fields: tuple[str, ...]) -> dict[str, Any]:
    data = {name: _serialize(getattr(obj, name)) for name in fields}
    # Süreç/ekran adı kayda YAZILMAZ; menü kataloğundan okuma anında çözülür.
    # Böylece menü etiketi değişince eski kayıtlar da yeni adı gösterir.
    if "screen_path" in data:
        process, screen = resolve_screen(data.get("screen_path"))
        data["process_name"] = process
        data["screen_name"] = screen
    return data


_ACTIVITY_FIELDS = (
    "id", "occurred_at", "request_id", "tenant_id", "actor_user_id", "actor_email",
    "actor_type", "impersonator_id", "impersonator_email", "support_session_id",
    "method", "path", "route_template", "status_code", "duration_ms", "ip",
    "entity_type", "entity_id", "error_code", "error_message", "error_detail",
    "screen_path",
)
#: Liste görünümünde gövde/user-agent taşınmaz — detayda gösterilir.
_ACTIVITY_DETAIL_FIELDS = _ACTIVITY_FIELDS + ("user_agent", "request_body")

_ERROR_LIST_FIELDS = (
    "id", "occurred_at", "request_id", "tenant_id", "user_id", "user_email",
    "source", "level", "http_status", "error_code", "exc_type", "message",
    "method", "path", "fingerprint", "screen_path",
)
_ERROR_DETAIL_FIELDS = _ERROR_LIST_FIELDS + (
    "stack_trace", "request_body", "user_agent", "sentry_event_id",
)

_AUDIT_FIELDS = (
    "id", "occurred_at", "actor_id", "actor_email", "actor_ip",
    "action", "target_type", "target_id", "tenant_id", "detail",
)


def _clamp_page(page: int, per_page: int) -> tuple[int, int]:
    return max(page, 1), min(max(per_page, 1), MAX_PER_PAGE)


def _as_uuid_or_400(value: str | None, label: str) -> uuid.UUID | None:
    if value is None or value == "":
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ERPException(status_code=400, detail=f"Geçersiz {label}.")


class SupportService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── Şirketler (destek konsolunun giriş ekranı) ────────────────────────
    async def list_tenants(self, *, window_hours: int = 24) -> list[dict[str, Any]]:
        """Tenant listesi + son N saatteki aktivite/hata sayaçları.

        Destek personeli "hangi müşteride sorun var" sorusunu bu ekranda cevaplar.
        """
        since = datetime.now(timezone.utc) - timedelta(hours=window_hours)

        activity_stats = (
            await self.session.execute(
                select(
                    ActivityLog.tenant_id,
                    func.count().label("total"),
                    func.count().filter(ActivityLog.status_code >= 400).label("failed"),
                    func.max(ActivityLog.occurred_at).label("last_at"),
                )
                .where(ActivityLog.occurred_at >= since, ActivityLog.tenant_id.isnot(None))
                .group_by(ActivityLog.tenant_id),
            )
        ).all()
        error_stats = (
            await self.session.execute(
                select(ErrorLog.tenant_id, func.count().label("total"))
                .where(ErrorLog.occurred_at >= since, ErrorLog.tenant_id.isnot(None))
                .group_by(ErrorLog.tenant_id),
            )
        ).all()

        by_tenant = {row.tenant_id: row for row in activity_stats}
        errors_by_tenant = {row.tenant_id: row.total for row in error_stats}

        tenants = (
            await self.session.execute(select(Tenant).order_by(Tenant.name))
        ).scalars().all()

        result: list[dict[str, Any]] = []
        for tenant in tenants:
            stats = by_tenant.get(tenant.id)
            result.append(
                {
                    "id": str(tenant.id),
                    "name": tenant.name,
                    "slug": tenant.slug,
                    "schema_name": tenant.schema_name,
                    "is_active": tenant.is_active,
                    "activity_count": int(stats.total) if stats else 0,
                    "failed_count": int(stats.failed) if stats else 0,
                    "error_count": int(errors_by_tenant.get(tenant.id, 0)),
                    "last_activity_at": _serialize(stats.last_at) if stats else None,
                },
            )
        return result

    async def list_tenant_users(self, tenant_id: str) -> list[dict[str, Any]]:
        """Tenant'ın kullanıcıları — destek oturumunda kimin adına bağlanılacağı seçilir.

        Kullanıcılar tenant şemasındadır; search_path geçici olarak oraya alınır ve
        sorgu bitince `public`'e geri döndürülür (aynı istekte başka sorgu çalışabilir).
        """
        tenant = await self._get_tenant(tenant_id)
        await self.session.execute(text(f'SET search_path TO "{tenant.schema_name}", public'))
        try:
            users = (
                await self.session.execute(select(User).order_by(User.email))
            ).scalars().all()
            return [
                {
                    "id": str(user.id),
                    "email": user.email,
                    "full_name": user.full_name,
                    "is_active": user.is_active,
                    "is_superuser": user.is_superuser,
                    "is_primary_admin": user.is_primary_admin,
                    "is_locked": user.is_locked,
                    "must_change_password": user.must_change_password,
                    "email_verified": user.email_verified,
                }
                for user in users
            ]
        finally:
            await self.session.execute(text("SET search_path TO public"))

    async def _get_tenant(self, tenant_id: str) -> Tenant:
        tid = _as_uuid_or_400(tenant_id, "şirket kimliği")
        tenant = (
            await self.session.execute(select(Tenant).where(Tenant.id == tid))
        ).scalar_one_or_none()
        if tenant is None:
            raise ERPException(status_code=404, detail="Şirket bulunamadı.")
        if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
            raise ERPException(status_code=400, detail="Şirket şeması doğrulanamadı.")
        return tenant

    # ── Aktivite ──────────────────────────────────────────────────────────
    async def list_activity(
        self,
        *,
        tenant_id: str | None = None,
        user_id: str | None = None,
        request_id: str | None = None,
        support_session_id: str | None = None,
        only_failed: bool = False,
        method: str | None = None,
        search: str | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        page: int = 1,
        per_page: int = DEFAULT_PER_PAGE,
    ) -> dict[str, Any]:
        conditions = []
        if (tid := _as_uuid_or_400(tenant_id, "şirket kimliği")) is not None:
            conditions.append(ActivityLog.tenant_id == tid)
        if (uid := _as_uuid_or_400(user_id, "kullanıcı kimliği")) is not None:
            conditions.append(ActivityLog.actor_user_id == uid)
        if request_id:
            conditions.append(ActivityLog.request_id == request_id)
        if (sid := _as_uuid_or_400(support_session_id, "destek oturumu kimliği")) is not None:
            conditions.append(ActivityLog.support_session_id == sid)
        if only_failed:
            conditions.append(ActivityLog.status_code >= 400)
        if method:
            conditions.append(ActivityLog.method == method.upper())
        if search:
            pattern = f"%{search}%"
            conditions.append(
                or_(ActivityLog.path.ilike(pattern), ActivityLog.error_message.ilike(pattern)),
            )
        if date_from is not None:
            conditions.append(ActivityLog.occurred_at >= date_from)
        if date_to is not None:
            conditions.append(ActivityLog.occurred_at <= date_to)

        return await self._paginate(
            ActivityLog, conditions, page, per_page, _ACTIVITY_FIELDS,
        )

    async def get_activity(self, activity_id: int) -> dict[str, Any]:
        record = await self.session.get(ActivityLog, activity_id)
        if record is None:
            raise ERPException(status_code=404, detail="Aktivite kaydı bulunamadı.")
        return _row_to_dict(record, _ACTIVITY_DETAIL_FIELDS)

    # ── Hatalar ───────────────────────────────────────────────────────────
    async def list_errors(
        self,
        *,
        tenant_id: str | None = None,
        user_id: str | None = None,
        request_id: str | None = None,
        fingerprint: str | None = None,
        source: str | None = None,
        search: str | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        page: int = 1,
        per_page: int = DEFAULT_PER_PAGE,
    ) -> dict[str, Any]:
        conditions = []
        if (tid := _as_uuid_or_400(tenant_id, "şirket kimliği")) is not None:
            conditions.append(ErrorLog.tenant_id == tid)
        if (uid := _as_uuid_or_400(user_id, "kullanıcı kimliği")) is not None:
            conditions.append(ErrorLog.user_id == uid)
        if request_id:
            conditions.append(ErrorLog.request_id == request_id)
        if fingerprint:
            conditions.append(ErrorLog.fingerprint == fingerprint)
        if source:
            conditions.append(ErrorLog.source == source)
        if search:
            pattern = f"%{search}%"
            conditions.append(
                or_(ErrorLog.message.ilike(pattern), ErrorLog.path.ilike(pattern)),
            )
        if date_from is not None:
            conditions.append(ErrorLog.occurred_at >= date_from)
        if date_to is not None:
            conditions.append(ErrorLog.occurred_at <= date_to)

        return await self._paginate(ErrorLog, conditions, page, per_page, _ERROR_LIST_FIELDS)

    async def list_error_groups(
        self,
        *,
        tenant_id: str | None = None,
        window_hours: int = 168,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """Aynı parmak izine sahip hataları gruplar: "bu hata 143 kez, en son 5 dk önce"."""
        since = datetime.now(timezone.utc) - timedelta(hours=window_hours)
        conditions = [ErrorLog.occurred_at >= since]
        if (tid := _as_uuid_or_400(tenant_id, "şirket kimliği")) is not None:
            conditions.append(ErrorLog.tenant_id == tid)

        rows = (
            await self.session.execute(
                select(
                    ErrorLog.fingerprint,
                    func.count().label("occurrences"),
                    func.max(ErrorLog.occurred_at).label("last_seen_at"),
                    func.min(ErrorLog.occurred_at).label("first_seen_at"),
                    func.max(ErrorLog.id).label("last_id"),
                    func.count(func.distinct(ErrorLog.tenant_id)).label("tenant_count"),
                    func.min(ErrorLog.exc_type).label("exc_type"),
                    func.min(ErrorLog.source).label("source"),
                    func.min(ErrorLog.message).label("sample_message"),
                    func.min(ErrorLog.path).label("sample_path"),
                )
                .where(*conditions)
                .group_by(ErrorLog.fingerprint)
                .order_by(func.max(ErrorLog.occurred_at).desc())
                .limit(min(limit, MAX_PER_PAGE)),
            )
        ).all()

        return [
            {
                "fingerprint": row.fingerprint,
                "occurrences": int(row.occurrences),
                "first_seen_at": _serialize(row.first_seen_at),
                "last_seen_at": _serialize(row.last_seen_at),
                "last_error_id": row.last_id,
                "tenant_count": int(row.tenant_count),
                "exc_type": row.exc_type,
                "source": row.source,
                "sample_message": row.sample_message,
                "sample_path": row.sample_path,
            }
            for row in rows
        ]

    async def get_error(self, error_id: int) -> dict[str, Any]:
        record = await self.session.get(ErrorLog, error_id)
        if record is None:
            raise ERPException(status_code=404, detail="Hata kaydı bulunamadı.")

        detail = _row_to_dict(record, _ERROR_DETAIL_FIELDS)
        # Aynı istekteki aktivite kaydı — "kullanıcı tam olarak ne yaparken patladı".
        if record.request_id:
            related = (
                await self.session.execute(
                    select(ActivityLog).where(ActivityLog.request_id == record.request_id),
                )
            ).scalars().all()
            detail["related_activity"] = [
                _row_to_dict(item, _ACTIVITY_DETAIL_FIELDS) for item in related
            ]
        else:
            detail["related_activity"] = []
        return detail

    # ── Birleşik zaman çizelgesi ──────────────────────────────────────────
    async def timeline(
        self,
        *,
        tenant_id: str | None = None,
        user_id: str | None = None,
        request_id: str | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        """Aktivite + hata kayıtlarını tek akışta, zaman sırasına göre döndürür.

        Destek personelinin asıl çalışma ekranı: "şu kullanıcı, şu saatte ne yaptı,
        nerede hata aldı" tek listede okunur.
        """
        limit = min(max(limit, 1), MAX_PER_PAGE)
        activity = await self.list_activity(
            tenant_id=tenant_id, user_id=user_id, request_id=request_id,
            date_from=date_from, date_to=date_to, page=1, per_page=limit,
        )
        errors = await self.list_errors(
            tenant_id=tenant_id, user_id=user_id, request_id=request_id,
            date_from=date_from, date_to=date_to, page=1, per_page=limit,
        )

        items: list[dict[str, Any]] = [
            {"kind": "activity", "occurred_at": item["occurred_at"], "data": item}
            for item in activity["items"]
        ]
        items += [
            {"kind": "error", "occurred_at": item["occurred_at"], "data": item}
            for item in errors["items"]
        ]
        items.sort(key=lambda item: item["occurred_at"] or "", reverse=True)
        return items[:limit]

    # ── Admin denetim izi ─────────────────────────────────────────────────
    async def list_admin_audit(
        self,
        *,
        actor_id: str | None = None,
        tenant_id: str | None = None,
        action: str | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        page: int = 1,
        per_page: int = DEFAULT_PER_PAGE,
    ) -> dict[str, Any]:
        conditions = []
        if (aid := _as_uuid_or_400(actor_id, "admin kimliği")) is not None:
            conditions.append(AdminAuditLog.actor_id == aid)
        if (tid := _as_uuid_or_400(tenant_id, "şirket kimliği")) is not None:
            conditions.append(AdminAuditLog.tenant_id == tid)
        if action:
            conditions.append(AdminAuditLog.action.ilike(f"%{action}%"))
        if date_from is not None:
            conditions.append(AdminAuditLog.occurred_at >= date_from)
        if date_to is not None:
            conditions.append(AdminAuditLog.occurred_at <= date_to)

        return await self._paginate(AdminAuditLog, conditions, page, per_page, _AUDIT_FIELDS)

    # ── Ortak sayfalama ───────────────────────────────────────────────────
    async def _paginate(
        self,
        model: Any,
        conditions: list[Any],
        page: int,
        per_page: int,
        fields: tuple[str, ...],
    ) -> dict[str, Any]:
        page, per_page = _clamp_page(page, per_page)

        total = (
            await self.session.execute(
                select(func.count()).select_from(model).where(*conditions),
            )
        ).scalar_one()

        rows = (
            await self.session.execute(
                select(model)
                .where(*conditions)
                .order_by(model.occurred_at.desc(), model.id.desc())
                .offset((page - 1) * per_page)
                .limit(per_page),
            )
        ).scalars().all()

        return {
            "items": [_row_to_dict(row, fields) for row in rows],
            "total": int(total),
            "page": page,
            "per_page": per_page,
        }
