"""Refresh token taşıması — web (HttpOnly cookie) vs mobil/eski (gövde). Aşama 4.

Web istemci isteklerinde `X-Client-Type: web` başlığı bulunur; bu durumda refresh token
HttpOnly + Secure + SameSite cookie olarak set edilir ve yanıt gövdesinden çıkarılır
(XSS ile çalınamasın diye). Diğer istemciler (mobil — güvenli depoda saklar; eski web —
geçiş dönemi) refresh'i gövdede alır.

Refresh/logout uçları token'ı önce cookie'den, yoksa gövdeden okur. Böylece geçiş
kesintisiz: deploy sonrası eski localStorage refresh gövde ile çalışır, ilk başarılı
login/refresh cookie'yi kurunca istemci gövde saklamayı bırakır. Bkz. docs/guvenlik/jwt-mimari-gelistirme.md §4.5
"""

from __future__ import annotations

from fastapi import Request, Response

from app.core.config import get_settings
from app.core.security import user_refresh_ttl_seconds
from app.schemas.auth import TokenResponse

_settings = get_settings()


def is_web_client(request: Request) -> bool:
    return request.headers.get("x-client-type", "").strip().lower() == "web"


def set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=_settings.REFRESH_COOKIE_NAME,
        value=token,
        max_age=user_refresh_ttl_seconds(),
        httponly=True,
        secure=_settings.COOKIE_SECURE,
        samesite=_settings.COOKIE_SAMESITE,
        path=_settings.REFRESH_COOKIE_PATH,
    )


def clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=_settings.REFRESH_COOKIE_NAME,
        path=_settings.REFRESH_COOKIE_PATH,
    )


def read_refresh_token(request: Request, body_token: str | None) -> str | None:
    """Refresh'i önce cookie'den, yoksa gövdeden alır."""
    return request.cookies.get(_settings.REFRESH_COOKIE_NAME) or body_token


def finalize_token_response(
    request: Request, response: Response, tokens: TokenResponse,
) -> dict:
    """Token'ları taşımaya göre paketler.

    Web ise: refresh cookie'ye yazılır ve gövdeden çıkarılır (boş string). Diğer türlü
    refresh gövdede döner (cookie set edilmez).
    """
    data = tokens.model_dump()
    if is_web_client(request):
        set_refresh_cookie(response, tokens.refresh_token)
        data["refresh_token"] = ""  # web: refresh yalnız HttpOnly cookie'de taşınır
    return data
