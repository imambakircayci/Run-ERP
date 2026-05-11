/** Kasa fişi — FisGirisForm ile aynı hareket türleri (`cash_trans_type_num` + `series_code` / belge türü). */
export const KASA_FIS_TYPES = [
  { num: '0001', label: 'KASA GİRİŞ/BORÇ HAREKETİ', dc: 'B' as const, belgeTuru: 'KB' },
  { num: '0002', label: 'KASA ÇIKIŞ/ALACAK HAREKETİ', dc: 'A' as const, belgeTuru: 'KA' },
  { num: '0003', label: 'SATICIYA ÖDEME', dc: 'A' as const, belgeTuru: 'KS' },
  { num: '0004', label: 'MÜŞTERİ TAHSİLAT', dc: 'B' as const, belgeTuru: 'MT' },
  { num: '0005', label: 'MÜŞTERİ AVANS', dc: 'B' as const, belgeTuru: 'MA' },
  { num: '0006', label: 'SATICI AVANS', dc: 'A' as const, belgeTuru: 'SA' },
  { num: '0008', label: 'PERAKENDE SATIŞ TAHSİLATI', dc: 'B' as const, belgeTuru: 'PS' },
  { num: '0009', label: 'HİZMET GELİRİ TAHSİLATI', dc: 'B' as const, belgeTuru: 'HG' },
  { num: '0010', label: 'KİRA / SABİT GELİR TAHSİLATI', dc: 'B' as const, belgeTuru: 'KR' },
  { num: '0011', label: 'ÇEK / SENET / BONO TAHSİLATI', dc: 'B' as const, belgeTuru: 'CS' },
  { num: '0012', label: 'DİĞER İŞLETME GİRİŞİ (KASA)', dc: 'B' as const, belgeTuru: 'DG' },
  { num: '0013', label: 'MÜŞTERİ MAHSUP / ÖZEL TAHSİLAT', dc: 'B' as const, belgeTuru: 'MM' },
  { num: '0014', label: 'SATICI İADE ALIMI (KASAYA GİRİŞ)', dc: 'B' as const, belgeTuru: 'IA' },
  { num: '0015', label: 'DİĞER KASA ÇIKIŞI / GENEL ÖDEME', dc: 'A' as const, belgeTuru: 'DO' },
  { num: '0016', label: 'PERAKENDE / İŞLETME GİDER ÖDEMESİ', dc: 'A' as const, belgeTuru: 'PO' },
  { num: '0017', label: 'PERSONEL AVANSI / BÜRO GİDERİ', dc: 'A' as const, belgeTuru: 'PB' },
  { num: '0018', label: 'VERGİ / HARÇ / RESMİ ÖDEME', dc: 'A' as const, belgeTuru: 'VR' },
  { num: '0019', label: 'SGK / BAĞ-KUR / MUHTASAR ÖDEMESİ', dc: 'A' as const, belgeTuru: 'SK' },
  { num: '0020', label: 'KASA VEZNE / GÜNLÜK DAĞITIM', dc: 'A' as const, belgeTuru: 'KD' },
  { num: '0021', label: 'SATICI MAHSUP / FARK ÖDEMESİ', dc: 'A' as const, belgeTuru: 'MF' },
  { num: '0022', label: 'MÜŞTERİYE İADE ÖDEMESİ', dc: 'A' as const, belgeTuru: 'MJ' },
] as const;

export type KasaFisTypeRow = (typeof KASA_FIS_TYPES)[number];

/** Fiş oluşturma ekranındaki etiket; `cash_trans_type_num` yoksa `series_code` (belge türü KB, MT, …) ile eşleştirilir. */
export function kasaFisBelgeTuruLabel(
  cashTransTypeNum: string | null | undefined,
  seriesCodeFallback?: string | null,
): string {
  const n = (cashTransTypeNum ?? '').trim();
  if (n) {
    const row = KASA_FIS_TYPES.find((x) => x.num === n);
    if (row) return row.label;
  }
  const sc = (seriesCodeFallback ?? '').trim().toUpperCase();
  if (sc) {
    const row = KASA_FIS_TYPES.find((x) => x.belgeTuru === sc);
    if (row) return row.label;
  }
  if (n) return `Tip ${n}`;
  return '—';
}
