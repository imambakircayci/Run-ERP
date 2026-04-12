-- Ödeme talebi türü: seat_change | (NULL = eski kayıtlar / lisans başlatma / yenileme ayrımı renewal_base ile)
ALTER TABLE public.license_activation_requests
ADD COLUMN IF NOT EXISTS request_kind VARCHAR(32) NULL;
