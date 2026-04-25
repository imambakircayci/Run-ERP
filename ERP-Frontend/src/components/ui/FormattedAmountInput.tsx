'use client';

import { useState, type InputHTMLAttributes } from 'react';

import { sanitizeAmountInput, formatAmountTrGroupingFromStorage, currencySymbolForCode } from '@/utils/amountInput';
import { cn } from '@/utils/cn';

type FormattedAmountInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'className' | 'size' | 'onFocus' | 'onBlur'
> & {
  value: string;
  onChange?: (value: string) => void;
  currencyCode: string;
  /** Dış çerçeve (FIS_FIELD vb.) */
  className?: string;
  inputClassName?: string;
  size?: 'default' | 'large' | 'compact';
  onFocus?: InputHTMLAttributes<HTMLInputElement>['onFocus'];
  onBlur?: InputHTMLAttributes<HTMLInputElement>['onBlur'];
};

/** Tutar: odak dışıyken tr-TR gruplama; yanında para simgesi. */
export default function FormattedAmountInput({
  value,
  onChange,
  currencyCode,
  disabled,
  readOnly,
  className,
  inputClassName,
  size = 'default',
  onFocus,
  onBlur,
  ...rest
}: FormattedAmountInputProps) {
  const [focused, setFocused] = useState(false);
  const editable = !disabled && !readOnly;
  const displayValue =
    editable && focused
      ? value
      : value.trim() === '' || value === '-'
        ? value
        : formatAmountTrGroupingFromStorage(value);

  const sym = currencySymbolForCode(currencyCode);

  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition',
        'focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/20',
        size === 'large' ? 'py-3' : size === 'compact' ? 'py-1.5' : 'py-2.5',
        disabled && 'cursor-not-allowed opacity-60',
        className,
      )}
    >
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        readOnly={readOnly}
        className={cn(
          'min-w-0 flex-1 border-0 bg-transparent tabular-nums text-text-heading outline-none ring-0 focus:ring-0',
          size === 'large' && 'text-lg font-bold',
          size === 'compact' && 'text-xs',
          inputClassName,
        )}
        value={displayValue}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        onChange={(e) => onChange?.(sanitizeAmountInput(e.target.value))}
        {...rest}
      />
      <span
        className={cn(
          'shrink-0 select-none font-medium text-text-muted tabular-nums',
          size === 'large' ? 'text-base' : size === 'compact' ? 'text-xs' : 'text-sm',
        )}
        aria-hidden
      >
        {sym}
      </span>
    </div>
  );
}
