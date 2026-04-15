export const PARTNER_CONTACT_GROUPS = ['YIGI', 'YIGD', 'YDGI', 'YDGD', 'ISTR', 'ARZI', 'DIGR', 'PERS'] as const;

export type PartnerContactGroup = (typeof PARTNER_CONTACT_GROUPS)[number];
