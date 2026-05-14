import type { MaterialResponse } from '@/types';

/** BOM üst malzemesi: yarı mamul / mamul. */
const HEADER_MATERIAL_TYPES = new Set(['semi_finished', 'finished_good']);

/** Üretimle ilişkili tedarik: yalnızca üretim veya üretim+satınalma. */
const PRODUCTION_RELATED_PROCUREMENT = new Set(['production', 'both']);

/**
 * Reçete başlığında seçilebilir malzemeler:
 * - Tür: yarı mamul veya mamul
 * - Tedarik: üretim veya (üretim + satınalma)
 * - Paket / set (dinamik veya statik BOM’lu satış paketleri) dahil edilmez
 */
export function filterMaterialsForBomHeader(materials: MaterialResponse[]): MaterialResponse[] {
  return materials.filter((m) => {
    if (!HEADER_MATERIAL_TYPES.has(String(m.material_type ?? ''))) return false;
    if (!PRODUCTION_RELATED_PROCUREMENT.has(String(m.procurement_type ?? ''))) return false;
    const bt = String(m.bundle_type ?? '').trim().toUpperCase();
    if (bt === 'STATIC' || bt === 'DYNAMIC') return false;
    return true;
  });
}

export function isEligibleBomHeaderMaterial(m: MaterialResponse): boolean {
  return filterMaterialsForBomHeader([m]).length === 1;
}
