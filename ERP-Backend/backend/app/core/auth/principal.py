"""Principal — 'kim' soyutlaması.

Çekirdek auth modülleri (rbac, audit, tokens…) somut kullanıcı/admin tipine değil,
bu hafif soyutlamaya bağlanır. Admin bugün; tenant kullanıcısı yarın aynı arayüzü kullanır.
"""

from __future__ import annotations

from dataclasses import dataclass

SCOPE_PLATFORM = "platform"  # global admin
SCOPE_TENANT = "tenant"  # ileride: ERP tenant kullanıcısı


@dataclass(frozen=True, slots=True)
class Principal:
    id: str
    role: str
    scope: str = SCOPE_PLATFORM
    email: str | None = None
    tenant_id: str | None = None
