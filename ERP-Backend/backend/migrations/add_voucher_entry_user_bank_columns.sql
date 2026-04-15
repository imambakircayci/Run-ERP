-- Tenant şemasında fiş başlığına kullanıcı banka satırı anahtarı (USER_BANKCODE) ve karşı taraf etiketi.
ALTER TABLE voucher_entry_headers ADD COLUMN IF NOT EXISTS user_bank_company_code VARCHAR(4);
ALTER TABLE voucher_entry_headers ADD COLUMN IF NOT EXISTS user_bank_bankcode VARCHAR(5);
ALTER TABLE voucher_entry_headers ADD COLUMN IF NOT EXISTS user_bank_bank VARCHAR(4);
ALTER TABLE voucher_entry_headers ADD COLUMN IF NOT EXISTS user_bank_branch VARCHAR(5);
ALTER TABLE voucher_entry_headers ADD COLUMN IF NOT EXISTS user_bank_acc_num VARCHAR(34);
ALTER TABLE voucher_entry_headers ADD COLUMN IF NOT EXISTS bank_counterparty_label VARCHAR(255);
