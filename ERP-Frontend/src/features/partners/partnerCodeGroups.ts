export const PARTNER_CONTACT_GROUPS = ['YIGI', 'YIGD', 'YDGI', 'YDGD', 'ISTR', 'ARZI', 'DIGR', 'PERS'] as const;

export type PartnerContactGroup = (typeof PARTNER_CONTACT_GROUPS)[number];

/** Cari hesap grubu kodları için ekranda gösterilecek kurumsal etiketler */
export const PARTNER_GROUP_LABELS: Record<PartnerContactGroup, string> = {
  YIGI: 'Yurtiçi gider',
  YIGD: 'Yurtiçi gelir',
  YDGI: 'Yurtdışı gider',
  YDGD: 'Yurtdışı gelir',
  ISTR: 'İştirak',
  ARZI: 'Arzi',
  DIGR: 'Diğer',
  PERS: 'Personel',
};

export function getPartnerGroupLabel(code: string): string {
  const upper = code.trim().toUpperCase() as PartnerContactGroup;
  if (PARTNER_CONTACT_GROUPS.includes(upper)) {
    return `${PARTNER_GROUP_LABELS[upper]} (${upper})`;
  }
  return code;
}
