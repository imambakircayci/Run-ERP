import re

TENANT_SCHEMA_PREFIX: str = "tenant_"
PUBLIC_SCHEMA: str = "public"

MIN_PASSWORD_LENGTH: int = 8
MAX_PASSWORD_LENGTH: int = 128

SCHEMA_NAME_PATTERN: re.Pattern[str] = re.compile(r"^tenant_[a-f0-9]{8,32}$")

SLUG_PATTERN: re.Pattern[str] = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
MIN_SLUG_LENGTH: int = 2
MAX_SLUG_LENGTH: int = 100

_TR_CHAR_MAP: dict[int, str] = str.maketrans(
    "çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU",
)


def normalize_email(email: str) -> str:
    """E-postayı karşılaştırma ve saklama için tek forma getirir."""
    return email.strip().lower()


def generate_slug(name: str) -> str:
    """Şirket adından URL-uyumlu slug üretir (Türkçe karakter desteği)."""
    slug = name.translate(_TR_CHAR_MAP)
    slug = slug.lower()
    slug = re.sub(r"[^a-z0-9]+", "-", slug)
    slug = slug.strip("-")
    return slug
