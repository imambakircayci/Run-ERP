import re
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

PARTNER_TYPES = frozenset({"ORGANIZATION", "PERSON"})
STATUSES = frozenset({"ACTIVE", "PASSIVE"})
ADDRESS_TYPES = frozenset({"INVOICE", "DELIVERY", "HQ", "OTHER"})
E_INVOICE_STATUSES = frozenset({"UNKNOWN", "YES", "NO"})
E_DOC_SEND_METHODS = frozenset({"NONE", "EMAIL", "PORTAL"})

CODE_RE = re.compile(r"^[A-Z0-9._-]{3,32}$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
WEBSITE_RE = re.compile(r"^https?://", re.IGNORECASE)
SWIFT_RE = re.compile(r"^[A-Z0-9]{8}([A-Z0-9]{3})?$")
MERSIS_RE = re.compile(r"^\d{16}$")
TR_IBAN_RE = re.compile(r"^TR\d{24}$")


def _clean_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _clean_digits(value: Any) -> str | None:
    text = _clean_text(value)
    if not text:
        return None
    digits = re.sub(r"\D", "", text)
    return digits or None


def _normalize_tags(value: Any) -> list[str]:
    if not value:
        return []
    if not isinstance(value, list):
        raise ValueError("tags bir dizi olmalıdır.")
    tags: list[str] = []
    for item in value:
        text = _clean_text(item)
        if text:
            tags.append(text)
    return tags


def _validate_email(value: str | None, field_label: str) -> str | None:
    if value is None:
        return None
    if not EMAIL_RE.match(value):
        raise ValueError(f"{field_label} geçerli bir e-posta olmalıdır.")
    return value


def is_valid_vkn(digits: str) -> bool:
    """10 haneli Vergi Kimlik Numarası algoritma doğrulaması."""
    if len(digits) != 10 or not digits.isdigit():
        return False
    v = [int(c) for c in digits]
    total = 0
    for i in range(9):
        tmp = (v[i] + (9 - i)) % 10
        if tmp != 0:
            calc = (tmp * (2 ** (9 - i))) % 9
            total += calc if calc != 0 else 9
    last = (10 - (total % 10)) % 10
    return last == v[9]


def is_valid_tckn(digits: str) -> bool:
    """11 haneli T.C. Kimlik Numarası algoritma doğrulaması."""
    if len(digits) != 11 or not digits.isdigit() or digits[0] == "0":
        return False
    d = [int(c) for c in digits]
    odd_sum = d[0] + d[2] + d[4] + d[6] + d[8]
    even_sum = d[1] + d[3] + d[5] + d[7]
    digit10 = ((odd_sum * 7) - even_sum) % 10
    digit11 = sum(d[:10]) % 10
    return digit10 == d[9] and digit11 == d[10]


def _iban_mod97_valid(iban: str) -> bool:
    """IBAN mod-97 doğrulama basamağı kontrolü (ISO 7064)."""
    rearranged = iban[4:] + iban[:4]
    try:
        numeric = "".join(str(int(ch, 36)) for ch in rearranged)
    except ValueError:
        return False
    return int(numeric) % 97 == 1


def _validate_number_range(
    value: int | float | None,
    *,
    min_value: float,
    max_value: float | None = None,
    field_label: str,
) -> int | float | None:
    if value is None:
        return None
    if value < min_value:
        raise ValueError(f"{field_label} en az {min_value} olmalıdır.")
    if max_value is not None and value > max_value:
        raise ValueError(f"{field_label} en fazla {max_value} olabilir.")
    return value


class PartnerRolesCreate(BaseModel):
    is_customer: bool = False
    is_supplier: bool = False
    is_personnel: bool = False


class PartnerAddressCreate(BaseModel):
    """id: güncellemede mevcut satırı korumak için (opsiyonel)."""

    id: str | None = None
    label: str = Field(..., min_length=1, max_length=128)
    type: str = Field(..., description="INVOICE | DELIVERY | HQ | OTHER")
    country: str = Field(..., min_length=2, max_length=2)
    city: str = Field(..., min_length=1, max_length=128)
    district: str = Field(..., min_length=1, max_length=128)
    neighborhood: str | None = None
    postal_code: str | None = None
    line1: str = Field(..., min_length=1, max_length=512)
    line2: str | None = None
    is_default_invoice: bool | None = None
    is_default_delivery: bool | None = None

    @field_validator("label", "city", "district", "line1", mode="before")
    @classmethod
    def validate_required_text(cls, value: Any) -> str:
        text = _clean_text(value)
        if not text:
            raise ValueError("Bu alan zorunludur.")
        return text

    @field_validator("neighborhood", "postal_code", "line2", mode="before")
    @classmethod
    def clean_optional_text(cls, value: Any) -> str | None:
        return _clean_text(value)

    @field_validator("type")
    @classmethod
    def validate_addr_type(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in ADDRESS_TYPES:
            raise ValueError("Geçersiz adres tipi.")
        return normalized

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str) -> str:
        normalized = value.strip().upper()
        if len(normalized) != 2:
            raise ValueError("Ülke kodu ISO-2 formatında olmalıdır.")
        return normalized

    @model_validator(mode="after")
    def validate_postal_code(self) -> "PartnerAddressCreate":
        """TR adreslerinde posta kodu 5 haneli rakam olmalıdır (serbest metin kabul edilmez)."""
        if not self.postal_code:
            return self
        digits = re.sub(r"\D", "", self.postal_code)
        if self.country == "TR":
            if len(digits) != 5:
                raise ValueError("Posta kodu 5 haneli rakam olmalıdır.")
            self.postal_code = digits
        elif len(self.postal_code) > 16:
            raise ValueError("Posta kodu en fazla 16 karakter olabilir.")
        return self


class PartnerContactCreate(BaseModel):
    id: str | None = None
    full_name: str = Field(..., min_length=1, max_length=255)
    department: str | None = None
    position: str | None = None
    phone: str | None = None
    email: str | None = None
    note: str | None = None
    is_default: bool | None = None

    @field_validator("full_name", mode="before")
    @classmethod
    def validate_full_name(cls, value: Any) -> str:
        text = _clean_text(value)
        if not text:
            raise ValueError("İlgili kişi adı zorunludur.")
        return text

    @field_validator("department", "position", "phone", "note", mode="before")
    @classmethod
    def clean_optional_text(cls, value: Any) -> str | None:
        return _clean_text(value)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: Any) -> str | None:
        text = _clean_text(value)
        return text.lower() if text else None

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str | None) -> str | None:
        return _validate_email(value, "İlgili kişi e-postası")


class PartnerBankAccountCreate(BaseModel):
    id: str | None = None
    account_name: str | None = None
    iban: str | None = None
    bank_name: str | None = None
    branch_name: str | None = None
    swift: str | None = None
    currency: str | None = None
    is_default: bool | None = None

    @field_validator("account_name", "bank_name", "branch_name", mode="before")
    @classmethod
    def clean_text_fields(cls, value: Any) -> str | None:
        return _clean_text(value)

    @field_validator("currency", mode="before")
    @classmethod
    def normalize_currency(cls, value: Any) -> str | None:
        text = _clean_text(value)
        return text.upper() if text else None

    @field_validator("swift", mode="before")
    @classmethod
    def normalize_swift(cls, value: Any) -> str | None:
        text = _clean_text(value)
        return text.upper() if text else None

    @field_validator("swift")
    @classmethod
    def validate_swift(cls, value: str | None) -> str | None:
        if value and not SWIFT_RE.match(value):
            raise ValueError("SWIFT kodu 8 veya 11 karakter olmalıdır.")
        return value

    @field_validator("iban", mode="before")
    @classmethod
    def normalize_iban(cls, value: Any) -> str | None:
        text = _clean_text(value)
        if not text:
            return None
        return re.sub(r"\s+", "", text).upper()

    @field_validator("iban")
    @classmethod
    def validate_iban(cls, value: str | None) -> str | None:
        if value:
            if not TR_IBAN_RE.match(value):
                raise ValueError("IBAN TR ile başlamalı ve 26 karakter olmalıdır.")
            if not _iban_mod97_valid(value):
                raise ValueError("IBAN doğrulama basamağı hatalı (mod-97). Lütfen numarayı kontrol edin.")
        return value


class CustomerRoleCreate(BaseModel):
    sales_term_days: int | None = None
    default_discount_rate: float | None = None
    credit_limit: float | None = None
    min_order_amount: float | None = None
    sales_blocked: bool = False
    sales_block_reason: str | None = None
    e_invoice_status: str = "UNKNOWN"
    e_doc_send_method: str = "NONE"
    e_doc_email: str | None = None

    @field_validator("sales_term_days")
    @classmethod
    def validate_sales_term_days(cls, value: int | None) -> int | None:
        return _validate_number_range(
            value,
            min_value=0,
            max_value=365,
            field_label="Müşteri vade günü",
        )

    @field_validator("default_discount_rate")
    @classmethod
    def validate_discount_rate(cls, value: float | None) -> float | None:
        return _validate_number_range(
            value,
            min_value=0,
            max_value=100,
            field_label="Varsayılan iskonto oranı",
        )

    @field_validator("credit_limit", "min_order_amount")
    @classmethod
    def validate_positive_numbers(cls, value: float | None) -> float | None:
        return _validate_number_range(value, min_value=0, field_label="Sayısal alan")

    @field_validator("sales_block_reason", mode="before")
    @classmethod
    def clean_block_reason(cls, value: Any) -> str | None:
        return _clean_text(value)

    @field_validator("e_invoice_status")
    @classmethod
    def validate_e_invoice_status(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in E_INVOICE_STATUSES:
            raise ValueError("e_invoice_status UNKNOWN, YES veya NO olmalıdır.")
        return normalized

    @field_validator("e_doc_send_method")
    @classmethod
    def validate_e_doc_send_method(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in E_DOC_SEND_METHODS:
            raise ValueError("e_doc_send_method NONE, EMAIL veya PORTAL olmalıdır.")
        return normalized

    @field_validator("e_doc_email", mode="before")
    @classmethod
    def normalize_e_doc_email(cls, value: Any) -> str | None:
        text = _clean_text(value)
        return text.lower() if text else None

    @field_validator("e_doc_email")
    @classmethod
    def validate_e_doc_email(cls, value: str | None) -> str | None:
        return _validate_email(value, "e-Belge e-postası")

    @model_validator(mode="after")
    def validate_customer_rules(self) -> "CustomerRoleCreate":
        if self.sales_blocked and not self.sales_block_reason:
            raise ValueError("Satış blokesi varsa blokaj gerekçesi zorunludur.")
        if self.e_doc_send_method == "EMAIL" and not self.e_doc_email:
            raise ValueError("e-Belge gönderim yöntemi e-posta ise e-posta alanı zorunludur.")
        return self


class SupplierRoleCreate(BaseModel):
    purchase_term_days: int | None = None
    lead_time_days: int | None = None
    min_order_amount: float | None = None
    purchasing_blocked: bool = False
    purchasing_block_reason: str | None = None
    bank_accounts: list[PartnerBankAccountCreate] = Field(default_factory=list)

    @field_validator("purchase_term_days", "lead_time_days")
    @classmethod
    def validate_day_ranges(cls, value: int | None) -> int | None:
        return _validate_number_range(value, min_value=0, max_value=365, field_label="Gün alanı")

    @field_validator("min_order_amount")
    @classmethod
    def validate_min_order_amount(cls, value: float | None) -> float | None:
        return _validate_number_range(value, min_value=0, field_label="Minimum sipariş tutarı")

    @field_validator("purchasing_block_reason", mode="before")
    @classmethod
    def clean_block_reason(cls, value: Any) -> str | None:
        return _clean_text(value)

    @model_validator(mode="after")
    def validate_supplier_rules(self) -> "SupplierRoleCreate":
        if self.purchasing_blocked and not self.purchasing_block_reason:
            raise ValueError("Satınalma blokesi varsa blokaj gerekçesi zorunludur.")
        default_count = sum(1 for account in self.bank_accounts if account.is_default)
        if default_count > 1:
            raise ValueError("En fazla bir varsayılan banka hesabı seçilebilir.")
        return self


class PartnerCreate(BaseModel):
    code: str = Field(..., min_length=3, max_length=32)
    partner_type: str
    country: str = Field(..., min_length=2, max_length=2)
    legal_name: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    search_name: str | None = None
    group_code: str | None = None
    tags: list[str] = Field(default_factory=list)
    note: str | None = None
    tax_id: str | None = None
    tax_office: str | None = None
    mersis_no: str | None = None
    trade_registry_no: str | None = None
    phone1: str | None = None
    phone2: str | None = None
    email1: str | None = None
    email2: str | None = None
    website: str | None = None
    addresses: list[PartnerAddressCreate] = Field(default_factory=list)
    contacts: list[PartnerContactCreate] = Field(default_factory=list)
    roles: PartnerRolesCreate
    customer: CustomerRoleCreate | None = None
    supplier: SupplierRoleCreate | None = None
    all_branches: bool = False
    branch_ids: list[uuid.UUID] = Field(default_factory=list)
    credit_limit: Decimal | None = None
    credit_limit_currency: str = Field(default="TRY", max_length=3)
    credit_blocked: bool = False

    @field_validator("credit_limit_currency", mode="before")
    @classmethod
    def normalize_credit_currency(cls, value: Any) -> str:
        text = _clean_text(value) or "TRY"
        return text.upper()[:3]

    @field_validator("code", mode="before")
    @classmethod
    def normalize_code(cls, value: Any) -> str:
        text = _clean_text(value)
        if not text:
            raise ValueError("Partner kodu zorunludur.")
        normalized = text.upper()
        if not CODE_RE.match(normalized):
            raise ValueError("Partner kodu 3-32 karakter olmalı; yalnızca A-Z, 0-9, . _ - kullanın.")
        return normalized

    @field_validator("partner_type")
    @classmethod
    def validate_partner_type(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in PARTNER_TYPES:
            raise ValueError("partner_type ORGANIZATION veya PERSON olmalıdır.")
        return normalized

    @field_validator("country")
    @classmethod
    def upper_country(cls, value: str) -> str:
        normalized = value.strip().upper()
        if len(normalized) != 2:
            raise ValueError("country ISO-2 formatında olmalıdır.")
        return normalized

    @field_validator(
        "legal_name",
        "first_name",
        "last_name",
        "search_name",
        "group_code",
        "note",
        "tax_office",
        "trade_registry_no",
        "phone1",
        "phone2",
        "website",
        mode="before",
    )
    @classmethod
    def clean_optional_text_fields(cls, value: Any) -> str | None:
        return _clean_text(value)

    @field_validator("tags", mode="before")
    @classmethod
    def normalize_tags_field(cls, value: Any) -> list[str]:
        return _normalize_tags(value)

    @field_validator("tax_id", mode="before")
    @classmethod
    def normalize_tax_id(cls, value: Any) -> str | None:
        """Rakam dışı karakter sessizce silinmez; harf içeren girdi reddedilir."""
        text = _clean_text(value)
        if not text:
            return None
        stripped = re.sub(r"[\s.\-/]", "", text)
        if not stripped.isdigit():
            raise ValueError("VKN/TCKN yalnızca rakamlardan oluşmalıdır.")
        return stripped

    @field_validator("mersis_no", mode="before")
    @classmethod
    def normalize_mersis_no(cls, value: Any) -> str | None:
        text = _clean_text(value)
        if not text:
            return None
        return re.sub(r"\s+", "", text)

    @field_validator("mersis_no")
    @classmethod
    def validate_mersis_no(cls, value: str | None) -> str | None:
        if value and not MERSIS_RE.match(value):
            raise ValueError("MERSIS numarası 16 hane olmalıdır.")
        return value

    @field_validator("email1", "email2", mode="before")
    @classmethod
    def normalize_email_fields(cls, value: Any) -> str | None:
        text = _clean_text(value)
        return text.lower() if text else None

    @field_validator("email1")
    @classmethod
    def validate_email1(cls, value: str | None) -> str | None:
        return _validate_email(value, "Birincil e-posta")

    @field_validator("email2")
    @classmethod
    def validate_email2(cls, value: str | None) -> str | None:
        return _validate_email(value, "İkincil e-posta")

    @field_validator("website")
    @classmethod
    def validate_website(cls, value: str | None) -> str | None:
        if value and not WEBSITE_RE.match(value):
            raise ValueError("Web sitesi http:// veya https:// ile başlamalıdır.")
        return value

    @model_validator(mode="after")
    def validate_business_rules(self) -> "PartnerCreate":
        if not self.roles.is_customer and not self.roles.is_supplier and not self.roles.is_personnel:
            raise ValueError("En az bir rol seçilmelidir (müşteri, satıcı veya personel).")

        if self.partner_type == "ORGANIZATION":
            if not self.legal_name:
                raise ValueError("Kurum tipinde ünvan (legal_name) zorunludur.")
            if self.first_name or self.last_name:
                raise ValueError("Kurum tipinde ad ve soyad alanları gönderilmemelidir.")
            if self.tax_id and len(self.tax_id) not in (10, 11):
                raise ValueError("Kurum tipinde VKN 10 hane veya TCKN 11 hane olmalıdır.")
            if self.tax_id and len(self.tax_id) == 11 and (self.tax_office or "").strip():
                raise ValueError(
                    "TCKN (11 hane) ile vergi dairesi birlikte gönderilemez. Şahıs şirketi/serbest meslek için vergi dairesini boş bırakın.",
                )
        else:
            if not self.first_name:
                raise ValueError("Şahıs tipinde ad zorunludur.")
            if not self.last_name:
                raise ValueError("Şahıs tipinde soyad zorunludur.")
            if self.legal_name:
                raise ValueError("Şahıs tipinde ünvan alanı gönderilmemelidir.")
            if self.tax_id and len(self.tax_id) != 11:
                raise ValueError("Şahıs tipinde TCKN 11 hane olmalıdır.")

        default_invoice_count = sum(1 for address in self.addresses if address.is_default_invoice)
        default_delivery_count = sum(1 for address in self.addresses if address.is_default_delivery)
        if default_invoice_count > 1:
            raise ValueError("En fazla bir varsayılan fatura adresi seçilebilir.")
        if default_delivery_count > 1:
            raise ValueError("En fazla bir varsayılan sevk adresi seçilebilir.")

        default_contact_count = sum(1 for contact in self.contacts if contact.is_default)
        if default_contact_count > 1:
            raise ValueError("En fazla bir varsayılan ilgili kişi seçilebilir.")

        if self.roles.is_customer and self.customer is None:
            raise ValueError("Müşteri rolü seçildiyse customer alanı zorunludur.")
        if not self.roles.is_customer and self.customer is not None:
            raise ValueError("Müşteri rolü kapalıysa customer alanı gönderilmemelidir.")
        if self.roles.is_supplier and self.supplier is None:
            raise ValueError("Satıcı rolü seçildiyse supplier alanı zorunludur.")
        if not self.roles.is_supplier and self.supplier is not None:
            raise ValueError("Satıcı rolü kapalıysa supplier alanı gönderilmemelidir.")

        if self.all_branches and self.branch_ids:
            raise ValueError("Tüm şubeler seçiliyken branch_ids gönderilmemelidir.")

        return self


class PartnerPatch(BaseModel):
    status: str | None = None
    note: str | None = None
    search_name: str | None = None
    phone1: str | None = None
    email1: str | None = None
    credit_limit: Decimal | None = None
    credit_limit_currency: str | None = Field(default=None, max_length=3)
    credit_blocked: bool | None = None

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.upper()
        if normalized not in STATUSES:
            raise ValueError("status ACTIVE veya PASSIVE olmalıdır.")
        return normalized

    @field_validator("note", "search_name", "phone1", mode="before")
    @classmethod
    def clean_optional_patch_fields(cls, value: Any) -> str | None:
        return _clean_text(value)

    @field_validator("email1", mode="before")
    @classmethod
    def normalize_patch_email(cls, value: Any) -> str | None:
        text = _clean_text(value)
        return text.lower() if text else None

    @field_validator("email1")
    @classmethod
    def validate_patch_email(cls, value: str | None) -> str | None:
        return _validate_email(value, "Birincil e-posta")

    @field_validator("credit_limit_currency", mode="before")
    @classmethod
    def normalize_patch_credit_currency(cls, value: Any) -> str | None:
        if value is None:
            return None
        text = _clean_text(value)
        return text.upper()[:3] if text else None


class PartnerResponse(BaseModel):
    id: uuid.UUID
    code: str
    partner_type: str
    status: str
    legal_name: str | None
    first_name: str | None
    last_name: str | None
    search_name: str | None
    group_code: str | None
    tags: list[Any]
    note: str | None
    country: str
    tax_id: str | None
    tax_office: str | None
    mersis_no: str | None
    trade_registry_no: str | None
    phone1: str | None
    phone2: str | None
    email1: str | None
    email2: str | None
    website: str | None
    credit_limit: Decimal | None = None
    credit_limit_currency: str = "TRY"
    credit_blocked: bool = False
    addresses: list[dict[str, Any]]
    contacts: list[dict[str, Any]]
    roles: dict[str, bool]
    customer: dict[str, Any] | None
    supplier: dict[str, Any] | None
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None
    all_branches: bool = False
    branch_ids: list[uuid.UUID] = Field(default_factory=list)

    model_config = {"from_attributes": True}
