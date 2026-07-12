from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ebelge_providers import get_provider
from app.core.encryption import decrypt_secret, encrypt_secret
from app.core.exceptions import ERPException
from app.models.ebelge_integrator import EBelgeIntegrator
from app.repositories.ebelge_integrator_repository import EBelgeIntegratorRepository
from app.schemas.ebelge import EBelgeIntegratorCreate, EBelgeIntegratorUpdate

_PLAIN_FIELDS = (
    "name",
    "provider_code",
    "environment",
    "base_url",
    "default_vkn",
    "default_username",
    "default_sender_alias",
    "default_mailbox_alias",
    "is_active",
)


def _mask(value: str | None) -> str | None:
    if not value:
        return None
    if len(value) <= 4:
        return "••••"
    return "••••••••" + value[-4:]


class EBelgeIntegratorService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = EBelgeIntegratorRepository(session)

    async def list_all(self) -> list[EBelgeIntegrator]:
        return await self._repo.list_all()

    async def get_or_404(self, integrator_id: uuid.UUID) -> EBelgeIntegrator:
        row = await self._repo.get(integrator_id)
        if row is None:
            raise ERPException(status_code=404, detail="Entegratör bulunamadı.")
        return row

    async def create(self, data: EBelgeIntegratorCreate) -> EBelgeIntegrator:
        if get_provider(data.provider_code) is None:
            raise ERPException(status_code=400, detail="Geçersiz sağlayıcı kodu.")
        row = EBelgeIntegrator(
            name=data.name,
            provider_code=data.provider_code,
            environment=data.environment,
            base_url=data.base_url,
            default_vkn=data.default_vkn,
            default_username=data.default_username,
            default_sender_alias=data.default_sender_alias,
            default_mailbox_alias=data.default_mailbox_alias,
            is_active=data.is_active,
            default_password_enc=encrypt_secret(data.default_password) if data.default_password else None,
            default_api_key_enc=encrypt_secret(data.default_api_key) if data.default_api_key else None,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def update(self, integrator_id: uuid.UUID, data: EBelgeIntegratorUpdate) -> EBelgeIntegrator:
        row = await self.get_or_404(integrator_id)
        fields_set = data.model_fields_set
        if "provider_code" in fields_set and data.provider_code and get_provider(data.provider_code) is None:
            raise ERPException(status_code=400, detail="Geçersiz sağlayıcı kodu.")
        for field in _PLAIN_FIELDS:
            if field in fields_set:
                value = getattr(data, field)
                if value is not None:
                    setattr(row, field, value)
        if "default_password" in fields_set:
            row.default_password_enc = encrypt_secret(data.default_password) if data.default_password else None
        if "default_api_key" in fields_set:
            row.default_api_key_enc = encrypt_secret(data.default_api_key) if data.default_api_key else None
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def delete(self, integrator_id: uuid.UUID) -> None:
        row = await self.get_or_404(integrator_id)
        await self._session.delete(row)
        await self._session.flush()

    @staticmethod
    def to_response(row: EBelgeIntegrator) -> dict:
        provider = get_provider(row.provider_code)
        return {
            "id": str(row.id),
            "name": row.name,
            "provider_code": row.provider_code,
            "provider_label": provider.label if provider else row.provider_code,
            "provider_ready": provider.ready if provider else False,
            "environment": row.environment,
            "base_url": row.base_url,
            "default_vkn": row.default_vkn,
            "default_username": row.default_username,
            "default_sender_alias": row.default_sender_alias,
            "default_mailbox_alias": row.default_mailbox_alias,
            "is_active": row.is_active,
            "has_default_password": bool(row.default_password_enc),
            "has_default_api_key": bool(row.default_api_key_enc),
            "default_api_key_masked": _mask(decrypt_secret(row.default_api_key_enc)),
            "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        }
