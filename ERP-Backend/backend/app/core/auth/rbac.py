"""Rol tabanlı yetki (RBAC) — admin rolleri ve izinleri.

Merkezi tanım: rol -> izin kümesi. Uçlar `has_permission` ile kontrol eder.
Principal-soyut: ileride tenant rolleri de aynı desenle eklenebilir.
Bkz. docs/guvenlik/admin-auth-tasarim.md (RBAC matrisi).
"""

from __future__ import annotations

# ── Admin rolleri ────────────────────────────────────────────────────────────
ROLE_SUPER_ADMIN = "super_admin"
ROLE_SUPPORT_ADMIN = "support_admin"
ROLE_READ_ONLY = "read_only"

ADMIN_ROLES: frozenset[str] = frozenset(
    {ROLE_SUPER_ADMIN, ROLE_SUPPORT_ADMIN, ROLE_READ_ONLY},
)

# ── İzinler (permission) ─────────────────────────────────────────────────────
PERM_TENANT_VIEW = "tenant.view"
PERM_TENANT_STATUS = "tenant.status"  # aktif/pasif
PERM_TENANT_MANAGE = "tenant.manage"  # oluştur/sil
PERM_TABLE_READ = "table.read"
PERM_TABLE_WRITE = "table.write"  # + step-up zorunlu
PERM_EBELGE_MANAGE = "ebelge.manage"
PERM_SETTINGS_MANAGE = "settings.manage"  # global ayarlar: banka kodları, kur, partner kod, ekran
PERM_ADMIN_VIEW = "admin.view"  # admin listesini görüntüle (yalnız super_admin)
PERM_ADMIN_MANAGE = "admin.manage"  # admin oluştur/rol/devre dışı/MFA sıfırla
PERM_AUDIT_VIEW = "audit.view"
#: Bir tenant kullanıcısı adına destek oturumu açma (impersonation). Step-up + sebep zorunlu.
PERM_SUPPORT_IMPERSONATE = "support.impersonate"

# ── Rol -> izin eşlemesi ─────────────────────────────────────────────────────
_ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    ROLE_READ_ONLY: frozenset(
        {PERM_TENANT_VIEW, PERM_TABLE_READ},
    ),
    ROLE_SUPPORT_ADMIN: frozenset(
        {
            PERM_TENANT_VIEW,
            PERM_TENANT_STATUS,
            PERM_TABLE_READ,
            PERM_TABLE_WRITE,
            PERM_EBELGE_MANAGE,
            PERM_SETTINGS_MANAGE,
            PERM_AUDIT_VIEW,
            PERM_SUPPORT_IMPERSONATE,
        },
    ),
    ROLE_SUPER_ADMIN: frozenset(
        {
            PERM_TENANT_VIEW,
            PERM_TENANT_STATUS,
            PERM_TENANT_MANAGE,
            PERM_TABLE_READ,
            PERM_TABLE_WRITE,
            PERM_EBELGE_MANAGE,
            PERM_SETTINGS_MANAGE,
            PERM_ADMIN_VIEW,
            PERM_ADMIN_MANAGE,
            PERM_AUDIT_VIEW,
            PERM_SUPPORT_IMPERSONATE,
        },
    ),
}

# Hangi izinler ek olarak step-up (yeniden TOTP) ister
STEP_UP_PERMISSIONS: frozenset[str] = frozenset(
    {PERM_TABLE_WRITE, PERM_TENANT_MANAGE, PERM_ADMIN_MANAGE, PERM_SUPPORT_IMPERSONATE},
)

# Salt-okuma izinleri — denetim izi (audit) yazılmaz
READ_PERMISSIONS: frozenset[str] = frozenset(
    {PERM_TENANT_VIEW, PERM_TABLE_READ, PERM_ADMIN_VIEW, PERM_AUDIT_VIEW},
)

# Kendi detaylı audit'ini yazan izinler — require_admin_permission jenerik audit yazmaz
SELF_AUDITED_PERMISSIONS: frozenset[str] = frozenset(
    {PERM_ADMIN_MANAGE, PERM_SUPPORT_IMPERSONATE},
)


def is_mutating(permission: str) -> bool:
    """Değişiklik yapan (audit gerektiren) izin mi?"""
    return permission not in READ_PERMISSIONS


def auto_audit(permission: str) -> bool:
    """require_admin_permission bu izin için jenerik audit yazsın mı?"""
    return is_mutating(permission) and permission not in SELF_AUDITED_PERMISSIONS


def is_valid_role(role: str) -> bool:
    return role in ADMIN_ROLES


def permissions_for(role: str) -> frozenset[str]:
    return _ROLE_PERMISSIONS.get(role, frozenset())


def has_permission(role: str, permission: str) -> bool:
    return permission in permissions_for(role)


def requires_step_up(permission: str) -> bool:
    return permission in STEP_UP_PERMISSIONS
