-- Mevcut tenant şemasına partners tablosu eklemek için:
--   SET search_path TO "tenant_xxxxxxxxxxxx", public;
-- Sonra bu dosyayı çalıştırın.
-- Yeni tenantlar: uygulama TenantBase.metadata.create_all ile oluşturur.

CREATE TABLE IF NOT EXISTS partners (
    id UUID NOT NULL PRIMARY KEY,
    code VARCHAR(32) NOT NULL,
    partner_type VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    legal_name VARCHAR(512),
    first_name VARCHAR(255),
    last_name VARCHAR(255),
    search_name VARCHAR(512),
    group_code VARCHAR(64),
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    note TEXT,
    country VARCHAR(2) NOT NULL,
    tax_id VARCHAR(32),
    tax_office VARCHAR(255),
    mersis_no VARCHAR(32),
    trade_registry_no VARCHAR(64),
    phone1 VARCHAR(64),
    phone2 VARCHAR(64),
    email1 VARCHAR(255),
    email2 VARCHAR(255),
    website VARCHAR(512),
    addresses JSONB NOT NULL,
    contacts JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_customer BOOLEAN NOT NULL DEFAULT false,
    is_supplier BOOLEAN NOT NULL DEFAULT false,
    customer_json JSONB,
    supplier_json JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    created_by UUID,
    updated_by UUID
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_partners_code ON partners (code);
