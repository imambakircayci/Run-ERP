import type { PartnerResponse } from '@/types';

export const partnerTypeLabel: Record<string, string> = {
  ORGANIZATION: 'Kurum',
  PERSON: 'Şahıs',
};

export const addressTypeLabel: Record<string, string> = {
  INVOICE: 'Fatura',
  DELIVERY: 'Sevk',
  HQ: 'Merkez',
  OTHER: 'Diğer',
};

export const statusLabel: Record<string, string> = {
  ACTIVE: 'Aktif',
  PASSIVE: 'Pasif',
};

export function partnerDisplayName(p: PartnerResponse): string {
  if (p.partner_type === 'ORGANIZATION') {
    return p.legal_name?.trim() || p.code;
  }
  const n = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return n || p.code;
}
