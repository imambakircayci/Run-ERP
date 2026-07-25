import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ForbiddenError
from app.core.navigation_catalog import get_all_route_ids
from app.core.security import hash_password, validate_password_strength, verify_password
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.core.ui_layout import filter_pinned_route_ids_for_user
from app.schemas.ui_layout import UiLayoutPatchRequest
from app.schemas.user import PasswordChange
from app.schemas.user_notes import NotesUpdateRequest, TasksUpdateRequest


class UserService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = UserRepository(session)

    async def update_my_ui_layout(
        self,
        user: User,
        body: UiLayoutPatchRequest,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
    ) -> User:
        existing: dict = dict(user.ui_layout) if isinstance(user.ui_layout, dict) else {}
        if not existing.get("version"):
            existing["version"] = 1
        sections: dict = dict(existing.get("sections") or {})

        for section_key, sec in body.sections.items():
            filtered = await filter_pinned_route_ids_for_user(
                session=self._session,
                tenant_id=tenant_id,
                schema_name=schema_name,
                user=user,
                route_ids=list(sec.pinned_route_ids),
            )
            sections[section_key] = {"pinned_route_ids": filtered}

        existing["sections"] = sections
        return await self._repo.update(user, {"ui_layout": existing})

    async def update_favorites(self, user: User, route_ids: list[str]) -> User:
        """Kullanıcının favori uygulamalarını ui_layout.favorite_route_ids içinde saklar.

        Yalnızca güncel menü kataloğunda bulunan rota id'leri kabul edilir;
        sıra korunur, yinelenenler atılır.
        """
        valid_ids = get_all_route_ids()
        seen: set[str] = set()
        cleaned: list[str] = []
        for raw in route_ids:
            rid = raw.strip()
            if rid and rid in valid_ids and rid not in seen:
                seen.add(rid)
                cleaned.append(rid)

        existing: dict = dict(user.ui_layout) if isinstance(user.ui_layout, dict) else {}
        existing["favorite_route_ids"] = cleaned
        return await self._repo.update(user, {"ui_layout": existing})

    async def update_notes(self, user: User, body: NotesUpdateRequest) -> User:
        payload = body.model_dump()
        return await self._repo.update(user, {"notes": payload if payload["pages"] else None})

    async def update_tasks(self, user: User, body: TasksUpdateRequest) -> User:
        payload = body.model_dump()
        return await self._repo.update(user, {"tasks": payload if payload["tasks"] else None})

    async def change_password(
        self, user_id: uuid.UUID, data: PasswordChange,
    ) -> User:
        user = await self._repo.get_by_id(user_id)
        if not user:
            raise ForbiddenError("Kullanıcı bulunamadı.")

        if not verify_password(data.current_password, user.hashed_password):
            raise ForbiddenError("Mevcut şifre yanlış.")

        if not validate_password_strength(data.new_password):
            raise ForbiddenError(
                "Yeni şifre en az 8 karakter olmalı; küçük harf, büyük harf, rakam ve "
                "özel karakter içermelidir.",
            )

        # token_version++ → mevcut oturum HARİÇ tüm eski token'lar geçersiz olur.
        # (Çağıran endpoint bu kullanıcı için taze token üretip mevcut istemciyi ayakta tutar.)
        return await self._repo.update(user, {
            "hashed_password": hash_password(data.new_password),
            "must_change_password": False,
            "token_version": (user.token_version or 0) + 1,
        })
