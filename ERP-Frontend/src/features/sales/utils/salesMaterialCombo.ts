/**
 * Malzeme combobox / datalist: seçenek metni "kod — ad" (em dash) iken
 * eşleştirmenin boşlukla yapılması seçimi hiç bulamazdı. Girdiyi tek biçime indirger.
 */
export function normalizeMaterialComboQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    /** Yalnızca typographic tire (kod–ad arası); ASCII `-` malzeme numarasında kalır */
    .replace(/\s*[\u2013\u2014]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findMaterialByComboInput<T extends { id: string; material_number: string; name: string }>(
  materials: T[],
  raw: string,
): T | undefined {
  const q = normalizeMaterialComboQuery(raw);
  if (!q) return undefined;
  const exact = materials.find((m) => normalizeMaterialComboQuery(`${m.material_number} ${m.name}`) === q);
  if (exact) return exact;
  return materials.find((m) => {
    const label = normalizeMaterialComboQuery(`${m.material_number} ${m.name}`);
    return label.includes(q);
  });
}

/** Canlı arama (livesearch): en az 3 karakterden sonra eşleşen malzemeleri döndürür. */
export const MATERIAL_COMBO_MIN_CHARS = 3;

export function filterMaterialsByComboInput<T extends { id: string; material_number: string; name: string }>(
  materials: T[],
  raw: string,
  limit = 30,
): T[] {
  const q = normalizeMaterialComboQuery(raw);
  if (q.length < MATERIAL_COMBO_MIN_CHARS) return [];
  const out: T[] = [];
  for (const m of materials) {
    const label = normalizeMaterialComboQuery(`${m.material_number} ${m.name}`);
    if (label.includes(q)) {
      out.push(m);
      if (out.length >= limit) break;
    }
  }
  return out;
}
