-- Lisans yenileme talebinin hangi tenant_licenses satırına bağlı olduğu.
ALTER TABLE public.license_activation_requests
ADD COLUMN IF NOT EXISTS renewal_base_license_id UUID NULL
  REFERENCES public.tenant_licenses(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ix_license_activation_requests_renewal_base
  ON public.license_activation_requests(renewal_base_license_id);
