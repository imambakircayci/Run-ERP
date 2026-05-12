export function parseApiDecimal(raw: string | number | null | undefined): number {
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const n = Number(String(raw).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

export function formatQtyTr(raw: string | number | null | undefined, maxFractionDigits = 4): string {
  const n = parseApiDecimal(raw);
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: maxFractionDigits });
}

export function documentFlowStatusLabel(status: string): string {
  switch (status) {
    case 'completed':
      return 'Tamamlandı';
    case 'partial':
      return 'Kısmi';
    case 'open':
      return 'Bekliyor';
    case 'has_return':
      return 'İadeli';
    case 'overage':
      return 'Sapma';
    default:
      return status;
  }
}

export function documentFlowStatusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'default' {
  switch (status) {
    case 'completed':
      return 'success';
    case 'partial':
      return 'warning';
    case 'open':
      return 'info';
    case 'has_return':
      return 'danger';
    case 'overage':
      return 'danger';
    default:
      return 'default';
  }
}
