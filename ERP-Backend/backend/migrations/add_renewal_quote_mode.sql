-- Lisans yenileme talebinde seçilen mod (katalogdan paket / mevcut kapsam).
ALTER TABLE public.license_activation_requests
ADD COLUMN IF NOT EXISTS renewal_quote_mode VARCHAR(40) NULL;
