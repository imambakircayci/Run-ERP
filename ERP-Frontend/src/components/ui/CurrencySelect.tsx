'use client';

/**
 * Para Birimi Select — ortak `CURRENCIES` listesinden popular grup + diğerleri.
 * Tüm form'larda aynı liste kullanılır.
 */

import { OTHER_CURRENCIES, POPULAR_CURRENCIES, type CurrencyInfo } from '@/utils/currencies';

export type CurrencySelectProps = {
  value: string;
  onChange: (code: string) => void;
  className?: string;
  disabled?: boolean;
  id?: string;
  /** Etiket yazılırken sembolü göster (Ör. "USD — Amerikan Doları ($)"). */
  showLabels?: boolean;
};

export function CurrencySelect({
  value,
  onChange,
  className = '',
  disabled = false,
  id,
  showLabels = true,
}: CurrencySelectProps) {
  const fmt = (c: CurrencyInfo) =>
    showLabels
      ? c.symbol
        ? `${c.code} — ${c.name} (${c.symbol})`
        : `${c.code} — ${c.name}`
      : c.code;

  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className={className}
    >
      <optgroup label="Yaygın">
        {POPULAR_CURRENCIES.map((c) => (
          <option key={c.code} value={c.code}>
            {fmt(c)}
          </option>
        ))}
      </optgroup>
      <optgroup label="Diğer (ISO 4217)">
        {OTHER_CURRENCIES.map((c) => (
          <option key={c.code} value={c.code}>
            {fmt(c)}
          </option>
        ))}
      </optgroup>
    </select>
  );
}
