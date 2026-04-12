'use client';

import { useMemo, useRef } from 'react';

interface OtpCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  disabled?: boolean;
}

export default function OtpCodeInput({
  value,
  onChange,
  length = 6,
  disabled = false,
}: OtpCodeInputProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);

  const digits = useMemo(() => {
    const sanitized = value.replace(/\D/g, '').slice(0, length);
    return Array.from({ length }, (_, index) => sanitized[index] ?? '');
  }, [length, value]);

  function updateAt(index: number, nextChar: string) {
    const nextDigits = [...digits];
    nextDigits[index] = nextChar;
    onChange(nextDigits.join(''));
  }

  function handleChange(index: number, rawValue: string) {
    const sanitized = rawValue.replace(/\D/g, '');
    if (!sanitized) {
      updateAt(index, '');
      return;
    }

    const nextDigits = [...digits];
    for (let offset = 0; offset < sanitized.length && index + offset < length; offset += 1) {
      nextDigits[index + offset] = sanitized[offset]!;
    }
    onChange(nextDigits.join(''));

    const nextFocusIndex = Math.min(index + sanitized.length, length - 1);
    inputsRef.current[nextFocusIndex]?.focus();
    inputsRef.current[nextFocusIndex]?.select();
  }

  function handleKeyDown(index: number, key: string) {
    if (key === 'Backspace' && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
      inputsRef.current[index - 1]?.select();
    }
    if (key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
      inputsRef.current[index - 1]?.select();
    }
    if (key === 'ArrowRight' && index < length - 1) {
      inputsRef.current[index + 1]?.focus();
      inputsRef.current[index + 1]?.select();
    }
  }

  function handlePaste(text: string) {
    const sanitized = text.replace(/\D/g, '').slice(0, length);
    if (!sanitized) return;
    onChange(sanitized);
    const focusIndex = Math.min(sanitized.length, length - 1);
    inputsRef.current[focusIndex]?.focus();
    inputsRef.current[focusIndex]?.select();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2 sm:gap-3">
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(node) => {
              inputsRef.current[index] = node;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={1}
            value={digit}
            disabled={disabled}
            onChange={(e) => handleChange(index, e.target.value)}
            onKeyDown={(e) => handleKeyDown(index, e.key)}
            onPaste={(e) => {
              e.preventDefault();
              handlePaste(e.clipboardData.getData('text'));
            }}
            onFocus={(e) => e.target.select()}
            className="h-14 w-12 rounded-2xl border border-border bg-white text-center text-xl font-semibold tracking-[0.08em] text-text-heading shadow-[0_10px_24px_rgba(8,31,72,0.08)] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60 sm:h-16 sm:w-14 sm:text-2xl"
          />
        ))}
      </div>
      <p className="text-xs text-text-muted">
        Mailinize gelen 6 haneli kodu girin.
      </p>
    </div>
  );
}
