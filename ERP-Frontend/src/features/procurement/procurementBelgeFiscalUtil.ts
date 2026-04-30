/**
 * SAT-2026-000001, SAS-2025-000002, MAK/SAF, YIGI000001, ABC/2024/5 gibi metinlerden
 * 2000–2099 aralığında mali (takvim) yılı çıkarır.
 */
export function extractFiscalYearFromDocumentNo(s: string | null | undefined): number | null {
  if (s == null) return null;
  const t = s.trim();
  if (!t) return null;
  const m = t.match(/(?:^|[-_/])(\d{4})(?:$|[-_/])/);
  if (m) {
    const y = parseInt(m[1]!, 10);
    if (y >= 2000 && y <= 2099) return y;
  }
  const loose = t.match(/(20\d{2})/g);
  if (loose?.length) {
    for (const part of loose) {
      const y = parseInt(part, 10);
      if (y >= 2000 && y <= 2099) return y;
    }
  }
  return null;
}

export function currentCalendarYear(): number {
  return new Date().getFullYear();
}
