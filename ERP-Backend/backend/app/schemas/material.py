import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.inventory_constants import MaterialType, ProcurementType
from app.core.otv_codes import OTV_CODE_BY_CODE
from app.core.turkey_vat_rates import normalize_and_validate_kdv_rate
from app.core.withholding_codes import WITHHOLDING_CODE_BY_CODE


class MaterialCreate(BaseModel):
    material_number: str = Field(..., max_length=40)
    name: str = Field(..., max_length=200)
    short_name: str | None = Field(None, max_length=50)
    description: str | None = None
    material_type: str = Field(..., max_length=40)
    material_group_id: uuid.UUID | None = None
    procurement_type: str = Field(..., max_length=40)

    base_unit_of_measure_id: uuid.UUID
    purchase_unit_of_measure_id: uuid.UUID | None = None
    sales_unit_of_measure_id: uuid.UUID | None = None
    stock_unit_of_measure_id: uuid.UUID | None = None

    purchase_price: Annotated[Decimal, Field(default=Decimal("0"), ge=0, le=Decimal("99999999999999.9999"))] = Decimal("0")
    sales_price: Annotated[Decimal, Field(default=Decimal("0"), ge=0, le=Decimal("99999999999999.9999"))] = Decimal("0")
    currency: str = Field(default="TRY", max_length=3)
    brand: str | None = Field(None, max_length=120)
    vat_rate: Annotated[Decimal, Field(default=Decimal("20"))] = Decimal("20")
    purchase_vat_rate: Annotated[Decimal | None, Field(None)] = None
    sales_vat_rate: Annotated[Decimal | None, Field(None)] = None
    special_consumption_tax_rate: Annotated[Decimal, Field(default=Decimal("0"))] = Decimal("0")
    special_consumption_tax_code: str | None = Field(None, max_length=10)
    withholding_tax_code: str | None = Field(None, max_length=10)

    stock_management_enabled: bool = True
    batch_tracking_enabled: bool = False
    serial_tracking_enabled: bool = False
    allow_negative_stock: bool = False
    min_stock_level: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    max_stock_level: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    critical_stock_level: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    reorder_quantity: Annotated[Decimal | None, Field(None, ge=0)] = None
    lead_time_days: int | None = Field(None, ge=0, le=2_147_483_647)

    gtin: str | None = Field(None, max_length=14)
    gl_account_code: str | None = Field(None, max_length=20)
    is_active: bool = True

    bundle_type: str | None = None

    sales_discount_rate: Annotated[Decimal, Field(default=Decimal("0"), ge=0, le=100)] = Decimal("0")
    assembly_duration: Annotated[Decimal | None, Field(None, ge=0)] = None
    assembly_duration_unit: str | None = Field(None, max_length=20)
    internal_note: str | None = None

    legacy_material_number: str | None = Field(None, max_length=50)
    source_system: str | None = Field(None, max_length=50)
    migration_notes: str | None = None
    all_branches: bool = False
    branch_ids: list[uuid.UUID] = Field(default_factory=list)
    default_warehouse_id: uuid.UUID | None = None
    warehouse_ids: list[uuid.UUID] = Field(default_factory=list)

    # Genişletilmiş ana veri (fiziksel / gümrük / raf ömrü / kalite / blok / ABC / görsel / GL JSON)
    weight_net: Annotated[Decimal | None, Field(None, ge=0)] = None
    weight_gross: Annotated[Decimal | None, Field(None, ge=0)] = None
    volume: Annotated[Decimal | None, Field(None, ge=0)] = None
    length: Annotated[Decimal | None, Field(None, ge=0)] = None
    width: Annotated[Decimal | None, Field(None, ge=0)] = None
    height: Annotated[Decimal | None, Field(None, ge=0)] = None
    package_type: str | None = Field(None, max_length=40)
    units_per_package: int | None = Field(None, ge=0)
    customs_tariff_number: str | None = Field(None, max_length=12)
    country_of_origin: str | None = Field(None, max_length=2)
    import_duty_rate: Annotated[Decimal | None, Field(None, ge=0)] = None
    shelf_life_days: int | None = Field(None, ge=0)
    expiry_tracking_enabled: bool = False
    min_remaining_shelf_life_pct: Annotated[Decimal | None, Field(None, ge=0, le=100)] = None
    storage_temperature_min: Decimal | None = None
    storage_temperature_max: Decimal | None = None
    humidity_min: Annotated[Decimal | None, Field(None, ge=0, le=100)] = None
    humidity_max: Annotated[Decimal | None, Field(None, ge=0, le=100)] = None
    storage_conditions: str | None = None
    hazardous_material: bool = False
    hazardous_class: str | None = Field(None, max_length=20)
    quality_inspection_required: bool = False
    inspection_type: str | None = Field(None, max_length=20)
    certificate_required: bool = False
    tolerance_plus: Annotated[Decimal | None, Field(None, ge=0)] = None
    tolerance_minus: Annotated[Decimal | None, Field(None, ge=0)] = None
    purchase_blocked: bool = False
    sales_blocked: bool = False
    production_blocked: bool = False
    discontinuation_date: date | None = None
    abc_class: str | None = Field(None, max_length=1)
    xyz_class: str | None = Field(None, max_length=1)
    image_url: str | None = Field(None, max_length=500)
    thumbnail_url: str | None = Field(None, max_length=500)
    document_urls: dict[str, Any] | None = None
    gl_accounts: dict[str, Any] | None = None

    @field_validator("bundle_type")
    @classmethod
    def validate_bundle_type_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"DYNAMIC", "STATIC"}
        if v.upper() not in allowed:
            raise ValueError(f"bundle_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))} veya null")
        return v.upper()

    @field_validator("assembly_duration_unit")
    @classmethod
    def validate_assembly_duration_unit_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"HOUR", "MINUTE", "DAY"}
        u = v.strip().upper()
        if u not in allowed:
            raise ValueError(f"assembly_duration_unit şu değerlerden biri olmalı: {', '.join(sorted(allowed))}")
        return u

    @field_validator("material_type")
    @classmethod
    def validate_material_type(cls, v: str) -> str:
        allowed = {
            MaterialType.RAW_MATERIAL,
            MaterialType.SEMI_FINISHED,
            MaterialType.FINISHED_GOOD,
            MaterialType.TRADING_GOOD,
            MaterialType.SERVICE,
        }
        if v not in allowed:
            raise ValueError(
                f"material_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}",
            )
        return v

    @field_validator("procurement_type")
    @classmethod
    def validate_procurement_type(cls, v: str) -> str:
        allowed = {
            ProcurementType.PURCHASE,
            ProcurementType.PRODUCTION,
            ProcurementType.BOTH,
            ProcurementType.NONE,
        }
        if v not in allowed:
            raise ValueError(
                f"procurement_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}",
            )
        return v

    @field_validator("vat_rate")
    @classmethod
    def validate_vat_rate_create(cls, v: Decimal) -> Decimal:
        return normalize_and_validate_kdv_rate(v)

    @field_validator("purchase_vat_rate", "sales_vat_rate")
    @classmethod
    def validate_split_vat_rate_create(cls, v: Decimal | None) -> Decimal | None:
        if v is None:
            return v
        return normalize_and_validate_kdv_rate(v)

    @field_validator("package_type")
    @classmethod
    def validate_package_type_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"KOLI", "PALET", "VARIL", "TORBA", "DIGER"}
        u = v.strip().upper()
        if u not in allowed:
            raise ValueError(f"package_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))} veya null")
        return u

    @field_validator("withholding_tax_code")
    @classmethod
    def validate_withholding_tax_code_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        code = v.strip()
        if code == "":
            return None
        if code not in WITHHOLDING_CODE_BY_CODE:
            raise ValueError("Geçersiz tevkifat kodu (katalogda yok).")
        return code

    @field_validator("special_consumption_tax_code")
    @classmethod
    def validate_otv_code_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        code = v.strip()
        if code == "":
            return None
        if code not in OTV_CODE_BY_CODE:
            raise ValueError("Geçersiz ÖTV vergi türü kodu (GİB katalogunda yok).")
        return code

    @field_validator("country_of_origin")
    @classmethod
    def validate_country_of_origin_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        u = v.strip().upper()
        if len(u) != 2 or not u.isalpha():
            raise ValueError("country_of_origin ISO 3166-1 alpha-2 (2 harf) olmalıdır.")
        return u

    @field_validator("inspection_type")
    @classmethod
    def validate_inspection_type_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"INCOMING", "OUTGOING", "BOTH"}
        u = v.strip().upper()
        if u not in allowed:
            raise ValueError(f"inspection_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}")
        return u

    @field_validator("abc_class")
    @classmethod
    def validate_abc_class_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        u = v.strip().upper()
        if u not in {"A", "B", "C"}:
            raise ValueError("abc_class A, B veya C olmalıdır.")
        return u

    @field_validator("xyz_class")
    @classmethod
    def validate_xyz_class_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        u = v.strip().upper()
        if u not in {"X", "Y", "Z"}:
            raise ValueError("xyz_class X, Y veya Z olmalıdır.")
        return u

    @model_validator(mode="after")
    def validate_branch_scope_create(cls, data: "MaterialCreate") -> "MaterialCreate":
        if data.all_branches and data.branch_ids:
            raise ValueError("Tüm şubeler seçiliyken branch_ids gönderilmemelidir.")
        if (
            data.storage_temperature_min is not None
            and data.storage_temperature_max is not None
            and data.storage_temperature_min > data.storage_temperature_max
        ):
            raise ValueError("storage_temperature_min, storage_temperature_max değerinden büyük olamaz.")
        if data.humidity_min is not None and data.humidity_max is not None and data.humidity_min > data.humidity_max:
            raise ValueError("humidity_min, humidity_max değerinden büyük olamaz.")
        return data

    @model_validator(mode="after")
    def validate_otv_rate_requires_code_create(cls, data: "MaterialCreate") -> "MaterialCreate":
        # ÖTV oranı > 0 ise GİB vergi türü kodu zorunlu: aksi halde bu malzemeyle üretilen
        # satış faturaları POST edilir ama e-Fatura üretiminde kod eksikliği 400 verir ve
        # POSTED fatura düzeltilemediği için kalıcı "gönderilemez fatura" tuzağı oluşur.
        if data.special_consumption_tax_rate and data.special_consumption_tax_rate > 0 and not data.special_consumption_tax_code:
            raise ValueError("ÖTV oranı girildiğinde ÖTV vergi türü kodu (GİB) da seçilmelidir.")
        return data


class MaterialPatch(BaseModel):
    name: str | None = Field(None, max_length=200)
    short_name: str | None = Field(None, max_length=50)
    description: str | None = None
    material_group_id: uuid.UUID | None = None
    procurement_type: str | None = Field(None, max_length=40)
    purchase_unit_of_measure_id: uuid.UUID | None = None
    sales_unit_of_measure_id: uuid.UUID | None = None
    stock_unit_of_measure_id: uuid.UUID | None = None
    purchase_price: Annotated[Decimal | None, Field(None, ge=0)] = None
    sales_price: Annotated[Decimal | None, Field(None, ge=0)] = None
    currency: str | None = Field(None, max_length=3)
    brand: str | None = Field(None, max_length=120)
    vat_rate: Decimal | None = None
    purchase_vat_rate: Decimal | None = None
    sales_vat_rate: Decimal | None = None
    special_consumption_tax_rate: Decimal | None = None
    special_consumption_tax_code: str | None = Field(None, max_length=10)
    withholding_tax_code: str | None = Field(None, max_length=10)
    stock_management_enabled: bool | None = None
    batch_tracking_enabled: bool | None = None
    serial_tracking_enabled: bool | None = None
    allow_negative_stock: bool | None = None
    min_stock_level: Annotated[Decimal | None, Field(None, ge=0)] = None
    max_stock_level: Annotated[Decimal | None, Field(None, ge=0)] = None
    critical_stock_level: Annotated[Decimal | None, Field(None, ge=0)] = None
    reorder_quantity: Annotated[Decimal | None, Field(None, ge=0)] = None
    lead_time_days: int | None = Field(None, ge=0, le=2_147_483_647)
    gtin: str | None = Field(None, max_length=14)
    gl_account_code: str | None = Field(None, max_length=20)
    is_active: bool | None = None
    bundle_type: str | None = None
    sales_discount_rate: Annotated[Decimal | None, Field(None, ge=0, le=100)] = None
    assembly_duration: Annotated[Decimal | None, Field(None, ge=0)] = None
    assembly_duration_unit: str | None = Field(None, max_length=20)
    internal_note: str | None = None
    legacy_material_number: str | None = Field(None, max_length=50)
    source_system: str | None = Field(None, max_length=50)
    migration_notes: str | None = None
    all_branches: bool | None = None
    branch_ids: list[uuid.UUID] | None = None
    default_warehouse_id: uuid.UUID | None = None
    warehouse_ids: list[uuid.UUID] | None = None

    weight_net: Annotated[Decimal | None, Field(None, ge=0)] = None
    weight_gross: Annotated[Decimal | None, Field(None, ge=0)] = None
    volume: Annotated[Decimal | None, Field(None, ge=0)] = None
    length: Annotated[Decimal | None, Field(None, ge=0)] = None
    width: Annotated[Decimal | None, Field(None, ge=0)] = None
    height: Annotated[Decimal | None, Field(None, ge=0)] = None
    package_type: str | None = Field(None, max_length=40)
    units_per_package: int | None = Field(None, ge=0)
    customs_tariff_number: str | None = Field(None, max_length=12)
    country_of_origin: str | None = Field(None, max_length=2)
    import_duty_rate: Annotated[Decimal | None, Field(None, ge=0)] = None
    shelf_life_days: int | None = Field(None, ge=0)
    expiry_tracking_enabled: bool | None = None
    min_remaining_shelf_life_pct: Annotated[Decimal | None, Field(None, ge=0, le=100)] = None
    storage_temperature_min: Decimal | None = None
    storage_temperature_max: Decimal | None = None
    humidity_min: Annotated[Decimal | None, Field(None, ge=0, le=100)] = None
    humidity_max: Annotated[Decimal | None, Field(None, ge=0, le=100)] = None
    storage_conditions: str | None = None
    hazardous_material: bool | None = None
    hazardous_class: str | None = Field(None, max_length=20)
    quality_inspection_required: bool | None = None
    inspection_type: str | None = Field(None, max_length=20)
    certificate_required: bool | None = None
    tolerance_plus: Annotated[Decimal | None, Field(None, ge=0)] = None
    tolerance_minus: Annotated[Decimal | None, Field(None, ge=0)] = None
    purchase_blocked: bool | None = None
    sales_blocked: bool | None = None
    production_blocked: bool | None = None
    discontinuation_date: date | None = None
    abc_class: str | None = Field(None, max_length=1)
    xyz_class: str | None = Field(None, max_length=1)
    image_url: str | None = Field(None, max_length=500)
    thumbnail_url: str | None = Field(None, max_length=500)
    document_urls: dict[str, Any] | None = None
    gl_accounts: dict[str, Any] | None = None

    @field_validator("bundle_type")
    @classmethod
    def validate_bundle_type_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"DYNAMIC", "STATIC"}
        if v.upper() not in allowed:
            raise ValueError(f"bundle_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))} veya null")
        return v.upper()

    @field_validator("assembly_duration_unit")
    @classmethod
    def validate_assembly_duration_unit_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"HOUR", "MINUTE", "DAY"}
        u = v.strip().upper()
        if u not in allowed:
            raise ValueError(f"assembly_duration_unit şu değerlerden biri olmalı: {', '.join(sorted(allowed))}")
        return u

    @field_validator("procurement_type")
    @classmethod
    def validate_procurement_type_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {
            ProcurementType.PURCHASE,
            ProcurementType.PRODUCTION,
            ProcurementType.BOTH,
            ProcurementType.NONE,
        }
        if v not in allowed:
            raise ValueError(
                f"procurement_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}",
            )
        return v

    @field_validator("vat_rate", "purchase_vat_rate", "sales_vat_rate")
    @classmethod
    def validate_vat_rate_patch(cls, v: Decimal | None) -> Decimal | None:
        if v is None:
            return v
        return normalize_and_validate_kdv_rate(v)

    @field_validator("package_type")
    @classmethod
    def validate_package_type_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"KOLI", "PALET", "VARIL", "TORBA", "DIGER"}
        u = v.strip().upper()
        if u not in allowed:
            raise ValueError(f"package_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))} veya null")
        return u

    @field_validator("withholding_tax_code")
    @classmethod
    def validate_withholding_tax_code_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        code = v.strip()
        if code == "":
            return None
        if code not in WITHHOLDING_CODE_BY_CODE:
            raise ValueError("Geçersiz tevkifat kodu (katalogda yok).")
        return code

    @field_validator("special_consumption_tax_code")
    @classmethod
    def validate_otv_code_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        code = v.strip()
        if code == "":
            return None
        if code not in OTV_CODE_BY_CODE:
            raise ValueError("Geçersiz ÖTV vergi türü kodu (GİB katalogunda yok).")
        return code

    @field_validator("country_of_origin")
    @classmethod
    def validate_country_of_origin_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        u = v.strip().upper()
        if len(u) != 2 or not u.isalpha():
            raise ValueError("country_of_origin ISO 3166-1 alpha-2 (2 harf) olmalıdır.")
        return u

    @field_validator("inspection_type")
    @classmethod
    def validate_inspection_type_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"INCOMING", "OUTGOING", "BOTH"}
        u = v.strip().upper()
        if u not in allowed:
            raise ValueError(f"inspection_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}")
        return u

    @field_validator("abc_class")
    @classmethod
    def validate_abc_class_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        u = v.strip().upper()
        if u not in {"A", "B", "C"}:
            raise ValueError("abc_class A, B veya C olmalıdır.")
        return u

    @field_validator("xyz_class")
    @classmethod
    def validate_xyz_class_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        u = v.strip().upper()
        if u not in {"X", "Y", "Z"}:
            raise ValueError("xyz_class X, Y veya Z olmalıdır.")
        return u

    @model_validator(mode="after")
    def validate_branch_scope_patch(cls, data: "MaterialPatch") -> "MaterialPatch":
        if data.all_branches is True and data.branch_ids:
            raise ValueError("Tüm şubeler seçiliyken branch_ids gönderilmemelidir.")
        if (
            data.storage_temperature_min is not None
            and data.storage_temperature_max is not None
            and data.storage_temperature_min > data.storage_temperature_max
        ):
            raise ValueError("storage_temperature_min, storage_temperature_max değerinden büyük olamaz.")
        if data.humidity_min is not None and data.humidity_max is not None and data.humidity_min > data.humidity_max:
            raise ValueError("humidity_min, humidity_max değerinden büyük olamaz.")
        return data


class MaterialMovementAnalytics(BaseModel):
    """Stok hareketlerinden türetilen salt okunur miktar özetleri (101 / 601)."""

    last_purchase_quantity: Decimal | None = None
    average_purchase_quantity: Decimal | None = None
    purchase_receipt_movement_count: int = 0
    last_sales_quantity: Decimal | None = None
    average_sales_quantity: Decimal | None = None
    sales_delivery_movement_count: int = 0


class MaterialResponse(BaseModel):
    id: uuid.UUID
    material_number: str
    name: str
    short_name: str | None
    description: str | None
    material_type: str
    material_group_id: uuid.UUID | None
    procurement_type: str
    base_unit_of_measure_id: uuid.UUID
    purchase_unit_of_measure_id: uuid.UUID | None
    sales_unit_of_measure_id: uuid.UUID | None
    stock_unit_of_measure_id: uuid.UUID | None
    purchase_price: Decimal
    sales_price: Decimal
    last_purchase_unit_price: Decimal | None = None
    last_purchase_at: datetime | None = None
    average_purchase_unit_price: Decimal | None = None
    currency: str
    brand: str | None
    vat_rate: Decimal
    purchase_vat_rate: Decimal | None
    sales_vat_rate: Decimal | None
    special_consumption_tax_rate: Decimal
    special_consumption_tax_code: str | None = None
    withholding_tax_code: str | None
    stock_management_enabled: bool
    batch_tracking_enabled: bool
    serial_tracking_enabled: bool
    allow_negative_stock: bool
    min_stock_level: Decimal
    max_stock_level: Decimal
    critical_stock_level: Decimal
    reorder_quantity: Decimal | None
    lead_time_days: int | None
    gtin: str | None
    gl_account_code: str | None
    is_active: bool
    bundle_type: str | None
    sales_discount_rate: Decimal
    assembly_duration: Decimal | None = None
    assembly_duration_unit: str | None = None
    internal_note: str | None = None
    legacy_material_number: str | None
    source_system: str | None
    migration_notes: str | None
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None
    movement_analytics: MaterialMovementAnalytics | None = None
    all_branches: bool = False
    branch_ids: list[uuid.UUID] = Field(default_factory=list)
    default_warehouse_id: uuid.UUID | None = None
    warehouse_ids: list[uuid.UUID] = Field(default_factory=list)

    weight_net: Decimal | None = None
    weight_gross: Decimal | None = None
    volume: Decimal | None = None
    length: Decimal | None = None
    width: Decimal | None = None
    height: Decimal | None = None
    package_type: str | None = None
    units_per_package: int | None = None
    customs_tariff_number: str | None = None
    country_of_origin: str | None = None
    import_duty_rate: Decimal | None = None
    shelf_life_days: int | None = None
    expiry_tracking_enabled: bool = False
    min_remaining_shelf_life_pct: Decimal | None = None
    storage_temperature_min: Decimal | None = None
    storage_temperature_max: Decimal | None = None
    humidity_min: Decimal | None = None
    humidity_max: Decimal | None = None
    storage_conditions: str | None = None
    hazardous_material: bool = False
    hazardous_class: str | None = None
    quality_inspection_required: bool = False
    inspection_type: str | None = None
    certificate_required: bool = False
    tolerance_plus: Decimal | None = None
    tolerance_minus: Decimal | None = None
    purchase_blocked: bool = False
    sales_blocked: bool = False
    production_blocked: bool = False
    discontinuation_date: date | None = None
    abc_class: str | None = None
    xyz_class: str | None = None
    image_url: str | None = None
    thumbnail_url: str | None = None
    document_urls: dict[str, Any] | None = None
    gl_accounts: dict[str, Any] | None = None

    model_config = {"from_attributes": True}


MaterialBulkImportMode = Literal["all_or_nothing", "skip_errors"]


class MaterialBulkImportRequest(BaseModel):
    """Toplu malzeme oluşturma (en fazla 500 satır)."""

    items: Annotated[list[MaterialCreate], Field(..., max_length=500)]
    mode: MaterialBulkImportMode = "skip_errors"

    @model_validator(mode="after")
    def validate_items_not_empty(cls, data: "MaterialBulkImportRequest") -> "MaterialBulkImportRequest":
        if not data.items:
            raise ValueError("En az bir malzeme satırı gerekli.")
        return data


class MaterialBulkImportResultItem(BaseModel):
    row_index: int = Field(..., ge=0)
    ok: bool
    material_id: uuid.UUID | None = None
    material_number: str | None = None
    error: str | None = None
    field: str | None = None


class MaterialBulkImportResponse(BaseModel):
    total: int
    success: int
    failed: int
    items: list[MaterialBulkImportResultItem]


class MaterialBulkQueueItem(MaterialCreate):
    """Arka plan toplu içe aktarma satırı: numara boşsa worker atar; açılış stoğu opsiyonel."""

    material_number: str = Field(default="", max_length=40)
    # Negatif değer: açılış stoğu eksiye yazılır (562). Malzemede negatif stok izni gerekir.
    opening_quantity: Decimal | None = None


class MaterialBulkImportJobRequest(BaseModel):
    mode: MaterialBulkImportMode = "skip_errors"
    items: Annotated[list[MaterialBulkQueueItem], Field(..., min_length=1, max_length=20000)]

    @model_validator(mode="after")
    def validate_items_not_empty(cls, data: "MaterialBulkImportJobRequest") -> "MaterialBulkImportJobRequest":
        if not data.items:
            raise ValueError("En az bir malzeme satırı gerekli.")
        return data


class MaterialImportJobCreateResponse(BaseModel):
    job_id: uuid.UUID
    status: Literal["pending"] = "pending"


class MaterialImportJobStatusResponse(BaseModel):
    id: uuid.UUID
    status: str
    mode: str
    progress_current: int
    progress_total: int
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    error_message: str | None
    result: MaterialBulkImportResponse | None = None