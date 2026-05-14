/** Tutar alanları: TR virgül/nokta desteği; ondalıktan sonra en fazla `maxFractionDigits` basamak. */
export function sanitizeAmountInput(raw: string, maxFractionDigits = 2): string {
  let t = raw.trim().replace(/\s/g, '');
  if (t === '') return '';

  let neg = false;
  if (t.startsWith('-')) {
    neg = true;
    t = t.slice(1);
    if (t === '') return '-';
  }

  if (t.includes(',') && t.includes('.')) {
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (t.includes(',')) {
    t = t.replace(',', '.');
  }

  const m = t.match(/^(\d*)(\.)?(\d*)/);
  if (!m) return neg ? '-' : '';

  let intPart = m[1] ?? '';
  const hasDot = m[2] === '.';
  const frac = (m[3] ?? '').replace(/\D/g, '').slice(0, maxFractionDigits);

  if (hasDot && intPart === '' && frac.length > 0) {
    intPart = '0';
  }

  if (hasDot) {
    return `${neg ? '-' : ''}${intPart}.${frac}`;
  }
  return `${neg ? '-' : ''}${intPart}`;
}

/** Form / TCMB / API tutarı: `32200.00`, `32.200,00`, `32200,00` → sayı (yanlışlıkla tüm `.` silinmez). */
export function parseDecimalFlexible(raw: string | null | undefined): number {
  if (raw == null) return NaN;
  let t = String(raw).trim().replace(/\s/g, '');
  if (t === '') return NaN;
  if (t.includes(',') && t.includes('.')) {
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (t.includes(',')) {
    t = t.replace(',', '.');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Pydantic `Decimal` / JSON için nokta ondalıklı string (virgül yok).
 * Kur alanı `toLocaleString('tr-TR')` ile dolduğunda taslak/kayıt istekleri için gerekli.
 */
export function decimalStringForApi(raw: string, fallback = '0'): string {
  const n = parseDecimalFlexible(raw);
  if (!Number.isFinite(n)) return fallback;
  return String(n);
}

/** Çarpım / API yüklemesi sonrası gösterim: en fazla `fractionDigits` ondalık. */
export function formatAmountComputed(n: number, fractionDigits = 2): string {
  if (!Number.isFinite(n)) return '';
  const p = 10 ** fractionDigits;
  const r = Math.round((n + Number.EPSILON) * p) / p;
  return String(r);
}

/** Depoda nokta ondalıklı tutar string'i (ör. `sanitizeAmount` çıktısı) → tr-TR binlik/ondalık gösterim. */
export function formatAmountTrGroupingFromStorage(stored: string, fractionDigits = 2): string {
  const t = stored.trim();
  if (t === '') return '';
  if (t === '-') return '-';
  const n = Number(t);
  if (!Number.isFinite(n)) return t;
  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(n);
}

/** ISO 4217 kodu için dar para simgesi (`Intl` narrowSymbol). Geçersiz kodda kodun kendisi. */
export function currencySymbolForCode(code: string): string {
  const c = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) return c || '—';
  try {
    const parts = new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: c,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value ?? c;
  } catch {
    return c;
  }
}
