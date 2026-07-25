"""Platform admin yönetim / break-glass CLI.

Yalnız sunucuda (backend konteyneri içinde) çalışır — sunucu erişimi güvenlik sınırıdır.
Kurtarma prosedürleri: docs/guvenlik/admin-sifirlama-runbook.md

Kullanım (konteyner içinde):
    python -m app.scripts.admin_cli create-superadmin --email a@b.com --full-name "Ad Soyad"
    python -m app.scripts.admin_cli list-admins [--role super_admin]
    python -m app.scripts.admin_cli reset-credentials --email a@b.com --confirm
    python -m app.scripts.admin_cli disable --email a@b.com --confirm

Docker'dan:
    docker compose exec backend python -m app.scripts.admin_cli <komut> ...
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy import func, select

import app.models  # noqa: F401 — modelleri metadata'ya yükle
from app.core.auth import passwords, rbac
from app.core.auth.audit import write_audit
from app.core.auth.principal import SCOPE_PLATFORM, Principal
from app.core.constants import normalize_email
from app.db.session import AsyncSessionFactory
from app.models.platform_admin import PlatformAdmin


def _print(msg: str = "") -> None:
    sys.stdout.write(msg + "\n")


async def _get_by_email(session, email: str) -> PlatformAdmin | None:
    result = await session.execute(
        select(PlatformAdmin).where(
            func.lower(PlatformAdmin.email) == normalize_email(email),
        ),
    )
    return result.scalar_one_or_none()


async def _count_active_super_admins(session) -> int:
    result = await session.execute(
        select(func.count()).select_from(PlatformAdmin).where(
            PlatformAdmin.role == rbac.ROLE_SUPER_ADMIN,
            PlatformAdmin.is_active.is_(True),
        ),
    )
    return int(result.scalar_one())


# ── Komutlar ─────────────────────────────────────────────────────────────────
async def _create_admin(email_raw: str, full_name: str | None, role: str, password: str | None) -> int:
    email = normalize_email(email_raw)
    async with AsyncSessionFactory() as session:
        if await _get_by_email(session, email):
            _print(f"HATA: {email} zaten mevcut.")
            return 1

        temp_password = password or passwords.generate_temp_password()
        admin = PlatformAdmin(
            email=email,
            full_name=full_name,
            hashed_password=passwords.hash_password(temp_password),
            role=role,
            is_active=True,
            totp_enabled=False,
        )
        session.add(admin)
        await session.flush()
        await write_audit(
            session,
            action="breakglass.create_admin",
            target_type="platform_admin",
            target_id=str(admin.id),
            detail={"email": email, "role": role},
        )
        await session.commit()

    _print(f"✓ Admin oluşturuldu ({role}).")
    _print(f"  E-posta        : {email}")
    _print(f"  Geçici parola  : {temp_password}")
    _print("  → İlk girişte kalıcı parola belirlenir ve authenticator (TOTP) kurulur.")
    if role == rbac.ROLE_SUPER_ADMIN:
        _print("  → POLİTİKA: en az 2 süper admin bulunmalı; ikinciyi de oluşturun.")
    return 0


async def cmd_create_superadmin(args: argparse.Namespace) -> int:
    return await _create_admin(args.email, args.full_name, rbac.ROLE_SUPER_ADMIN, args.password)


async def cmd_create_admin(args: argparse.Namespace) -> int:
    return await _create_admin(args.email, args.full_name, args.role, args.password)


async def cmd_list_admins(args: argparse.Namespace) -> int:
    async with AsyncSessionFactory() as session:
        stmt = select(PlatformAdmin).order_by(PlatformAdmin.created_at)
        if args.role:
            stmt = stmt.where(PlatformAdmin.role == args.role)
        rows = (await session.execute(stmt)).scalars().all()

    if not rows:
        _print("(kayıt yok)")
        return 0
    _print(f"{'E-POSTA':<32} {'ROL':<14} {'AKTİF':<6} {'TOTP':<6} {'KİLİT':<6}")
    _print("-" * 70)
    for a in rows:
        locked = "evet" if a.locked_until else "-"
        _print(
            f"{a.email:<32} {a.role:<14} "
            f"{'evet' if a.is_active else 'hayır':<6} "
            f"{'evet' if a.totp_enabled else 'hayır':<6} {locked:<6}",
        )
    return 0


async def cmd_reset_credentials(args: argparse.Namespace) -> int:
    if not args.confirm:
        _print("HATA: Bu işlem parola + MFA sıfırlar. Onaylamak için --confirm ekleyin.")
        return 2
    email = normalize_email(args.email)
    async with AsyncSessionFactory() as session:
        admin = await _get_by_email(session, email)
        if not admin:
            _print(f"HATA: {email} bulunamadı.")
            return 1

        temp_password = passwords.generate_temp_password()
        admin.hashed_password = passwords.hash_password(temp_password)
        admin.totp_enabled = False
        admin.totp_secret_enc = None
        admin.failed_attempts = 0
        admin.locked_until = None
        await write_audit(
            session,
            action="breakglass.reset_credentials",
            target_type="platform_admin",
            target_id=str(admin.id),
            detail={"email": email},
        )
        await session.commit()

    _print("✓ Kimlik bilgileri sıfırlandı (break-glass).")
    _print(f"  E-posta        : {email}")
    _print(f"  Geçici parola  : {temp_password}")
    _print("  → İlk girişte kalıcı parola + yeni authenticator kurulumu istenir.")
    return 0


async def cmd_disable(args: argparse.Namespace) -> int:
    if not args.confirm:
        _print("HATA: Bu işlem admin'i devre dışı bırakır. Onaylamak için --confirm ekleyin.")
        return 2
    email = normalize_email(args.email)
    async with AsyncSessionFactory() as session:
        admin = await _get_by_email(session, email)
        if not admin:
            _print(f"HATA: {email} bulunamadı.")
            return 1
        if admin.role == rbac.ROLE_SUPER_ADMIN and admin.is_active:
            active_supers = await _count_active_super_admins(session)
            if active_supers <= 1:
                _print(
                    "HATA: Bu son aktif süper admin. Devre dışı bırakmadan önce başka bir "
                    "süper admin oluşturun (en az 2 süper admin politikası).",
                )
                return 1
        admin.is_active = False
        await write_audit(
            session,
            action="breakglass.disable",
            target_type="platform_admin",
            target_id=str(admin.id),
            detail={"email": email},
        )
        await session.commit()

    _print(f"✓ {email} devre dışı bırakıldı.")
    return 0


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="admin_cli", description="Platform admin yönetim / break-glass")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("create-superadmin", help="İlk/yeni süper admin oluştur (bootstrap)")
    p.add_argument("--email", required=True)
    p.add_argument("--full-name", default=None)
    p.add_argument("--password", default=None, help="Belirtilmezse güçlü geçici parola üretilir")
    p.set_defaults(func=cmd_create_superadmin)

    p = sub.add_parser("create-admin", help="Belirli rolde admin oluştur")
    p.add_argument("--email", required=True)
    p.add_argument("--full-name", default=None)
    p.add_argument("--role", required=True, choices=sorted(rbac.ADMIN_ROLES))
    p.add_argument("--password", default=None)
    p.set_defaults(func=cmd_create_admin)

    p = sub.add_parser("list-admins", help="Adminleri listele")
    p.add_argument("--role", choices=sorted(rbac.ADMIN_ROLES), default=None)
    p.set_defaults(func=cmd_list_admins)

    p = sub.add_parser("reset-credentials", help="Parola + MFA sıfırla (break-glass)")
    p.add_argument("--email", required=True)
    p.add_argument("--confirm", action="store_true")
    p.set_defaults(func=cmd_reset_credentials)

    p = sub.add_parser("disable", help="Admin'i devre dışı bırak")
    p.add_argument("--email", required=True)
    p.add_argument("--confirm", action="store_true")
    p.set_defaults(func=cmd_disable)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    return asyncio.run(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
