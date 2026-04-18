import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ForbiddenError
from app.core.security import hash_password, validate_password_strength, verify_password
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.core.ui_layout import filter_pinned_route_ids_for_user
from app.schemas.ui_layout import UiLayoutPatchRequest
from app.schemas.user import PasswordChange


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

    async def change_password(
        self, user_id: uuid.UUID, data: PasswordChange,
    ) -> None:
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

        await self._repo.update(user, {
            "hashed_password": hash_password(data.new_password),
            "must_change_password": False,
        })
