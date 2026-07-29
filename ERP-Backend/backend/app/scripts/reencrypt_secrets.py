"""M4 geçişi — şifreli sırları DATA_ENCRYPTION_KEY ile yeniden şifreler.

Mevcut şifreli değerler JWT_SECRET_KEY'den türetilen anahtarla şifrelenmişti. Bu script,
her değeri MEVCUT cipher ile çözer (DATA_ENCRYPTION_KEY set olduğunda JWT yedek anahtarı
eski veriyi çözer) ve DATA anahtarıyla yeniden şifreler. Tümü bittiğinde JWT_SECRET_KEY
serbestçe döndürülebilir (e-Belge/TOTP verisi bozulmadan).

ÖN KOŞUL: DATA_ENCRYPTION_KEY ortam değişkeni SET olmalı (yoksa script çalışmayı reddeder).
İdempotent: tekrar çalıştırmak güvenlidir (yalnız ciphertext baytları değişir).

Kapsanan şifreli alanlar:
  - public.platform_admins.totp_secret_enc
  - public.ebelge_integrators.default_password_enc / default_api_key_enc
  - <tenant_şeması>.ebelge_settings.password_enc / api_key_enc

Kullanım (backend konteyneri içinde):
    docker compose exec -e DATA_ENCRYPTION_KEY=... backend \
        python -m app.scripts.reencrypt_secrets [--dry-run]
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.config import get_settings
from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.encryption import decrypt_secret, encrypt_secret
from app.db.session import engine


def _print(msg: str = "") -> None:
    sys.stdout.write(msg + "\n")


async def _reencrypt_table(
    conn: AsyncConnection,
    table_sql: str,
    columns: list[str],
    *,
    dry_run: bool,
) -> tuple[int, int]:
    """Bir tablodaki şifreli kolonları yeniden şifreler. (güncellenen, atlanan) döner."""
    col_list = ", ".join(columns)
    rows = (
        await conn.execute(text(f"SELECT id, {col_list} FROM {table_sql}"))
    ).mappings().all()

    changed = 0
    skipped = 0
    for row in rows:
        updates: dict[str, str] = {}
        for col in columns:
            ciphertext = row[col]
            if not ciphertext:
                continue
            plaintext = decrypt_secret(ciphertext)
            if plaintext is None:
                # Çözülemeyen token (bozuk ya da bilinmeyen anahtar) → ASLA üzerine yazma.
                skipped += 1
                continue
            updates[col] = encrypt_secret(plaintext)
        if updates:
            changed += 1
            if not dry_run:
                set_clause = ", ".join(f"{k} = :{k}" for k in updates)
                await conn.execute(
                    text(f"UPDATE {table_sql} SET {set_clause} WHERE id = :_id"),
                    {**updates, "_id": row["id"]},
                )
    return changed, skipped


async def run(dry_run: bool) -> int:
    settings = get_settings()
    if not (settings.DATA_ENCRYPTION_KEY or "").strip():
        _print(
            "HATA: DATA_ENCRYPTION_KEY ayarlı değil. Bu script yalnız DATA_ENCRYPTION_KEY "
            "SET iken çalıştırılmalı (aksi halde şifreleme zaten JWT türevlidir, geçişe gerek yok).",
        )
        return 2

    _print("DRY-RUN (yazma yapılmaz)\n" if dry_run else "Yeniden şifreleme başlıyor...\n")
    total_changed = 0
    total_skipped = 0

    async with engine.begin() as conn:
        # 1) Global tablolar (public)
        for table, cols in (
            ("public.platform_admins", ["totp_secret_enc"]),
            ("public.ebelge_integrators", ["default_password_enc", "default_api_key_enc"]),
        ):
            c, s = await _reencrypt_table(conn, table, cols, dry_run=dry_run)
            total_changed += c
            total_skipped += s
            _print(f"{table}: {c} güncellendi, {s} atlandı")

        # 2) Her tenant şemasının ebelge_settings'i
        schemas = [
            r[0]
            for r in (await conn.execute(text("SELECT schema_name FROM public.tenants"))).all()
            if r[0] and r[0] != "public"
        ]
        for schema in schemas:
            if not SCHEMA_NAME_PATTERN.match(schema):
                _print(f"UYARI: geçersiz şema adı atlandı: {schema!r}")
                continue
            exists = (
                await conn.execute(
                    text(f"SELECT to_regclass('\"{schema}\".ebelge_settings')"),
                )
            ).scalar()
            if not exists:
                continue
            c, s = await _reencrypt_table(
                conn, f'"{schema}".ebelge_settings', ["password_enc", "api_key_enc"],
                dry_run=dry_run,
            )
            total_changed += c
            total_skipped += s
            if c or s:
                _print(f'{schema}.ebelge_settings: {c} güncellendi, {s} atlandı')

    _print(
        f"\nÖZET: {total_changed} kayıt {'değişecek' if dry_run else 'yeniden şifrelendi'}, "
        f"{total_skipped} atlandı (çözülemeyen).",
    )
    if total_skipped:
        _print(
            "DİKKAT: Atlanan kayıtlar var — bunlar mevcut anahtarlarla çözülemedi. "
            "JWT_SECRET_KEY'i DÖNDÜRMEDEN ÖNCE bunları inceleyin (aksi halde erişilemez olurlar).",
        )
    await engine.dispose()
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="reencrypt_secrets",
        description="Şifreli sırları DATA_ENCRYPTION_KEY ile yeniden şifreler (M4 geçişi).",
    )
    parser.add_argument(
        "--dry-run", action="store_true",
        help="Yazma yapmadan neyin değişeceğini raporlar.",
    )
    args = parser.parse_args(argv)
    return asyncio.run(run(args.dry_run))


if __name__ == "__main__":
    raise SystemExit(main())
