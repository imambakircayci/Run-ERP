from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.encryption import decrypt_secret, encrypt_secret
from app.models.ebelge_settings import EBelgeSettings
from app.repositories.ebelge_settings_repository import EBelgeSettingsRepository
from app.schemas.ebelge import EBelgeSettingsUpdate

# Gizli olmayan, doğrudan kopyalanan alanlar (integrator_id dahil — None'a da set edilebilir).
_PLAIN_FIELDS = (
    "environment",
    "vkn",
    "username",
    "sender_alias",
    "mailbox_alias",
    "einvoice_prefix",
    "earchive_prefix",
    "edespatch_prefix",
    "serial_year",
    "auto_send",
    "auto_accept_incoming",
    "auto_save_incoming",
)


@dataclass
class NesCredentials:
    """Çözülmüş kimlik bilgileri (yalnızca sunucu içi kullanım — bağlantı/gönderim)."""

    integrator_id: str | None
    environment: str
    vkn: str | None
    username: str | None
    password: str | None
    api_key: str | None
    sender_alias: str | None
    mailbox_alias: str | None


def _mask(value: str | None) -> str | None:
    if not value:
        return None
    if len(value) <= 4:
        return "••••"
    return "••••••••" + value[-4:]


class EBelgeSettingsService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = EBelgeSettingsRepository(session)

    async def get_or_create_defaults(self) -> EBelgeSettings:
        row = await self._repo.get_singleton()
        if row:
            return row
        row = EBelgeSettings()
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def patch(self, data: EBelgeSettingsUpdate) -> EBelgeSettings:
        row = await self.get_or_create_defaults()
        fields_set = data.model_fields_set

        # integrator_id açıkça gönderildiyse (None dahil) güncellenir.
        if "integrator_id" in fields_set:
            row.integrator_id = data.integrator_id

        for field in _PLAIN_FIELDS:
            if field in fields_set:
                value = getattr(data, field)
                if value is not None:
                    setattr(row, field, value)

        if "password" in fields_set:
            row.password_enc = encrypt_secret(data.password) if data.password else None
        if "api_key" in fields_set:
            row.api_key_enc = encrypt_secret(data.api_key) if data.api_key else None

        await self._session.flush()
        await self._session.refresh(row)
        return row

    @staticmethod
    def to_response(row: EBelgeSettings) -> dict:
        return {
            "integrator_id": str(row.integrator_id) if row.integrator_id else None,
            "environment": row.environment,
            "vkn": row.vkn,
            "username": row.username,
            "sender_alias": row.sender_alias,
            "mailbox_alias": row.mailbox_alias,
            "einvoice_prefix": row.einvoice_prefix,
            "earchive_prefix": row.earchive_prefix,
            "edespatch_prefix": row.edespatch_prefix,
            "serial_year": row.serial_year,
            "auto_send": row.auto_send,
            "auto_accept_incoming": row.auto_accept_incoming,
            "auto_save_incoming": row.auto_save_incoming,
            "has_api_key": bool(row.api_key_enc),
            "has_password": bool(row.password_enc),
            "api_key_masked": _mask(decrypt_secret(row.api_key_enc)),
            "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        }

    async def get_credentials(self) -> NesCredentials:
        """Çözülmüş kimlik bilgileri — bağlantı/gönderim katmanı için sunucu içi kullanım."""
        row = await self.get_or_create_defaults()
        return NesCredentials(
            integrator_id=str(row.integrator_id) if row.integrator_id else None,
            environment=row.environment,
            vkn=row.vkn,
            username=row.username,
            password=decrypt_secret(row.password_enc),
            api_key=decrypt_secret(row.api_key_enc),
            sender_alias=row.sender_alias,
            mailbox_alias=row.mailbox_alias,
        )
