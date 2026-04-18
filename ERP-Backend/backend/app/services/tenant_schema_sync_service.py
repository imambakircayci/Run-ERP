from collections.abc import Sequence

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.system_uoms import ensure_system_units_of_measure
from app.core.withholding_codes import WITHHOLDING_CODE_CATALOG
from app.db.base import Base, TenantBase


class TenantSchemaSyncService:
    """Var olan tenant şemalarındaki zorunlu kolonları güncel tutar."""

    @staticmethod
    async def sync_existing_schemas(connection: AsyncConnection) -> None:
        await connection.run_sync(
            lambda sync_conn: Base.metadata.create_all(sync_conn, checkfirst=True),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenants "
                "ADD COLUMN IF NOT EXISTS seat_limit INTEGER NOT NULL DEFAULT 999"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenants "
                "ADD COLUMN IF NOT EXISTS license_package_name VARCHAR(200)"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenants "
                "ADD COLUMN IF NOT EXISTS license_start_at TIMESTAMPTZ"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenants "
                "ADD COLUMN IF NOT EXISTS license_end_at TIMESTAMPTZ"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenants "
                "ADD COLUMN IF NOT EXISTS stock_multi_warehouse_enabled BOOLEAN NOT NULL DEFAULT false"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.registration_requests "
                "ADD COLUMN IF NOT EXISTS selected_package_name VARCHAR(200)"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.registration_requests "
                "ADD COLUMN IF NOT EXISTS requested_user_count INTEGER NOT NULL DEFAULT 1"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.permission_packages "
                "ADD COLUMN IF NOT EXISTS currency VARCHAR(3) NOT NULL DEFAULT 'TRY'"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.permission_packages "
                "ADD COLUMN IF NOT EXISTS duration_months INTEGER NOT NULL DEFAULT 12"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.permission_packages "
                "ADD COLUMN IF NOT EXISTS base_price NUMERIC(12,2) NOT NULL DEFAULT 0"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.permission_packages "
                "ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.permission_package_items "
                "ADD COLUMN IF NOT EXISTS label_snapshot VARCHAR(255) NOT NULL DEFAULT ''"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.permission_package_items "
                "ADD COLUMN IF NOT EXISTS billing_unit VARCHAR(20) NOT NULL DEFAULT 'seat'"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.permission_package_items "
                "ADD COLUMN IF NOT EXISTS is_default_selected BOOLEAN NOT NULL DEFAULT false"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.registration_package_selections "
                "ADD COLUMN IF NOT EXISTS package_id UUID"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.registration_package_selections "
                "ADD COLUMN IF NOT EXISTS currency VARCHAR(3) NOT NULL DEFAULT 'TRY'"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.registration_package_selections "
                "ADD COLUMN IF NOT EXISTS duration_months INTEGER NOT NULL DEFAULT 12"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.registration_package_selections "
                "ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.registration_package_selections "
                "ADD COLUMN IF NOT EXISTS selected_packages JSONB NOT NULL DEFAULT '[]'::jsonb"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenant_licenses "
                "ADD COLUMN IF NOT EXISTS package_id UUID"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenant_licenses "
                "ADD COLUMN IF NOT EXISTS currency VARCHAR(3) NOT NULL DEFAULT 'TRY'"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenant_licenses "
                "ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenant_licenses "
                "ADD COLUMN IF NOT EXISTS selected_packages JSONB NOT NULL DEFAULT '[]'::jsonb"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.tenant_licenses "
                "ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20)"
            ),
        )
        await connection.execute(
            text(
                "CREATE TABLE IF NOT EXISTS public.license_activation_requests ("
                "id UUID PRIMARY KEY, "
                "tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE, "
                "registration_id UUID NULL REFERENCES public.registration_requests(id) ON DELETE SET NULL, "
                "tenant_license_id UUID NULL REFERENCES public.tenant_licenses(id) ON DELETE SET NULL, "
                "package_name_snapshot VARCHAR(200) NOT NULL, "
                "seat_count INTEGER NOT NULL DEFAULT 1, "
                "payment_method VARCHAR(20) NOT NULL, "
                "status VARCHAR(20) NOT NULL DEFAULT 'pending', "
                "currency VARCHAR(3) NOT NULL DEFAULT 'TRY', "
                "total_amount NUMERIC(12,2) NOT NULL DEFAULT 0, "
                "starts_at TIMESTAMPTZ NOT NULL, "
                "ends_at TIMESTAMPTZ NOT NULL, "
                "selected_packages JSONB NOT NULL DEFAULT '[]'::jsonb, "
                "selected_items JSONB NOT NULL DEFAULT '[]'::jsonb, "
                "admin_notes TEXT NULL, "
                "reviewed_at TIMESTAMPTZ NULL, "
                "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), "
                "updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()"
                ")"
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.license_activation_requests "
                "ADD COLUMN IF NOT EXISTS renewal_base_license_id UUID NULL "
                "REFERENCES public.tenant_licenses(id) ON DELETE SET NULL",
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.license_activation_requests "
                "ADD COLUMN IF NOT EXISTS renewal_quote_mode VARCHAR(40) NULL",
            ),
        )
        await connection.execute(
            text(
                "ALTER TABLE public.license_activation_requests "
                "ADD COLUMN IF NOT EXISTS request_kind VARCHAR(32) NULL",
            ),
        )

        result = await connection.execute(
            text("SELECT schema_name FROM public.tenants"),
        )
        schema_names: Sequence[str] = result.scalars().all()

        for schema_name in schema_names:
            if not SCHEMA_NAME_PATTERN.match(schema_name):
                continue

            # Yeni TenantBase tablolarını (malzeme, birim vb.) eksikse oluştur.
            await connection.execute(
                text(f'SET search_path TO "{schema_name}", public'),
            )
            await connection.run_sync(
                lambda sync_conn: TenantBase.metadata.create_all(sync_conn, checkfirst=True),
            )
            await ensure_system_units_of_measure(connection, schema_name)
            await TenantSchemaSyncService._migrate_tenant_warehouse_stock(connection, schema_name)
            await connection.execute(text("SET search_path TO public"))

            # Multi-tenant kullanıcı tablosunda permission alanını eski şemalara da ekle.
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '[]'::jsonb"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS is_primary_admin BOOLEAN NOT NULL DEFAULT false"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_verification_token VARCHAR(64)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_verification_sent_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_change_new_email VARCHAR(255)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_change_new_token VARCHAR(64)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_change_new_sent_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS password_reset_token VARCHAR(64)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS password_reset_sent_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS ui_layout JSONB"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".partners '
                    "ADD COLUMN IF NOT EXISTS is_personnel BOOLEAN NOT NULL DEFAULT false"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".partners '
                    "ADD COLUMN IF NOT EXISTS all_branches BOOLEAN NOT NULL DEFAULT false"
                ),
            )

            # Şube master genişletme (SAP şirket kodu / organizasyon şubesi)
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".branches '
                    "ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT false"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".branches '
                    "ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".branches '
                    "ADD COLUMN IF NOT EXISTS description TEXT"
                ),
            )

            # material_master'a alış/satış KDV sütunları
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS purchase_vat_rate NUMERIC(5,2)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS sales_vat_rate NUMERIC(5,2)"
                ),
            )

            # material_master'a bundle_type sütunu (DYNAMIC / STATIC / NULL)
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS bundle_type VARCHAR(20)"
                ),
            )

            # Varsayılan depo (mal kabul / stok önerisi)
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    f'ADD COLUMN IF NOT EXISTS default_warehouse_id UUID '
                    f'REFERENCES "{schema_name}".warehouses(id) ON DELETE SET NULL'
                ),
            )

            # Mal kabul sonrası hesaplanan değerleme özetleri
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS last_purchase_unit_price NUMERIC(18,4)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS last_purchase_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS average_purchase_unit_price NUMERIC(18,4)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS brand VARCHAR(120)"
                ),
            )

            # Mal kabul satırı vergi oranları (MAP hâlâ net birim fiyat üzerinden)
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".purchase_receipt_lines '
                    "ADD COLUMN IF NOT EXISTS vat_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".purchase_receipt_lines '
                    "ADD COLUMN IF NOT EXISTS additional_tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0"
                ),
            )

            # Tevkifat kodu ayarları seed
            await _seed_withholding_codes(connection, schema_name)

            # Varsayılan şube (mizan kırılımı) — Merkez, tek varsayılan
            await connection.execute(
                text(
                    f'INSERT INTO "{schema_name}".branches '
                    "(id, code, name, is_active, is_default, sort_order) "
                    "SELECT gen_random_uuid(), 'MAIN', 'Merkez', true, true, 0 "
                    f'WHERE NOT EXISTS (SELECT 1 FROM "{schema_name}".branches LIMIT 1)',
                ),
            )
            await connection.execute(
                text(
                    f'UPDATE "{schema_name}".branches SET is_default = true, sort_order = 0 '
                    f"WHERE code = 'MAIN' AND NOT EXISTS ("
                    f'SELECT 1 FROM "{schema_name}".branches b2 WHERE b2.is_default = true'
                    f")",
                ),
            )
            await connection.execute(
                text(
                    f'UPDATE "{schema_name}".branches SET is_default = true '
                    f'WHERE id = (SELECT id FROM "{schema_name}".branches '
                    f"ORDER BY sort_order, code LIMIT 1) AND NOT EXISTS ("
                    f'SELECT 1 FROM "{schema_name}".branches b2 WHERE b2.is_default = true'
                    f")",
                ),
            )

            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS all_branches BOOLEAN NOT NULL DEFAULT false"
                ),
            )

            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".cash_journals '
                    "ADD COLUMN IF NOT EXISTS company_code VARCHAR(4)",
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".cash_journals '
                    "ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3)",
                ),
            )
            await connection.execute(
                text(
                    f'UPDATE "{schema_name}".cash_journals '
                    "SET currency_code = 'TRY' WHERE currency_code IS NULL",
                ),
            )
            await connection.execute(
                text(
                    f'UPDATE "{schema_name}".cash_journals '
                    "SET company_code = '1000' WHERE company_code IS NULL",
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".cash_journals '
                    "ALTER COLUMN company_code SET NOT NULL",
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".cash_journals '
                    "ALTER COLUMN currency_code SET NOT NULL",
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".cash_journals '
                    "DROP CONSTRAINT IF EXISTS cash_journals_journal_number_key",
                ),
            )
            await connection.execute(
                text(
                    f'CREATE UNIQUE INDEX IF NOT EXISTS ux_cash_journals_co_jn_ccy '
                    f'ON "{schema_name}".cash_journals (company_code, journal_number, currency_code)',
                ),
            )

            await _seed_cash_transaction_types(connection, schema_name)
            await _seed_kasa_currency_adaptations_defaults(connection, schema_name)
            await _ensure_gl_accounts_for_kasa_adaptation_account_numbers(connection, schema_name)

            for ddl in (
                "ADD COLUMN IF NOT EXISTS user_bank_company_code VARCHAR(4)",
                "ADD COLUMN IF NOT EXISTS user_bank_bankcode VARCHAR(5)",
                "ADD COLUMN IF NOT EXISTS user_bank_bank VARCHAR(4)",
                "ADD COLUMN IF NOT EXISTS user_bank_branch VARCHAR(5)",
                "ADD COLUMN IF NOT EXISTS user_bank_acc_num VARCHAR(34)",
                "ADD COLUMN IF NOT EXISTS bank_counterparty_label VARCHAR(255)",
            ):
                await connection.execute(
                    text(f'ALTER TABLE "{schema_name}".voucher_entry_headers {ddl}'),
                )

            await connection.execute(
                text(f'SET search_path TO "{schema_name}", public'),
            )
            await connection.execute(
                text(
                    f'UPDATE "{schema_name}".warehouses w SET branch_id = b.id '
                    f'FROM (SELECT id FROM "{schema_name}".branches '
                    f"WHERE is_default = true ORDER BY sort_order, code LIMIT 1) AS b "
                    f"WHERE w.branch_id IS NULL "
                    f'AND EXISTS (SELECT 1 FROM "{schema_name}".branches LIMIT 1)',
                ),
            )
            await connection.execute(
                text(
                    f'UPDATE "{schema_name}".cash_journals c SET branch_id = b.id '
                    f'FROM (SELECT id FROM "{schema_name}".branches '
                    f"WHERE is_default = true ORDER BY sort_order, code LIMIT 1) AS b "
                    f"WHERE c.branch_id IS NULL "
                    f'AND EXISTS (SELECT 1 FROM "{schema_name}".branches LIMIT 1)',
                ),
            )
            await connection.execute(
                text(
                    f'UPDATE "{schema_name}".bank_accounts ba SET branch_id = b.id '
                    f'FROM (SELECT id FROM "{schema_name}".branches '
                    f"WHERE is_default = true ORDER BY sort_order, code LIMIT 1) AS b "
                    f"WHERE ba.branch_id IS NULL "
                    f'AND EXISTS (SELECT 1 FROM "{schema_name}".branches LIMIT 1)',
                ),
            )
            await connection.execute(
                text(
                    f'INSERT INTO "{schema_name}".partner_branches (id, partner_id, branch_id) '
                    f'SELECT gen_random_uuid(), p.id, b.id '
                    f'FROM "{schema_name}".partners p '
                    f'CROSS JOIN (SELECT id FROM "{schema_name}".branches '
                    f"WHERE is_default = true ORDER BY sort_order, code LIMIT 1) AS b "
                    f"WHERE p.all_branches = false "
                    f'AND NOT EXISTS (SELECT 1 FROM "{schema_name}".partner_branches pb '
                    f"WHERE pb.partner_id = p.id)",
                ),
            )
            await connection.execute(
                text(
                    f'INSERT INTO "{schema_name}".material_branches (id, material_id, branch_id) '
                    f'SELECT gen_random_uuid(), m.id, b.id '
                    f'FROM "{schema_name}".material_master m '
                    f'CROSS JOIN (SELECT id FROM "{schema_name}".branches '
                    f"WHERE is_default = true ORDER BY sort_order, code LIMIT 1) AS b "
                    f"WHERE m.all_branches = false "
                    f'AND NOT EXISTS (SELECT 1 FROM "{schema_name}".material_branches mb '
                    f"WHERE mb.material_id = m.id)",
                ),
            )
            await connection.execute(text("SET search_path TO public"))

    @staticmethod
    async def _migrate_tenant_warehouse_stock(connection: AsyncConnection, schema_name: str) -> None:
        """Depo tablosu, stok bakiye/hareket warehouse_id ve mal kabul warehouse_id migrasyonu."""
        sn = schema_name
        if not SCHEMA_NAME_PATTERN.match(sn):
            return
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".branches '
                "ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT false",
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".branches '
                "ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0",
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".branches '
                "ADD COLUMN IF NOT EXISTS description TEXT",
            ),
        )
        await connection.execute(
            text(
                f'INSERT INTO "{sn}".branches '
                "(id, code, name, is_active, is_default, sort_order) "
                "SELECT gen_random_uuid(), 'MAIN', 'Merkez', true, true, 0 "
                f'WHERE NOT EXISTS (SELECT 1 FROM "{sn}".branches LIMIT 1)',
            ),
        )
        await connection.execute(
            text(
                f'UPDATE "{sn}".branches SET is_default = true, sort_order = 0 '
                f"WHERE code = 'MAIN' AND NOT EXISTS ("
                f'SELECT 1 FROM "{sn}".branches b2 WHERE b2.is_default = true'
                f")",
            ),
        )
        await connection.execute(
            text(
                f'INSERT INTO "{sn}".warehouses (id, code, name, is_active, is_default, branch_id, address, sort_order) '
                f"SELECT gen_random_uuid(), 'MAIN', 'Merkez depo', true, true, b.id, NULL, 0 "
                f'FROM (SELECT id FROM "{sn}".branches '
                f"WHERE is_default = true ORDER BY sort_order, code LIMIT 1) AS b "
                f'WHERE NOT EXISTS (SELECT 1 FROM "{sn}".warehouses LIMIT 1)',
            ),
        )
        await connection.execute(text(f'ALTER TABLE "{sn}".stock_balances ADD COLUMN IF NOT EXISTS warehouse_id UUID'))
        await connection.execute(
            text(
                f'UPDATE "{sn}".stock_balances AS b SET warehouse_id = w.id '
                f'FROM (SELECT id FROM "{sn}".warehouses WHERE is_default = true '
                f'ORDER BY sort_order, code LIMIT 1) AS w '
                f"WHERE b.warehouse_id IS NULL",
            ),
        )
        r1 = await connection.execute(text(f'SELECT COUNT(*) FROM "{sn}".stock_balances WHERE warehouse_id IS NULL'))
        if (r1.scalar_one() or 0) == 0:
            await connection.execute(
                text(f'ALTER TABLE "{sn}".stock_balances ALTER COLUMN warehouse_id SET NOT NULL'),
            )
        await connection.execute(
            text(f'ALTER TABLE "{sn}".stock_balances DROP CONSTRAINT IF EXISTS uq_stock_balance_material'),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".stock_balances ADD CONSTRAINT fk_stock_balances_warehouse_id '
                f'FOREIGN KEY (warehouse_id) REFERENCES "{sn}".warehouses(id) ON DELETE RESTRICT; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        # UNIQUE + isim: PG bazen duplicate_object yerine "relation ... already exists" verir; IF NOT EXISTS güvenli.
        # Not: DO bloğunda sunucu tarafı parametre ($1) kullanılamaz; sn SCHEMA_NAME_PATTERN ile doğrulanmıştır.
        await connection.execute(
            text(
                f"DO $body$\n"
                f"BEGIN\n"
                f"  IF NOT EXISTS (\n"
                f"    SELECT 1 FROM pg_indexes\n"
                f"    WHERE schemaname = '{sn}'\n"
                f"      AND tablename = 'stock_balances'\n"
                f"      AND indexname = 'uq_stock_balance_material_warehouse'\n"
                f"  ) THEN\n"
                f'    ALTER TABLE "{sn}".stock_balances ADD CONSTRAINT uq_stock_balance_material_warehouse '
                f"UNIQUE (material_id, warehouse_id);\n"
                f"  END IF;\n"
                f"END $body$;"
            ),
        )

        await connection.execute(text(f'ALTER TABLE "{sn}".stock_movements ADD COLUMN IF NOT EXISTS warehouse_id UUID'))
        await connection.execute(
            text(
                f'UPDATE "{sn}".stock_movements AS m SET warehouse_id = w.id '
                f'FROM (SELECT id FROM "{sn}".warehouses WHERE is_default = true '
                f'ORDER BY sort_order, code LIMIT 1) AS w '
                f"WHERE m.warehouse_id IS NULL",
            ),
        )
        r2 = await connection.execute(text(f'SELECT COUNT(*) FROM "{sn}".stock_movements WHERE warehouse_id IS NULL'))
        if (r2.scalar_one() or 0) == 0:
            await connection.execute(
                text(f'ALTER TABLE "{sn}".stock_movements ALTER COLUMN warehouse_id SET NOT NULL'),
            )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".stock_movements ADD CONSTRAINT fk_stock_movements_warehouse_id '
                f'FOREIGN KEY (warehouse_id) REFERENCES "{sn}".warehouses(id) ON DELETE RESTRICT; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )

        await connection.execute(
            text(f'ALTER TABLE "{sn}".purchase_receipt_headers ADD COLUMN IF NOT EXISTS warehouse_id UUID'),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_receipt_headers ADD CONSTRAINT fk_purchase_receipt_headers_warehouse_id '
                f'FOREIGN KEY (warehouse_id) REFERENCES "{sn}".warehouses(id) ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )


async def _seed_cash_transaction_types(connection: AsyncConnection, schema_name: str) -> None:
    """Kasa işlem türleri (0001–0006)."""
    rows = [
        ("0001", "KASA GİRİŞ/BORÇ HAREKETİ", "B"),
        ("0002", "KASA ÇIKIŞ/ALACAK HAREKETİ", "A"),
        ("0003", "SATICIYA ÖDEME", "A"),
        ("0004", "MÜŞTERİ TAHSİLAT", "B"),
        ("0005", "MÜŞTERİ AVANS", "B"),
        ("0006", "SATICI AVANS", "A"),
    ]
    for num, desc, dc in rows:
        await connection.execute(
            text(
                f'INSERT INTO "{schema_name}".cash_transaction_types '
                "(cash_trans_type_num, cash_trans_type, dc_indicator) "
                "VALUES (:num, :desc, :dc) "
                "ON CONFLICT (cash_trans_type_num) DO NOTHING"
            ),
            {"num": num, "desc": desc, "dc": dc},
        )


async def _seed_kasa_currency_adaptations_defaults(connection: AsyncConnection, schema_name: str) -> None:
    """Görsel 3 — tablo boşsa varsayılan dört satır (kasa 100, şirket 1000)."""
    cnt = await connection.execute(
        text(f'SELECT COUNT(*) FROM "{schema_name}".kasa_currency_adaptations'),
    )
    if (cnt.scalar_one() or 0) > 0:
        return
    defaults = [
        ("100", "1000", "001", "1001000001", "TRY"),
        ("100", "1000", "002", "1001000002", "EUR"),
        ("100", "1000", "003", "1001000003", "USD"),
        ("100", "1000", "004", "1001000004", "GBP"),
    ]
    for kasa, co, seq, acc, lab in defaults:
        await connection.execute(
            text(
                f'INSERT INTO "{schema_name}".kasa_currency_adaptations '
                "(id, kasa_code, company_code, currency_seq, account_number, currency_label) "
                "VALUES (gen_random_uuid(), :kasa, :co, :seq, :acc, :lab)"
            ),
            {"kasa": kasa, "co": co, "seq": seq, "acc": acc, "lab": lab},
        )


async def _ensure_gl_accounts_for_kasa_adaptation_account_numbers(
    connection: AsyncConnection, schema_name: str,
) -> None:
    """Kasa uyarlamasındaki hesap numaraları hesap planında yoksa minimal (aktif) satır ekler."""
    result = await connection.execute(
        text(
            f'SELECT DISTINCT trim(account_number) AS acc '
            f'FROM "{schema_name}".kasa_currency_adaptations '
            f"WHERE trim(account_number) <> ''"
        ),
    )
    codes = [row[0] for row in result.fetchall() if row[0]]
    for code in codes:
        await connection.execute(
            text(
                f'INSERT INTO "{schema_name}".gl_accounts '
                "(id, code, name, account_type, normal_balance, is_postable, is_active) "
                "VALUES (gen_random_uuid(), :code, :name, 'ASSET', 'D', true, true) "
                "ON CONFLICT (code) DO NOTHING"
            ),
            {"code": code, "name": f"Kasa — {code}"},
        )


async def _seed_withholding_codes(connection: AsyncConnection, schema_name: str) -> None:
    """withholding_code_settings tablosu boşsa 25 kodu is_enabled=true olarak ekler."""
    result = await connection.execute(
        text(f'SELECT COUNT(*) FROM "{schema_name}".withholding_code_settings'),
    )
    count = result.scalar_one()
    if count and count > 0:
        return
    for cat in WITHHOLDING_CODE_CATALOG:
        await connection.execute(
            text(
                f'INSERT INTO "{schema_name}".withholding_code_settings (code, is_enabled) '
                "VALUES (:code, true) ON CONFLICT (code) DO NOTHING"
            ),
            {"code": cat.code},
        )
