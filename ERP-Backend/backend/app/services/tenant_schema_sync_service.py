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
            # Eski taslak: başlık/satır tabloları modele alınmamıştı; satırlar FK ile başlığa bağlı.
            await connection.execute(
                text(
                    f'DROP TABLE IF EXISTS "{schema_name}".supplier_purchase_invoice_lines',
                ),
            )
            await connection.execute(
                text(
                    f'DROP TABLE IF EXISTS "{schema_name}".supplier_purchase_invoice_headers',
                ),
            )
            await ensure_system_units_of_measure(connection, schema_name)
            await TenantSchemaSyncService._migrate_tenant_warehouse_stock(connection, schema_name)
            await connection.execute(text("SET search_path TO public"))

            # Eski şemalar: kullanıcı tablosunda boş JSONB sütunu (kolon adı DB uyumu için `permissions`).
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
            # Login brute-force koruması: hesap kilitleme alanları
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT false"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS lock_reason VARCHAR(255)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ"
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

            # Satış siparişi başlık/satırları — bazı tenant şemalarında migration eksik kalabiliyor.
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_headers '
                    "ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(18,6)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_headers '
                    "ADD COLUMN IF NOT EXISTS exchange_rate_date DATE"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_headers '
                    "ADD COLUMN IF NOT EXISTS quote_reference VARCHAR(100)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_headers '
                    "ADD COLUMN IF NOT EXISTS quote_date DATE"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_lines '
                    "ADD COLUMN IF NOT EXISTS otv_rate NUMERIC(5,2) NOT NULL DEFAULT 0"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS e_invoice_uuid VARCHAR(64)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS e_invoice_status VARCHAR(32)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS e_invoice_sent_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS e_invoice_response_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS e_invoice_response_code VARCHAR(32)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS e_invoice_response_note TEXT"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS e_invoice_type VARCHAR(32)"
                ),
            )

            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS invoice_kind VARCHAR(20) NOT NULL DEFAULT 'STANDARD'"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    f'ADD COLUMN IF NOT EXISTS source_invoice_id UUID '
                    f'REFERENCES "{schema_name}".sales_invoice_headers(id) ON DELETE RESTRICT'
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_headers '
                    "ADD COLUMN IF NOT EXISTS return_reason TEXT"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_invoice_lines '
                    f'ADD COLUMN IF NOT EXISTS source_invoice_line_id UUID '
                    f'REFERENCES "{schema_name}".sales_invoice_lines(id) ON DELETE RESTRICT'
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_headers '
                    "ADD COLUMN IF NOT EXISTS order_kind VARCHAR(20) NOT NULL DEFAULT 'NORMAL'"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_headers '
                    f'ADD COLUMN IF NOT EXISTS source_invoice_id UUID '
                    f'REFERENCES "{schema_name}".sales_invoice_headers(id) ON DELETE SET NULL'
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".sales_order_lines '
                    f'ADD COLUMN IF NOT EXISTS source_invoice_line_id UUID '
                    f'REFERENCES "{schema_name}".sales_invoice_lines(id) ON DELETE SET NULL'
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

            # material_master — genişletilmiş ana veri sütunları
            for mm_ddl in (
                "ADD COLUMN IF NOT EXISTS weight_net NUMERIC(10,4)",
                "ADD COLUMN IF NOT EXISTS weight_gross NUMERIC(10,4)",
                "ADD COLUMN IF NOT EXISTS volume NUMERIC(10,6)",
                "ADD COLUMN IF NOT EXISTS length NUMERIC(10,2)",
                "ADD COLUMN IF NOT EXISTS width NUMERIC(10,2)",
                "ADD COLUMN IF NOT EXISTS height NUMERIC(10,2)",
                "ADD COLUMN IF NOT EXISTS package_type VARCHAR(40)",
                "ADD COLUMN IF NOT EXISTS units_per_package INTEGER",
                "ADD COLUMN IF NOT EXISTS customs_tariff_number VARCHAR(12)",
                "ADD COLUMN IF NOT EXISTS country_of_origin VARCHAR(2)",
                "ADD COLUMN IF NOT EXISTS import_duty_rate NUMERIC(5,2)",
                "ADD COLUMN IF NOT EXISTS shelf_life_days INTEGER",
                "ADD COLUMN IF NOT EXISTS expiry_tracking_enabled BOOLEAN NOT NULL DEFAULT false",
                "ADD COLUMN IF NOT EXISTS min_remaining_shelf_life_pct NUMERIC(5,2)",
                "ADD COLUMN IF NOT EXISTS storage_temperature_min NUMERIC(5,1)",
                "ADD COLUMN IF NOT EXISTS storage_temperature_max NUMERIC(5,1)",
                "ADD COLUMN IF NOT EXISTS humidity_min NUMERIC(5,1)",
                "ADD COLUMN IF NOT EXISTS humidity_max NUMERIC(5,1)",
                "ADD COLUMN IF NOT EXISTS storage_conditions TEXT",
                "ADD COLUMN IF NOT EXISTS hazardous_material BOOLEAN NOT NULL DEFAULT false",
                "ADD COLUMN IF NOT EXISTS hazardous_class VARCHAR(20)",
                "ADD COLUMN IF NOT EXISTS quality_inspection_required BOOLEAN NOT NULL DEFAULT false",
                "ADD COLUMN IF NOT EXISTS inspection_type VARCHAR(20)",
                "ADD COLUMN IF NOT EXISTS certificate_required BOOLEAN NOT NULL DEFAULT false",
                "ADD COLUMN IF NOT EXISTS tolerance_plus NUMERIC(5,2)",
                "ADD COLUMN IF NOT EXISTS tolerance_minus NUMERIC(5,2)",
                "ADD COLUMN IF NOT EXISTS purchase_blocked BOOLEAN NOT NULL DEFAULT false",
                "ADD COLUMN IF NOT EXISTS sales_blocked BOOLEAN NOT NULL DEFAULT false",
                "ADD COLUMN IF NOT EXISTS production_blocked BOOLEAN NOT NULL DEFAULT false",
                "ADD COLUMN IF NOT EXISTS discontinuation_date DATE",
                "ADD COLUMN IF NOT EXISTS abc_class VARCHAR(1)",
                "ADD COLUMN IF NOT EXISTS xyz_class VARCHAR(1)",
                "ADD COLUMN IF NOT EXISTS image_url VARCHAR(500)",
                "ADD COLUMN IF NOT EXISTS thumbnail_url VARCHAR(500)",
                "ADD COLUMN IF NOT EXISTS document_urls JSONB",
                "ADD COLUMN IF NOT EXISTS gl_accounts JSONB",
                "ADD COLUMN IF NOT EXISTS sales_discount_rate NUMERIC(5,2) NOT NULL DEFAULT 0",
                "ADD COLUMN IF NOT EXISTS assembly_duration NUMERIC(10,2)",
                "ADD COLUMN IF NOT EXISTS assembly_duration_unit VARCHAR(20)",
                "ADD COLUMN IF NOT EXISTS internal_note TEXT",
            ):
                await connection.execute(
                    text(f'ALTER TABLE "{schema_name}".material_master {mm_ddl}'),
                )

            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".bom_lines '
                    "ADD COLUMN IF NOT EXISTS unit_price_snapshot NUMERIC(18,4)",
                ),
            )

            s = schema_name
            await connection.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS "{s}".material_alternatives (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
                        alternative_material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
                        priority INTEGER NOT NULL DEFAULT 0,
                        substitution_mode VARCHAR(20) NOT NULL DEFAULT 'EQUIVALENT',
                        notes TEXT,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                    )
                    """,
                ),
            )
            await connection.execute(
                text(
                    f'CREATE UNIQUE INDEX IF NOT EXISTS uq_material_alternative_pair ON '
                    f'"{s}".material_alternatives (material_id, alternative_material_id)',
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_material_alternatives_material_id ON '
                    f'"{s}".material_alternatives (material_id)',
                ),
            )
            await connection.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS "{s}".material_customers (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
                        partner_id UUID NOT NULL REFERENCES "{s}".partners(id) ON DELETE CASCADE,
                        customer_material_code VARCHAR(60) NOT NULL,
                        customer_material_name VARCHAR(200),
                        notes TEXT,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                    )
                    """,
                ),
            )
            await connection.execute(
                text(
                    f'CREATE UNIQUE INDEX IF NOT EXISTS uq_material_customer_pair ON '
                    f'"{s}".material_customers (material_id, partner_id)',
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_material_customers_material_id ON '
                    f'"{s}".material_customers (material_id)',
                ),
            )
            await connection.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS "{s}".material_price_history (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
                        effective_date DATE NOT NULL,
                        unit_price NUMERIC(18,4) NOT NULL,
                        currency VARCHAR(3) NOT NULL DEFAULT 'TRY',
                        source VARCHAR(40) NOT NULL DEFAULT 'MANUAL',
                        reference_id UUID,
                        notes TEXT,
                        entry_kind VARCHAR(40) NOT NULL DEFAULT 'manual_form',
                        partner_id UUID REFERENCES "{s}".partners(id) ON DELETE SET NULL,
                        quantity NUMERIC(18,4),
                        moving_average_unit_price NUMERIC(18,4),
                        created_by UUID,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                    )
                    """,
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_material_price_history_material_id ON '
                    f'"{s}".material_price_history (material_id)',
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_material_price_history_effective_date ON '
                    f'"{s}".material_price_history (material_id, effective_date DESC)',
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_price_history '
                    "ADD COLUMN IF NOT EXISTS entry_kind VARCHAR(40) NOT NULL DEFAULT 'manual_form'",
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_price_history '
                    f'ADD COLUMN IF NOT EXISTS partner_id UUID REFERENCES "{schema_name}".partners(id) '
                    "ON DELETE SET NULL",
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_price_history '
                    "ADD COLUMN IF NOT EXISTS quantity NUMERIC(18,4)",
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_price_history '
                    "ADD COLUMN IF NOT EXISTS moving_average_unit_price NUMERIC(18,4)",
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_material_price_history_partner_id ON '
                    f'"{schema_name}".material_price_history (partner_id)',
                ),
            )

            # Satış paketi (set / kit) tanımı — başlık + satırlar. Malzeme bundle'ı
            # ve mal hareketi mekanizmasından bağımsız, salt satış tarafı tanımı.
            await connection.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS "{s}".sales_packages (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        package_no VARCHAR(40) NOT NULL,
                        name VARCHAR(200) NOT NULL,
                        name_auto_generated BOOLEAN NOT NULL DEFAULT false,
                        name_template VARCHAR(200),
                        description TEXT,
                        status VARCHAR(20) NOT NULL DEFAULT 'draft',
                        currency_code VARCHAR(3) NOT NULL DEFAULT 'TRY',
                        base_price NUMERIC(18,4),
                        valid_from DATE,
                        valid_to DATE,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                        created_by UUID,
                        updated_by UUID,
                        CONSTRAINT uq_sales_packages_no UNIQUE (package_no)
                    )
                    """,
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_sales_packages_status ON '
                    f'"{s}".sales_packages (status)',
                ),
            )
            await connection.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS "{s}".sales_package_lines (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        package_id UUID NOT NULL
                            REFERENCES "{s}".sales_packages(id) ON DELETE CASCADE,
                        line_no INTEGER NOT NULL,
                        material_id UUID NOT NULL
                            REFERENCES "{s}".material_master(id) ON DELETE RESTRICT,
                        quantity NUMERIC(18,4) NOT NULL,
                        uom_id UUID NOT NULL REFERENCES "{s}".units_of_measure(id),
                        unit_price NUMERIC(18,4),
                        discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
                        is_mandatory BOOLEAN NOT NULL DEFAULT true,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                    )
                    """,
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_sales_package_lines_package_id ON '
                    f'"{s}".sales_package_lines (package_id)',
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS ix_sales_package_lines_material_id ON '
                    f'"{s}".sales_package_lines (material_id)',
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

            # Seed açıklamaları 30 karakteri aşabiliyor; eski şemalar varchar(30) ile kalmış olabilir.
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".cash_transaction_types '
                    "ALTER COLUMN cash_trans_type TYPE VARCHAR(120)",
                ),
            )

            await _seed_cash_transaction_types(connection, schema_name)
            await _ensure_gl_accounts_for_kasa_adaptation_account_numbers(connection, schema_name)

            for ddl in (
                "ADD COLUMN IF NOT EXISTS dc_indicator VARCHAR(1)",
                "ADD COLUMN IF NOT EXISTS user_bank_company_code VARCHAR(4)",
                "ADD COLUMN IF NOT EXISTS user_bank_bankcode VARCHAR(5)",
                "ADD COLUMN IF NOT EXISTS user_bank_bank VARCHAR(4)",
                "ADD COLUMN IF NOT EXISTS user_bank_branch VARCHAR(5)",
                "ADD COLUMN IF NOT EXISTS user_bank_acc_num VARCHAR(34)",
                "ADD COLUMN IF NOT EXISTS bank_counterparty_label VARCHAR(255)",
                "ADD COLUMN IF NOT EXISTS counterparty_partner_id UUID REFERENCES partners(id) ON DELETE SET NULL",
                "ADD COLUMN IF NOT EXISTS supplier_invoice_no VARCHAR(64)",
                "ADD COLUMN IF NOT EXISTS supplier_invoice_date DATE",
                "ADD COLUMN IF NOT EXISTS supplier_invoice_doc_kind VARCHAR(20)",
                "ADD COLUMN IF NOT EXISTS payment_term_days INTEGER",
                "ADD COLUMN IF NOT EXISTS due_date DATE",
                "ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(23,2)",
                "ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5,2)",
                "ADD COLUMN IF NOT EXISTS otv_rate NUMERIC(5,2)",
                "ADD COLUMN IF NOT EXISTS gross_amount NUMERIC(23,2)",
                "ADD COLUMN IF NOT EXISTS linked_purchase_receipt_id UUID",
            ):
                await connection.execute(
                    text(f'ALTER TABLE "{schema_name}".voucher_entry_headers {ddl}'),
                )
            await connection.execute(
                text(
                    f"CREATE INDEX IF NOT EXISTS ix_veh_supplier_invoice_no "
                    f'ON "{schema_name}".voucher_entry_headers (supplier_invoice_no)',
                ),
            )
            await connection.execute(
                text(
                    f"CREATE INDEX IF NOT EXISTS ix_veh_linked_purchase_receipt "
                    f'ON "{schema_name}".voucher_entry_headers (linked_purchase_receipt_id)',
                ),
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
            # Çoklu depo: mevcut varsayılan depoyu material_warehouses tablosuna taşı.
            await connection.execute(
                text(
                    f'INSERT INTO "{schema_name}".material_warehouses (id, material_id, warehouse_id) '
                    f'SELECT gen_random_uuid(), m.id, m.default_warehouse_id '
                    f'FROM "{schema_name}".material_master m '
                    f"WHERE m.default_warehouse_id IS NOT NULL "
                    f'AND NOT EXISTS (SELECT 1 FROM "{schema_name}".material_warehouses mw '
                    f"WHERE mw.material_id = m.id AND mw.warehouse_id = m.default_warehouse_id)",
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
            text(
                f'ALTER TABLE "{sn}".purchase_receipt_headers '
                f"ADD COLUMN IF NOT EXISTS supplier_purchase_invoice_no VARCHAR(64)",
            ),
        )
        await connection.execute(
            text(
                f"CREATE INDEX IF NOT EXISTS idx_purchase_receipt_headers_supplier_purchase_invoice_no "
                f'ON "{sn}".purchase_receipt_headers (supplier_purchase_invoice_no)',
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_receipt_headers '
                f"ADD COLUMN IF NOT EXISTS purchase_invoice_document_no VARCHAR(64)",
            ),
        )
        await connection.execute(
            text(
                f"CREATE INDEX IF NOT EXISTS idx_purchase_receipt_headers_purchase_invoice_document_no "
                f'ON "{sn}".purchase_receipt_headers (purchase_invoice_document_no)',
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_receipt_headers '
                f'ADD COLUMN IF NOT EXISTS supplier_purchase_invoice_group_id UUID',
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_receipt_headers '
                f'ADD COLUMN IF NOT EXISTS supplier_purchase_invoice_primary_receipt_id UUID',
            ),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_receipt_headers ADD CONSTRAINT '
                f'fk_purchase_receipt_headers_supplier_invoice_primary '
                f'FOREIGN KEY (supplier_purchase_invoice_primary_receipt_id) '
                f'REFERENCES "{sn}".purchase_receipt_headers(id) ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        await connection.execute(
            text(
                f'CREATE INDEX IF NOT EXISTS idx_purchase_receipt_headers_supplier_invoice_group '
                f'ON "{sn}".purchase_receipt_headers (supplier_purchase_invoice_group_id)',
            ),
        )
        await connection.execute(
            text(
                f'CREATE INDEX IF NOT EXISTS idx_purchase_receipt_headers_supplier_invoice_primary '
                f'ON "{sn}".purchase_receipt_headers (supplier_purchase_invoice_primary_receipt_id)',
            ),
        )

        await connection.execute(
            text(f'ALTER TABLE "{sn}".purchase_requisition_headers ADD COLUMN IF NOT EXISTS branch_id UUID'),
        )
        await connection.execute(
            text(f'ALTER TABLE "{sn}".purchase_requisition_headers ADD COLUMN IF NOT EXISTS partner_id UUID'),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_requisition_headers '
                f'ADD COLUMN IF NOT EXISTS contact_person VARCHAR(255)',
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_requisition_headers '
                f"ADD COLUMN IF NOT EXISTS priority VARCHAR(10) NOT NULL DEFAULT 'normal'",
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_requisition_headers '
                f'ADD COLUMN IF NOT EXISTS document_no VARCHAR(64)',
            ),
        )
        await connection.execute(
            text(
                f'CREATE INDEX IF NOT EXISTS idx_purchase_requisition_headers_document_no '
                f'ON "{sn}".purchase_requisition_headers (document_no)',
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_requisition_lines '
                f'ADD COLUMN IF NOT EXISTS sales_order_header_id UUID',
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_requisition_lines ADD COLUMN IF NOT EXISTS sales_order_line_id UUID',
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_requisition_lines ADD COLUMN IF NOT EXISTS supplier_partner_id UUID',
            ),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_requisition_lines ADD CONSTRAINT '
                f'fk_pr_lines_sales_order_header_id FOREIGN KEY (sales_order_header_id) '
                f'REFERENCES "{sn}".sales_order_headers(id) ON DELETE SET NULL; '
                f'EXCEPTION WHEN duplicate_object THEN NULL; END $f$;',
            ),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_requisition_lines ADD CONSTRAINT '
                f'fk_pr_lines_sales_order_line_id FOREIGN KEY (sales_order_line_id) '
                f'REFERENCES "{sn}".sales_order_lines(id) ON DELETE SET NULL; '
                f'EXCEPTION WHEN duplicate_object THEN NULL; END $f$;',
            ),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_requisition_lines ADD CONSTRAINT '
                f'fk_pr_lines_supplier_partner_id FOREIGN KEY (supplier_partner_id) '
                f'REFERENCES "{sn}".partners(id) ON DELETE SET NULL; '
                f'EXCEPTION WHEN duplicate_object THEN NULL; END $f$;',
            ),
        )

        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_requisition_headers ADD CONSTRAINT '
                f'fk_purchase_requisition_headers_branch_id '
                f'FOREIGN KEY (branch_id) REFERENCES "{sn}".branches(id) ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_requisition_headers ADD CONSTRAINT '
                f'fk_purchase_requisition_headers_partner_id '
                f'FOREIGN KEY (partner_id) REFERENCES "{sn}".partners(id) ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        await connection.execute(
            text(f'ALTER TABLE "{sn}".purchase_requisition_lines ADD COLUMN IF NOT EXISTS warehouse_id UUID'),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_requisition_lines ADD CONSTRAINT '
                f'fk_purchase_requisition_lines_warehouse_id '
                f'FOREIGN KEY (warehouse_id) REFERENCES "{sn}".warehouses(id) ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        await connection.execute(
            text(
                f'CREATE INDEX IF NOT EXISTS idx_purchase_requisition_lines_warehouse_id '
                f'ON "{sn}".purchase_requisition_lines (warehouse_id)',
            ),
        )

        await connection.execute(
            text(f'ALTER TABLE "{sn}".purchase_order_headers ADD COLUMN IF NOT EXISTS purchase_requisition_id UUID'),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_order_headers ADD CONSTRAINT '
                f'fk_purchase_order_headers_purchase_requisition_id '
                f'FOREIGN KEY (purchase_requisition_id) REFERENCES "{sn}".purchase_requisition_headers(id) '
                f'ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        await connection.execute(
            text(f'ALTER TABLE "{sn}".purchase_order_headers ADD COLUMN IF NOT EXISTS branch_id UUID'),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_order_headers ADD CONSTRAINT '
                f'fk_purchase_order_headers_branch_id '
                f'FOREIGN KEY (branch_id) REFERENCES "{sn}".branches(id) ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        await connection.execute(
            text(
                f'ALTER TABLE "{sn}".purchase_order_lines ADD COLUMN IF NOT EXISTS '
                f'purchase_requisition_line_id UUID',
            ),
        )
        await connection.execute(
            text(
                f'DO $f$ BEGIN '
                f'ALTER TABLE "{sn}".purchase_order_lines ADD CONSTRAINT '
                f'fk_purchase_order_lines_purchase_requisition_line_id '
                f'FOREIGN KEY (purchase_requisition_line_id) REFERENCES "{sn}".purchase_requisition_lines(id) '
                f'ON DELETE SET NULL; '
                f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
            ),
        )
        for table_name in ("purchase_order_lines", "purchase_receipt_lines"):
            await connection.execute(
                text(f'ALTER TABLE "{sn}".{table_name} ADD COLUMN IF NOT EXISTS branch_id UUID'),
            )
            await connection.execute(
                text(f'ALTER TABLE "{sn}".{table_name} ADD COLUMN IF NOT EXISTS warehouse_id UUID'),
            )
            await connection.execute(
                text(
                    f'DO $f$ BEGIN '
                    f'ALTER TABLE "{sn}".{table_name} ADD CONSTRAINT fk_{table_name}_branch_id '
                    f'FOREIGN KEY (branch_id) REFERENCES "{sn}".branches(id) ON DELETE SET NULL; '
                    f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
                ),
            )
            await connection.execute(
                text(
                    f'DO $f$ BEGIN '
                    f'ALTER TABLE "{sn}".{table_name} ADD CONSTRAINT fk_{table_name}_warehouse_id '
                    f'FOREIGN KEY (warehouse_id) REFERENCES "{sn}".warehouses(id) ON DELETE SET NULL; '
                    f"EXCEPTION WHEN duplicate_object THEN NULL; END $f$;",
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS idx_{table_name}_branch_id '
                    f'ON "{sn}".{table_name} (branch_id)',
                ),
            )
            await connection.execute(
                text(
                    f'CREATE INDEX IF NOT EXISTS idx_{table_name}_warehouse_id '
                    f'ON "{sn}".{table_name} (warehouse_id)',
                ),
            )
        await connection.execute(
            text(
                f'UPDATE "{sn}".purchase_order_lines l '
                f'SET branch_id = h.branch_id '
                f'FROM "{sn}".purchase_order_headers h '
                f'WHERE l.header_id = h.id AND l.branch_id IS NULL',
            ),
        )
        await connection.execute(
            text(
                f'UPDATE "{sn}".purchase_receipt_lines l '
                f'SET branch_id = w.branch_id '
                f'FROM "{sn}".warehouses w '
                f'WHERE l.warehouse_id = w.id AND l.branch_id IS NULL',
            ),
        )


async def _seed_cash_transaction_types(connection: AsyncConnection, schema_name: str) -> None:
    """Kasa işlem türleri (cash_trans_type_num); yeni tipler ON CONFLICT ile eklenir."""
    rows = [
        ("0001", "KASA GİRİŞ/BORÇ HAREKETİ", "B"),
        ("0002", "KASA ÇIKIŞ/ALACAK HAREKETİ", "A"),
        ("0003", "SATICIYA ÖDEME", "A"),
        ("0004", "MÜŞTERİ TAHSİLAT", "B"),
        ("0005", "MÜŞTERİ AVANS", "B"),
        ("0006", "SATICI AVANS", "A"),
        ("0008", "PERAKENDE SATIŞ TAHSİLATI", "B"),
        ("0009", "HİZMET GELİRİ TAHSİLATI", "B"),
        ("0010", "KİRA / SABİT GELİR TAHSİLATI", "B"),
        ("0011", "ÇEK / SENET / BONO TAHSİLATI", "B"),
        ("0012", "DİĞER İŞLETME GİRİŞİ (KASA)", "B"),
        ("0013", "MÜŞTERİ MAHSUP / ÖZEL TAHSİLAT", "B"),
        ("0014", "SATICI İADE ALIMI (KASAYA GİRİŞ)", "B"),
        ("0015", "DİĞER KASA ÇIKIŞI / GENEL ÖDEME", "A"),
        ("0016", "PERAKENDE / İŞLETME GİDER ÖDEMESİ", "A"),
        ("0017", "PERSONEL AVANSI / BÜRO GİDERİ", "A"),
        ("0018", "VERGİ / HARÇ / RESMİ ÖDEME", "A"),
        ("0019", "SGK / BAĞ-KUR / MUHTASAR ÖDEMESİ", "A"),
        ("0020", "KASA VEZNE / GÜNLÜK DAĞITIM", "A"),
        ("0021", "SATICI MAHSUP / FARK ÖDEMESİ", "A"),
        ("0022", "MÜŞTERİYE İADE ÖDEMESİ", "A"),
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
