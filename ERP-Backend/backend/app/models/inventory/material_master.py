"""Malzeme ana verisi — tenant şemasında (MARA + basit MARC/MBEW alanları, v1)."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class MaterialMaster(TenantBase):
    __tablename__ = "material_master"
    __table_args__ = (UniqueConstraint("material_number", name="uq_material_master_number"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    material_number: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    short_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    material_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    material_group_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_groups.id", ondelete="SET NULL"),
        nullable=True,
    )
    procurement_type: Mapped[str] = mapped_column(String(40), nullable=False)

    base_unit_of_measure_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=False,
    )
    purchase_unit_of_measure_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=True,
    )
    sales_unit_of_measure_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=True,
    )
    stock_unit_of_measure_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=True,
    )

    purchase_price: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    sales_price: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    # Mal kabul (GR) sonrası hesaplanan özetler — karttan manuel girilmez
    last_purchase_unit_price: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    last_purchase_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    average_purchase_unit_price: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY")
    brand: Mapped[str | None] = mapped_column(String(120), nullable=True)
    vat_rate: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False, default=20)
    purchase_vat_rate: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    sales_vat_rate: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    special_consumption_tax_rate: Mapped[float] = mapped_column(
        Numeric(5, 2), nullable=False, default=0,
    )
    # GİB ÖTV vergi türü kodu (0071/0073/0074/…); ÖTV oranı > 0 ise e-Fatura için zorunlu.
    special_consumption_tax_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    withholding_tax_code: Mapped[str | None] = mapped_column(String(10), nullable=True)

    stock_management_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    batch_tracking_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    serial_tracking_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    allow_negative_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    min_stock_level: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    max_stock_level: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    critical_stock_level: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    reorder_quantity: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    lead_time_days: Mapped[int | None] = mapped_column(Integer, nullable=True)

    gtin: Mapped[str | None] = mapped_column(String(14), nullable=True)
    gl_account_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    all_branches: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
    )

    default_warehouse_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="SET NULL"),
        nullable=True,
    )

    bundle_type: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)

    # Paket / set kartı — satış iskontosu, montaj, iç not
    sales_discount_rate: Mapped[float] = mapped_column(
        Numeric(5, 2), nullable=False, default=0, server_default="0",
        comment="Kart bazlı satış iskonto oranı % (0–100)",
    )
    assembly_duration: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 2), nullable=True, comment="Bir adet paket montaj süresi (pozitif)",
    )
    assembly_duration_unit: Mapped[Optional[str]] = mapped_column(
        String(20), nullable=True, comment="HOUR | MINUTE | DAY",
    )
    internal_note: Mapped[Optional[str]] = mapped_column(
        Text, nullable=True, comment="Sadece iç kullanım notu",
    )

    legacy_material_number: Mapped[str | None] = mapped_column(String(50), nullable=True)
    source_system: Mapped[str | None] = mapped_column(String(50), nullable=True)
    migration_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)

    # ── Fiziksel özellikler ──────────────────────────────────────────────────────
    weight_net: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 4), nullable=True, comment="Net ağırlık (kg)",
    )
    weight_gross: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 4), nullable=True, comment="Brüt ağırlık — ambalajlı (kg)",
    )
    volume: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 6), nullable=True, comment="Hacim (m³)",
    )
    length: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 2), nullable=True, comment="Uzunluk (cm)",
    )
    width: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 2), nullable=True, comment="Genişlik (cm)",
    )
    height: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 2), nullable=True, comment="Yükseklik (cm)",
    )
    package_type: Mapped[Optional[str]] = mapped_column(
        String(40), nullable=True, comment="Ambalaj tipi: KOLI / PALET / VARIL / TORBA / DIGER",
    )
    units_per_package: Mapped[Optional[int]] = mapped_column(
        Integer, nullable=True, comment="Paket başına birim adedi",
    )

    # ── Gümrük / Menşei ──────────────────────────────────────────────────────────
    customs_tariff_number: Mapped[Optional[str]] = mapped_column(
        String(12), nullable=True, comment="GTİP — gümrük tarife istatistik pozisyonu (12 hane)",
    )
    country_of_origin: Mapped[Optional[str]] = mapped_column(
        String(2), nullable=True, comment="Menşei ülke ISO 3166-1 alpha-2 (TR, DE, CN...)",
    )
    import_duty_rate: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 2), nullable=True, comment="İthalat vergi oranı %",
    )

    # ── Raf ömrü / Depolama ─────────────────────────────────────────────────────
    shelf_life_days: Mapped[Optional[int]] = mapped_column(
        Integer, nullable=True, comment="Raf ömrü (gün). 0 veya NULL = sınırsız",
    )
    expiry_tracking_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
        comment="Son kullanma tarihi takibi aktif",
    )
    min_remaining_shelf_life_pct: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 2), nullable=True,
        comment="Mal kabulde kabul edilecek minimum kalan raf ömrü yüzdesi (örn: 70.00)",
    )
    storage_temperature_min: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 1), nullable=True, comment="Minimum depolama sıcaklığı (°C)",
    )
    storage_temperature_max: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 1), nullable=True, comment="Maksimum depolama sıcaklığı (°C)",
    )
    humidity_min: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 1), nullable=True, comment="Minimum nem yüzdesi",
    )
    humidity_max: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 1), nullable=True, comment="Maksimum nem yüzdesi",
    )
    storage_conditions: Mapped[Optional[str]] = mapped_column(
        Text, nullable=True, comment="Depolama koşulları serbest metin",
    )
    hazardous_material: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
        comment="Tehlikeli madde",
    )
    hazardous_class: Mapped[Optional[str]] = mapped_column(
        String(20), nullable=True, comment="ADR tehlike sınıfı (3, 6.1, 8 vb.)",
    )

    # ── Kalite Kontrol ───────────────────────────────────────────────────────────
    quality_inspection_required: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
        comment="Giriş kalite kontrol zorunlu",
    )
    inspection_type: Mapped[Optional[str]] = mapped_column(
        String(20), nullable=True,
        comment="Denetim türü: INCOMING / OUTGOING / BOTH",
    )
    certificate_required: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
        comment="Malzeme sertifikası zorunlu",
    )
    tolerance_plus: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 2), nullable=True, comment="+Tolerans yüzdesi (miktar kabulde)",
    )
    tolerance_minus: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 2), nullable=True, comment="-Tolerans yüzdesi",
    )

    # ── İşlem Blokları ───────────────────────────────────────────────────────────
    purchase_blocked: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
        comment="Satın alma bloğu",
    )
    sales_blocked: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
        comment="Satış bloğu",
    )
    production_blocked: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
        comment="Üretimde kullanım bloğu",
    )
    discontinuation_date: Mapped[Optional[date]] = mapped_column(
        Date, nullable=True, comment="Üretimden kalkış / discontinuation tarihi",
    )

    # ── ABC / XYZ Analizi ────────────────────────────────────────────────────────
    abc_class: Mapped[Optional[str]] = mapped_column(
        String(1), nullable=True,
        comment="ABC sınıfı: A (yüksek değer) / B (orta) / C (düşük)",
    )
    xyz_class: Mapped[Optional[str]] = mapped_column(
        String(1), nullable=True,
        comment="XYZ sınıfı: X (sabit talep) / Y (değişken) / Z (düzensiz)",
    )

    # ── Görsel / Döküman ─────────────────────────────────────────────────────────
    image_url: Mapped[Optional[str]] = mapped_column(
        String(500), nullable=True, comment="Ana ürün görseli URL",
    )
    thumbnail_url: Mapped[Optional[str]] = mapped_column(
        String(500), nullable=True, comment="Küçük görsel URL",
    )
    document_urls: Mapped[Optional[dict[str, Any]]] = mapped_column(
        JSONB, nullable=True,
        comment='Döküman URL\'leri: {"msds": "...", "drawing": "...", "certificate": "..."}',
    )

    # ── Muhasebe Hesapları ───────────────────────────────────────────────────────
    gl_accounts: Mapped[Optional[dict[str, Any]]] = mapped_column(
        JSONB, nullable=True,
        comment='Muhasebe hesap planı: {"stock": "150.01", "cogs": "620.01", "sales": "600.01", "return": "610.01"}',
    )