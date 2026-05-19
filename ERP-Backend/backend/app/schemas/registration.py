import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.security import validate_password_strength

# Kayıt ekranında gösterilen hukuki metinlerin (Üyelik Sözleşmesi, Gizlilik
# Politikası, KVKK Aydınlatma Metni) yürürlük sürümü. Metinler güncellendiğinde
# bu sabit de güncellenmeli; her onay kaydı bu sürümle damgalanır.
CONSENT_DOCUMENT_VERSION = "2026-05-21"


class SignupRequest(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=255)
    contact_name: str = Field(..., min_length=2, max_length=255)
    contact_email: EmailStr
    contact_phone: str | None = Field(None, max_length=20)
    password: str = Field(..., min_length=8, max_length=128, description="İlk yönetici hesabı şifresi")
    accepted_terms: bool = Field(
        ..., description="Üyelik Sözleşmesi ve Gizlilik Politikası onayı (zorunlu)",
    )
    accepted_kvkk_notice: bool = Field(
        ..., description="KVKK Aydınlatma Metni'nin okunduğu onayı (zorunlu)",
    )
    accepted_marketing: bool = Field(
        default=False, description="Ticari elektronik ileti izni (isteğe bağlı)",
    )

    @field_validator("password")
    @classmethod
    def _password_policy(cls, v: str) -> str:
        if not validate_password_strength(v):
            raise ValueError(
                "Şifre en az bir küçük harf, bir büyük harf, bir rakam ve bir özel karakter içermelidir "
                "(8–128 karakter).",
            )
        return v

    @model_validator(mode="after")
    def _required_consents(self) -> "SignupRequest":
        if not self.accepted_terms:
            raise ValueError(
                "Üyelik Sözleşmesi ve Gizlilik Politikası onaylanmadan kayıt tamamlanamaz.",
            )
        if not self.accepted_kvkk_notice:
            raise ValueError(
                "KVKK Aydınlatma Metni onaylanmadan kayıt tamamlanamaz.",
            )
        return self


class SignupTenantInfo(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    schema_name: str
    api_key: str
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SignupResponse(BaseModel):
    tenant: SignupTenantInfo
