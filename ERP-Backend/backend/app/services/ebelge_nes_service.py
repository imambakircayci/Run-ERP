"""NES e-Çözüm bağlantı adaptörü.

NES e-Dönüşüm API'si kimlik doğrulamayı **API anahtarını doğrudan Bearer token**
olarak kabul ederek yapar — ayrı token/login ucu yoktur. Bağlantı testi, anahtarla
hafif bir uca (einvoice etiket listesi) istek atıp HTTP durumunu yorumlar.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx

_TIMEOUT = httpx.Timeout(20.0)
_DEFAULT_BASE = "https://apitest.nes.com.tr"
# ── GÜVENLİK / YAPILACAK (O2 — yetkili SSRF) ─────────────────────────────────
# `base_url` entegratör/şirket ayarından (admin girişi) gelir ve buradan DIŞ istek atılır.
# Şu an allowlist/iç-IP engeli YOK: ele geçmiş ya da kötü niyetli bir admin base_url'i
# `http://169.254.169.254` (cloud metadata) veya iç servislere çevirip sunucuyu proxy'leyebilir.
# CANLI ORTAMDA yapılacak sertleştirme (bkz. docs/guvenlik/push-oncesi-kontrol-listesi.md, O2):
#   1) base_url'i bilinen sağlayıcı host allowlist'iyle sınırla (nes.com.tr vb.),
#   2) çözümlenen IP loopback/özel/link-local aralıklardaysa isteği reddet,
#   3) redirect'leri takip etme (follow_redirects=False) + yalnız https.
# Aynı not ebelge_document_service.py'deki base_url kullanımları için de geçerlidir.
# Hafif, yan etkisiz doğrulama ucu (anahtar geçerliyse 200 döner).
_PROBE_PATH = "/einvoice/v1/tags"


@dataclass
class ConnResult:
    ok: bool
    message: str
    auth_status: int | None = None
    token_obtained: bool = False
    probe_status: int | None = None
    detail: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "message": self.message,
            "auth_status": self.auth_status,
            "token_obtained": self.token_obtained,
            "probe_status": self.probe_status,
            "detail": self.detail,
        }


async def nes_test_connection(
    *,
    base_url: str | None,
    api_key: str | None,
    username: str | None = None,
    password: str | None = None,
) -> ConnResult:
    del username, password  # NES için kimlik = API anahtarı (Bearer); diğerleri belge üretiminde kullanılır.
    if not api_key:
        return ConnResult(ok=False, message="API anahtarı tanımlı değil. Entegratör ya da şirket kimliğinde API anahtarı girin.")

    base = (base_url or _DEFAULT_BASE).rstrip("/")
    url = f"{base}{_PROBE_PATH}"
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.get(url, headers=headers)
    except httpx.HTTPError as exc:
        return ConnResult(ok=False, message=f"NES'e ulaşılamadı: {exc}", detail=str(exc)[:300])

    status = resp.status_code
    if status < 300:
        return ConnResult(
            ok=True,
            message=f"Bağlantı başarılı — API anahtarı geçerli (HTTP {status}).",
            auth_status=status,
            token_obtained=True,
            probe_status=status,
        )
    if status == 403:
        # Anahtar geçerli (kimlik doğrulandı) ama bu uçta yetki yok — bağlantı yine de kurulu.
        return ConnResult(
            ok=True,
            message="API anahtarı geçerli; bu uçta yetki kısıtlı (HTTP 403). Bağlantı kurulu.",
            auth_status=status,
            token_obtained=True,
            probe_status=status,
        )
    if status == 401:
        return ConnResult(
            ok=False,
            message="API anahtarı geçersiz veya yetkisiz (HTTP 401). Anahtarı kontrol edin.",
            auth_status=status,
            probe_status=status,
            detail=resp.text[:300],
        )
    return ConnResult(
        ok=False,
        message=f"Bağlantı doğrulanamadı (HTTP {status}).",
        auth_status=status,
        probe_status=status,
        detail=resp.text[:300],
    )
