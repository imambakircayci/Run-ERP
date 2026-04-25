/** Liste filtreleri: YYYY-AA-GG (lexikografik sıra = takvim sırası). */

export function procurementDefaultDateRange(): { dateFrom: string; dateTo: string } {
  const y = new Date().getFullYear();
  return { dateFrom: `${y}-01-01`, dateTo: `${y}-12-31` };
}

export function procurementNormalizeDateRange(
  dateFrom: string,
  dateTo: string,
): { dateFrom: string; dateTo: string } {
  const a = (dateFrom || '').slice(0, 10);
  const b = (dateTo || '').slice(0, 10);
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(a) || !re.test(b)) return procurementDefaultDateRange();
  return a <= b ? { dateFrom: a, dateTo: b } : { dateFrom: b, dateTo: a };
}

export function procurementIsoDateInRange(iso: string | null | undefined, from: string, to: string): boolean {
  const d = (iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const f = from.slice(0, 10);
  const t = to.slice(0, 10);
  return d >= f && d <= t;
}
