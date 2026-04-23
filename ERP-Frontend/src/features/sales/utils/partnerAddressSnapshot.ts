/** API `partner_addresses` satırı → teslimat özeti metni (backend to_snapshot ile uyumlu). */

import type { PartnerAddressApiRow } from '@/features/partners/services/partnerApi';

export function partnerAddressRowToSnapshot(a: PartnerAddressApiRow): string {
  const parts = [
    a.label,
    a.address_line1,
    a.address_line2 || '',
    `${a.district} / ${a.city}`,
    a.postal_code || '',
    a.country,
    a.phone || '',
    a.contact_name || '',
  ];
  return parts.filter((p) => p && String(p).trim() !== '').join('\n');
}
