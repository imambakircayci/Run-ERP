/** Sipariş hub liste filtresi — backend çoklu status için virgül CSV. */
export const ORDER_ACTIVE_STATUSES = 'CONFIRMED,PARTIALLY_DELIVERED,DELIVERED,PARTIALLY_INVOICED';

/** Teslimat / faturalama yönlendirmesi için onay gerektiren durumlar (taslak dahil değildir). */
export const ORDER_STATUS_LOGISTICS_ALLOWED = new Set([
  'CONFIRMED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'PARTIALLY_INVOICED',
  'INVOICED',
]);

export const ORDER_STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tümü' },
  { value: 'DRAFT', label: 'Taslak' },
  { value: ORDER_ACTIVE_STATUSES, label: 'Aktif (onaylı / teslim / kısmi fatura)' },
  { value: 'CONFIRMED', label: 'Onaylı' },
  { value: 'PARTIALLY_DELIVERED', label: 'Kısmen teslim' },
  { value: 'DELIVERED', label: 'Teslim' },
  { value: 'PARTIALLY_INVOICED', label: 'Kısmen faturalı' },
  { value: 'INVOICED', label: 'Faturalı' },
  { value: 'CANCELLED', label: 'İptal' },
];
