-- Genel banka kodları (public). Admin panelinden yönetilir; tenant USER_BANKCODE ile ilişkilendirilir.
CREATE TABLE IF NOT EXISTS public.general_bank_codes (
    bankcode VARCHAR(5) NOT NULL,
    bank VARCHAR(4) NOT NULL,
    bankdesc VARCHAR(255) NOT NULL DEFAULT '',
    bankacc VARCHAR(64),
    currency VARCHAR(3) NOT NULL,
    checkacc VARCHAR(64),
    swift VARCHAR(11),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (bankcode, bank)
);

CREATE INDEX IF NOT EXISTS ix_general_bank_codes_bankcode ON public.general_bank_codes (bankcode);
