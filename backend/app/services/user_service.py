import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ForbiddenError
from app.core.security import hash_password, verify_password
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.schemas.user import PasswordChange, UserCreate, UserUpdate


class UserService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = UserRepository(session)

    async def create_user(self, data: UserCreate) -> User:
        existing = await self._repo.get_by_email(data.email)
        if existing:
            raise DuplicateRecordError("Bu e-posta adresi zaten kayıtlı.")

        user = User(
            email=data.email,
            hashed_password=hash_password(data.password),
            full_name=data.full_name,
            is_superuser=data.is_superuser,
        )
        return await self._repo.create(user)

    async def get_user(self, user_id: uuid.UUID) -> User | None:
        return await self._repo.get_by_id(user_id)

    async def list_users(
        self, *, skip: int = 0, limit: int = 100,
    ) -> list[User]:
        result = await self._repo.get_all(skip=skip, limit=limit)
        return list(result)

    async def update_user(
        self, user_id: uuid.UUID, data: UserUpdate,
    ) -> User | None:
        user = await self._repo.get_by_id(user_id)
        if not user:
            return None

        update_data = data.model_dump(exclude_unset=True)

        if "email" in update_data:
            existing = await self._repo.get_by_email(update_data["email"])
            if existing and existing.id != user_id:
                raise DuplicateRecordError("Bu e-posta adresi zaten kayıtlı.")

        return await self._repo.update(user, update_data)

    async def change_password(
        self, user_id: uuid.UUID, data: PasswordChange,
    ) -> None:
        user = await self._repo.get_by_id(user_id)
        if not user:
            raise ForbiddenError("Kullanıcı bulunamadı.")

        if not verify_password(data.current_password, user.hashed_password):
            raise ForbiddenError("Mevcut şifre yanlış.")

        await self._repo.update(
            user, {"hashed_password": hash_password(data.new_password)},
        )

    async def delete_user(self, user_id: uuid.UUID) -> bool:
        user = await self._repo.get_by_id(user_id)
        if not user:
            return False
        await self._repo.delete(user)
        return True
