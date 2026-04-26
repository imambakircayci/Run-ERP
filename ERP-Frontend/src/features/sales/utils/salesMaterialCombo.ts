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
