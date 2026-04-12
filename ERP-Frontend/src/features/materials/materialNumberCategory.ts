/** Backend GET /materials/next-number ?category= ile uyumlu anahtarlar. */

export type MaterialNumberCategory =
  | 'raw_material'
  | 'semi_finished'
  | 'finished_good'
  | 'trading_good'
  | 'service'
  | 'static_package'
  | 'dynamic_package';

const MATERIAL_TYPE_TO_CATEGORY: Record<string, MaterialNumberCategory> = {
  raw_material: 'raw_material',
  semi_finished: 'semi_finished',
  finished_good: 'finished_good',
  trading_good: 'trading_good',
  service: 'service',
};

export function materialTypeToNumberCategory(materialType: string): MaterialNumberCategory {
  return MATERIAL_TYPE_TO_CATEGORY[materialType] ?? 'finished_good';
}
