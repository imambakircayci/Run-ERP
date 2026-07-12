"""Desteklenen e-Belge entegratör sağlayıcıları (provider registry).

Her sağlayıcının kendi API sözleşmesi farklıdır; backend'de `provider_code`'a göre
ayrı adaptör kullanılır. Şu an yalnızca NES adaptörü hazır (`ready=True`); diğerleri
tanımlı ama bağlantı katmanı ileride eklenecek.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ProviderDef:
    code: str
    label: str
    ready: bool
    base_url_test: str | None = None
    base_url_prod: str | None = None


PROVIDERS: tuple[ProviderDef, ...] = (
    ProviderDef(
        code="nes",
        label="NES e-Çözüm",
        ready=True,
        base_url_test="https://apitest.nes.com.tr",
        base_url_prod="https://api.nes.com.tr",
    ),
    ProviderDef(code="logo", label="Logo e-Çözümler", ready=False),
    ProviderDef(code="uyumsoft", label="Uyumsoft", ready=False),
    ProviderDef(code="foriba", label="Foriba / SOVOS", ready=False),
)

_BY_CODE = {p.code: p for p in PROVIDERS}


def get_provider(code: str) -> ProviderDef | None:
    return _BY_CODE.get(code)


def is_valid_provider(code: str) -> bool:
    return code in _BY_CODE


def providers_payload() -> list[dict]:
    return [
        {
            "code": p.code,
            "label": p.label,
            "ready": p.ready,
            "base_url_test": p.base_url_test,
            "base_url_prod": p.base_url_prod,
        }
        for p in PROVIDERS
    ]
