"""TOTP (authenticator) ilkelleri — pyotp sarmalayıcı.

Secret üretimi, otpauth URI (QR kaynağı) ve kod doğrulaması. Secret DB'de şifreli
saklanır (app.core.encryption); bu modül düz secret ile çalışır, şifrelemeyi çağıran yapar.
"""

from __future__ import annotations

import pyotp

_ISSUER = "Run ERP Admin"
# Saat kaymasına tolerans: ±1 pencere (±30 sn).
_VALID_WINDOW = 1


def new_secret() -> str:
    """Yeni base32 TOTP secret üretir (authenticator'a QR ile eklenecek)."""
    return pyotp.random_base32()


def provisioning_uri(secret: str, account_email: str, issuer: str = _ISSUER) -> str:
    """Authenticator uygulamalarının okuduğu otpauth:// URI (QR bunun görselidir)."""
    return pyotp.TOTP(secret).provisioning_uri(name=account_email, issuer_name=issuer)


def verify_code(secret: str, code: str, valid_window: int = _VALID_WINDOW) -> bool:
    """Kullanıcının girdiği 6 haneli kodu doğrular."""
    if not secret or not code:
        return False
    try:
        return pyotp.TOTP(secret).verify(code.strip(), valid_window=valid_window)
    except Exception:  # noqa: BLE001 — bozuk giriş = geçersiz
        return False
