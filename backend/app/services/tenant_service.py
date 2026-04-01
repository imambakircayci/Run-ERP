import secrets
import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN, TENANT_SCHEMA_PREFIX, generate_slug
from app.core.exceptions import DuplicateRecordError
from app.core.security import hash_password
from app.db.base import TenantBase
from app.db.session import engine
from app.models.tenant import Tenant
from app.models.user import User
from app.repositories.tenant_repository import TenantRepository
from app.schemas.tenant import TenantCreate


class TenantService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = TenantRepository(session)

    async def create_tenant(self, data: TenantCreate) -> Tenant:
        schema_name = f"{TENANT_SCHEMA_PREFIX}{uuid.uuid4().hex[:12]}"

        existing = await self._repo.get_by_schema_name(schema_name)
        if existing:
            raise DuplicateRecordError("Bu tenant zaten mevcut.")

        slug = await self._generate_unique_slug(data.name)

        await self._create_schema_and_tables(schema_name)

        tenant = Tenant(
            name=data.name,
            slug=slug,
            schema_name=schema_name,
            api_key=secrets.token_urlsafe(32),
        )
        tenant = await self._repo.create(tenant)

        await self._create_admin_user(
            schema_name=schema_name,
            email=data.admin_email,
            password=data.admin_password,
            full_name=data.admin_full_name,
        )

        return tenant

    async def list_tenants(self) -> list[Tenant]:
        return await self._repo.get_active_tenants()

    async def get_tenant(self, tenant_id: uuid.UUID) -> Tenant | None:
        return await self._repo.get_by_id(tenant_id)

    async def _generate_unique_slug(self, name: str) -> str:
        """Şirket adından benzersiz slug üretir. Çakışma varsa sonuna sayı ekler."""
        base_slug = generate_slug(name)
        slug = base_slug
        counter = 1
        while await self._repo.get_by_slug(slug):
            slug = f"{base_slug}-{counter}"
            counter += 1
        return slug

    @staticmethod
    async def _create_schema_and_tables(schema_name: str) -> None:
        """Şema + tabloları tek bağlantıda oluşturur ve commit eder."""
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise ValueError(f"Geçersiz şema adı: {schema_name}")

        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema_name}"'))
            await conn.execute(text(f'SET search_path TO "{schema_name}"'))
            await conn.run_sync(TenantBase.metadata.create_all)
            await conn.execute(text("SET search_path TO public"))

    async def _create_admin_user(
        self,
        *,
        schema_name: str,
        email: str,
        password: str,
        full_name: str,
    ) -> None:
        """Yeni tenant şemasında ilk admin kullanıcısını oluşturur."""
        hashed = hash_password(password)
        await self._session.execute(
            text(
                f'INSERT INTO "{schema_name}".users '
                "(id, email, hashed_password, full_name, is_active, is_superuser) "
                "VALUES (:id, :email, :hashed_password, :full_name, true, true)"
            ),
            {
                "id": str(uuid.uuid4()),
                "email": email,
                "hashed_password": hashed,
                "full_name": full_name,
            },
        )
