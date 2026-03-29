import re

TENANT_SCHEMA_PREFIX: str = "tenant_"
PUBLIC_SCHEMA: str = "public"

MIN_PASSWORD_LENGTH: int = 8
MAX_PASSWORD_LENGTH: int = 128

SCHEMA_NAME_PATTERN: re.Pattern[str] = re.compile(r"^tenant_[a-f0-9]{8,32}$")
