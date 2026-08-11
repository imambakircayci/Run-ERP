const MATERIAL_TYPE_LABELS: Record<string, string> = {
  raw_material: 'Hammadde',
  semi_finished: 'Yarı mamul',
  finished_good: 'Mamul',
  trading_good: 'Ticari mal',
  service: 'Hizmet',
};

/** Excel toplu içe aktarma ve listelerle aynı sıra / metin (Türkçe etiket → API anahtarı). */
export const MATERIAL_TYPE_ORDER: { type: string; labelTr: string }[] = [
  { type: 'raw_material', labelTr: 'Hammadde' },
  { type: 'semi_finished', labelTr: 'Yarı mamul' },
  { type: 'finished_good', labelTr: 'Mamul' },
  { type: 'trading_good', labelTr: 'Ticari mal' },
  { type: 'service', labelTr: 'Hizmet' },
];

export function materialTypeFromTurkishLabel(label: string): string | undefined {
  const t = label.trim();
  const hit = MATERIAL_TYPE_ORDER.find((x) => x.labelTr === t);
  return hit?.type;
}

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

export function isServiceMaterial(m: { material_type: string } | undefined | null): boolean {
  return m?.material_type === 'service';
}
