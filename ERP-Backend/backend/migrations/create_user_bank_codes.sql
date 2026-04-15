-- Tenant şeması: kullanıcı banka kodu uyarlaması (USER_BANKCODE).
CREATE TABLE IF NOT EXISTS user_bank_codes (
    company_code VARCHAR(4) NOT NULL,
    bankcode VARCHAR(5) NOT NULL,
    bank VARCHAR(4) NOT NULL,
    branch VARCHAR(5) NOT NULL,
    bank_acc_num VARCHAR(34) NOT NULL,
    bankdesc VARCHAR(255) NOT NULL DEFAULT '',
    iban VARCHAR(34),
    bankacc VARCHAR(64),
    currency VARCHAR(3) NOT NULL,
    checkacc VARCHAR(64),
    swift VARCHAR(11),
    address_line1 VARCHAR(255),
    address_line2 VARCHAR(255),
    city VARCHAR(128),
    district VARCHAR(128),
    postal_code VARCHAR(16),
    country_code VARCHAR(2),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (company_code, bankcode, bank, branch, bank_acc_num)
);

CREATE INDEX IF NOT EXISTS ix_user_bank_codes_bankcode ON user_bank_codes (bankcode);
