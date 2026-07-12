"""e-Belge API şemaları (entegratör tanımları + tenant başına ayarlar).

Gizli alanlar (api_key, parola) yanıtta DÜZ METİN dönmez; maskeli gösterim +
`has_*` bayrakları döner. Güncelleme gövdesinde gizli alanlar opsiyoneldir:
gönderilmezse mevcut değer korunur, boş string gönderilirse temizlenir.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


# ─────────────────────────── Entegratör (public) ───────────────────────────

class EBelgeIntegratorResponse(BaseModel):
    id: uuid.UUID
    name: str
    provider_code: str
    provider_label: str | None = None
    provider_ready: bool = False
    environment: str
    base_url: str | None = None
    default_vkn: str | None = None
    default_username: str | None = None
    default_sender_alias: str | None = None
    default_mailbox_alias: str | None = None
    is_active: bool
    # Gizli alanlar — düz metin dönmez
    has_default_password: bool
    has_default_api_key: bool
    default_api_key_masked: str | None = None
    updated_at: datetime | None = None


class EBelgeIntegratorCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    provider_code: str = Field(min_length=1, max_length=32)
    environment: str = Field(default="test", pattern="^(test|prod)$")
    base_url: str | None = Field(default=None, max_length=512)
    default_vkn: str | None = Field(default=None, max_length=11)
    default_username: str | None = Field(default=None, max_length=255)
    default_password: str | None = Field(default=None, max_length=255)
    default_api_key: str | None = Field(default=None, max_length=255)
    default_sender_alias: str | None = Field(default=None, max_length=255)
    default_mailbox_alias: str | None = Field(default=None, max_length=255)
    is_active: bool = True


class EBelgeIntegratorUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    provider_code: str | None = Field(default=None, min_length=1, max_length=32)
    environment: str | None = Field(default=None, pattern="^(test|prod)$")
    base_url: str | None = Field(default=None, max_length=512)
    default_vkn: str | None = Field(default=None, max_length=11)
    default_username: str | None = Field(default=None, max_length=255)
    default_password: str | None = Field(default=None, max_length=255)
    default_api_key: str | None = Field(default=None, max_length=255)
    default_sender_alias: str | None = Field(default=None, max_length=255)
    default_mailbox_alias: str | None = Field(default=None, max_length=255)
    is_active: bool | None = None


# ─────────────────────── Tenant başına ayarlar (atama) ───────────────────────

class DocumentAnswerRequest(BaseModel):
    decision: Literal["KABUL", "RED"]
    note: str | None = Field(default=None, max_length=500)


class EBelgeLineInput(BaseModel):
    name: str = Field(min_length=1, max_length=500)
    quantity: float = Field(gt=0)
    unit_code: str = Field(default="C62", max_length=10)
    unit_price: float = Field(ge=0)
    vat_rate: float = Field(default=20, ge=0, le=100)
    discount_rate: float = Field(default=0, ge=0, le=100)
    note: str | None = Field(default=None, max_length=500)


class EBelgeReturnRefInput(BaseModel):
    invoice_id: str = Field(min_length=1, max_length=16)
    issue_date: str = Field(min_length=10, max_length=10)  # YYYY-MM-DD


# ─────────── Gelen e-fatura → satınalma eşleştirme (yazma) ───────────

class EBelgeMatchCreateLine(BaseModel):
    """Senaryo B: e-fatura satırının eşlendiği malzeme + giriş deposu."""
    incoming_index: int = Field(ge=0)
    material_id: uuid.UUID
    warehouse_id: uuid.UUID


class EBelgeMatchCreateRequest(BaseModel):
    """e-Faturadan sıfırdan mal kabul + tedarikçi faturası oluştur."""
    partner_id: uuid.UUID | None = None  # yoksa e-fatura VKN'sinden çözülür
    lines: list[EBelgeMatchCreateLine] = Field(min_length=1)


class EBelgeMatchReconcileLine(BaseModel):
    """Senaryo A: gelen e-fatura satırı ↔ mal kabul satırı eşleşmesi."""
    incoming_index: int = Field(ge=0)
    receipt_line_id: uuid.UUID


class EBelgeMatchReconcileRequest(BaseModel):
    """Senaryo A: mevcut (faturalanmamış) mal kabulü e-faturaya göre faturala (SAF oluştur)."""
    receipt_id: uuid.UUID
    matches: list[EBelgeMatchReconcileLine] = Field(default_factory=list)


class EBelgeMatchMissingLine(BaseModel):
    """Senaryo A2: e-faturada olup bizde olmayan kalem — nasıl eklensin (stok / cari)."""
    incoming_index: int = Field(ge=0)
    mode: Literal["stock", "cari"] = "cari"
    material_id: uuid.UUID | None = None  # mode=stock için zorunlu
    warehouse_id: uuid.UUID | None = None  # mode=stock için zorunlu


class EBelgeReconcileAdjustRequest(BaseModel):
    """Senaryo A2: faturalanmış MAK+SAF ile gelen e-fatura mutabakatı (önizleme/uygula)."""
    receipt_id: uuid.UUID
    matches: list[EBelgeMatchReconcileLine] = Field(default_factory=list)
    missing: list[EBelgeMatchMissingLine] = Field(default_factory=list)


class EBelgeCreateRequest(BaseModel):
    profile: Literal["TEMELFATURA", "TICARIFATURA", "EARSIVFATURA"] = "TEMELFATURA"
    invoice_type_code: Literal["SATIS", "IADE"] = "SATIS"
    customer_vkn: str = Field(min_length=10, max_length=11)
    customer_name: str = Field(min_length=1, max_length=255)
    customer_tax_office: str | None = Field(default=None, max_length=100)
    customer_city: str | None = Field(default=None, max_length=100)
    customer_district: str | None = Field(default=None, max_length=100)
    customer_street: str | None = Field(default=None, max_length=255)
    customer_building_number: str | None = Field(default=None, max_length=32)
    customer_postal_zone: str | None = Field(default=None, max_length=16)
    customer_phone: str | None = Field(default=None, max_length=32)
    customer_email: str | None = Field(default=None, max_length=128)
    currency: str = Field(default="TRY", max_length=3)
    exchange_rate: float | None = Field(default=None, gt=0)
    issue_date: str | None = Field(default=None, max_length=10)  # YYYY-MM-DD
    due_date: str | None = Field(default=None, max_length=10)
    notes: list[str] = Field(default_factory=list)
    return_refs: list[EBelgeReturnRefInput] = Field(default_factory=list)
    lines: list[EBelgeLineInput] = Field(min_length=1)
    invoice_id: str | None = Field(default=None, max_length=16)
    as_draft: bool = True


class EBelgeSettingsResponse(BaseModel):
    integrator_id: uuid.UUID | None = None
    environment: str
    vkn: str | None = None
    username: str | None = None
    sender_alias: str | None = None
    mailbox_alias: str | None = None
    einvoice_prefix: str
    earchive_prefix: str
    edespatch_prefix: str
    serial_year: int | None = None
    auto_send: bool
    auto_accept_incoming: bool
    auto_save_incoming: bool
    # Gizli alanlar — düz metin dönmez
    has_api_key: bool
    has_password: bool
    api_key_masked: str | None = None
    updated_at: datetime | None = None


class EBelgeSettingsUpdate(BaseModel):
    integrator_id: uuid.UUID | None = None
    environment: str | None = Field(default=None, pattern="^(test|prod)$")
    vkn: str | None = Field(default=None, max_length=11)
    username: str | None = Field(default=None, max_length=255)
    # Gizli alanlar: gönderilmezse korunur, boş string ile temizlenir.
    password: str | None = Field(default=None, max_length=255)
    api_key: str | None = Field(default=None, max_length=255)
    sender_alias: str | None = Field(default=None, max_length=255)
    mailbox_alias: str | None = Field(default=None, max_length=255)
    einvoice_prefix: str | None = Field(default=None, max_length=3)
    earchive_prefix: str | None = Field(default=None, max_length=3)
    edespatch_prefix: str | None = Field(default=None, max_length=3)
    serial_year: int | None = Field(default=None, ge=2000, le=2999)
    auto_send: bool | None = None
    auto_accept_incoming: bool | None = None
    auto_save_incoming: bool | None = None
