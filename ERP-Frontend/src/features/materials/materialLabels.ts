const MATERIAL_TYPE_LABELS: Record<string, string> = {
  raw_material: 'Hammadde',
  semi_finished: 'Yarı mamul',
  finished_good: 'Mamul',
  trading_good: 'Ticari mal',
  service: 'Hizmet',
};

const PROCUREMENT_TYPE_LABELS: Record<string, string> = {
  purchase: 'Satınalma',
  production: 'Üretim',
  both: 'Her ikisi',
  none: 'Yok',
};

export function materialTypeLabel(value: string): string {
  return MATERIAL_TYPE_LABELS[value] ?? value;
}

export function procurementTypeLabel(value: string): string {
  return PROCUREMENT_TYPE_LABELS[value] ?? value;
}

export function materialActiveLabel(isActive: boolean): string {
  return isActive ? 'Aktif' : 'Pasif';
}
