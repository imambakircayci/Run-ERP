"""e-Belge bağlantı orkestrasyonu: efektif kimlik çözümleme + sağlayıcı dağıtımı.

Efektif kimlik = şirket (tenant) override değeri varsa o, yoksa entegratör varsayılanı.
Sağlayıcıya göre ilgili adaptör çağrılır (şu an yalnızca NES hazır).
"""

from __future__ import annotations

from dataclasses import dataclass

from app.core.ebelge_providers import get_provider
from app.core.encryption import decrypt_secret
from app.models.ebelge_integrator import EBelgeIntegrator
from app.models.ebelge_settings import EBelgeSettings
from app.services.ebelge_nes_service import ConnResult, nes_test_connection


@dataclass
class EffectiveConn:
    provider_code: str
    base_url: str | None
    environment: str
    api_key: str | None
    username: str | None
    password: str | None
    vkn: str | None = None
    sender_alias: str | None = None
    mailbox_alias: str | None = None
    einvoice_prefix: str = "AAA"
    earchive_prefix: str = "EAR"


def _override(tenant_value: str | None, default_value: str | None) -> str | None:
    return tenant_value if tenant_value else default_value


def resolve_effective(integrator: EBelgeIntegrator, settings: EBelgeSettings | None) -> EffectiveConn:
    provider = get_provider(integrator.provider_code)
    environment = (settings.environment if settings and settings.environment else None) or integrator.environment

    base_url = integrator.base_url
    if not base_url and provider:
        base_url = provider.base_url_prod if environment == "prod" else provider.base_url_test

    tenant_api_key = decrypt_secret(settings.api_key_enc) if settings else None
    tenant_password = decrypt_secret(settings.password_enc) if settings else None

    return EffectiveConn(
        provider_code=integrator.provider_code,
        base_url=base_url,
        environment=environment,
        api_key=_override(tenant_api_key, decrypt_secret(integrator.default_api_key_enc)),
        username=_override(settings.username if settings else None, integrator.default_username),
        password=_override(tenant_password, decrypt_secret(integrator.default_password_enc)),
        vkn=_override(settings.vkn if settings else None, integrator.default_vkn),
        sender_alias=_override(settings.sender_alias if settings else None, integrator.default_sender_alias),
        mailbox_alias=_override(settings.mailbox_alias if settings else None, integrator.default_mailbox_alias),
        einvoice_prefix=(settings.einvoice_prefix if settings else None) or "AAA",
        earchive_prefix=(settings.earchive_prefix if settings else None) or "EAR",
    )


async def test_connection(conn: EffectiveConn) -> ConnResult:
    provider = get_provider(conn.provider_code)
    if provider is None:
        return ConnResult(ok=False, message=f"Bilinmeyen sağlayıcı: {conn.provider_code}")
    if not provider.ready:
        return ConnResult(
            ok=False,
            message=f"'{provider.label}' için bağlantı katmanı henüz hazır değil (yakında).",
        )
    if conn.provider_code == "nes":
        return await nes_test_connection(
            base_url=conn.base_url,
            api_key=conn.api_key,
            username=conn.username,
            password=conn.password,
        )
    return ConnResult(ok=False, message="Bu sağlayıcı için bağlantı testi tanımlı değil.")
