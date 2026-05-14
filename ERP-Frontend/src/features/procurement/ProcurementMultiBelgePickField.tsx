'use client';

import type { ReactNode } from 'react';
import { Check, ListChecks, Search, X } from 'lucide-react';
import { cn } from '@/utils/cn';

export type ProcurementMultiBelgeChip = {
  id: string;
  primary: string;
  secondary?: string;
};

export type ProcurementMultiBelgePickTriggerProps = {
  label: ReactNode;
  pickerDisabled?: boolean;
  disabledHint?: ReactNode;
  onOpenPicker: () => void;
  buttonTitle: string;
  buttonSubtitle: string;
  badgeLabelShort?: string;
  chips?: ProcurementMultiBelgeChip[];
  onRemoveChip?: (id: string) => void;
  removeDisabled?: boolean;
  footerHelp?: ReactNode;
  /** Satın alma siparişi gibi sıkışık üst şeritler için bilgi şeridi + buton küçültme. */
  density?: 'comfortable' | 'compact' | 'minimal';
  /**
   * `beside`: tetikleyici solda dar sütunda; seçilen belgeler listesi sağda (lg+).
   * Dar ekranda dikey stack korunur.
   */
  chipPlacement?: 'below' | 'beside';
};

/**
 * Satınalma faturası ekranındaki «çoklu MAK» alanı ile aynı görsel yapı: bilgi bandı, geniş tetikleyici, seçilen rozetler.
 */
export function ProcurementMultiBelgePickTrigger({
  label,
  pickerDisabled,
  disabledHint,
  onOpenPicker,
  buttonTitle,
  buttonSubtitle,
  badgeLabelShort = 'Seç',
  chips = [],
  onRemoveChip,
  removeDisabled,
  footerHelp,
  density = 'comfortable',
  chipPlacement = 'below',
}: ProcurementMultiBelgePickTriggerProps) {
  const isMinimal = density === 'minimal';
  const isCompactBand = density === 'compact' || isMinimal;
  const beside = chipPlacement === 'beside';

  const chipMaxHeight = beside
    ? isMinimal
      ? 'max-h-[min(42vh,13rem)] rounded-lg border-slate-200/90 shadow-none'
      : density === 'compact'
        ? 'max-h-[min(44vh,15rem)] rounded-lg shadow-none'
        : 'max-h-[min(48vh,17rem)]'
    : isMinimal
      ? 'max-h-[6rem] rounded-lg border-slate-200/90 shadow-none'
      : density === 'compact'
        ? 'max-h-[min(30vh,10.5rem)] rounded-lg shadow-none'
        : 'max-h-[min(34vh,13rem)]';

  const chipPanel =
    chips.length > 0 ? (
      <div
        className={cn(
          'flex flex-col overflow-hidden rounded-xl border border-[var(--pr-line)] bg-white shadow-sm',
          beside ? 'mt-0 min-h-0 w-full lg:mt-0' : 'mt-2',
          chipMaxHeight,
        )}
      >
        <div
          className={cn(
            'flex shrink-0 items-center justify-between gap-2 border-b border-[var(--pr-line)]/80 bg-[var(--pr-paper)]',
            isMinimal ? 'px-2 py-0.5' : density === 'compact' ? 'px-2 py-1' : 'px-2.5 py-1.5',
          )}
        >
          <div
            className={cn(
              'font-bold uppercase tracking-wide text-[var(--pr-ink-3)]',
              isMinimal ? 'text-[9px]' : density === 'compact' ? 'text-[10px]' : 'text-[11px]',
            )}
          >
            Seçilen belgeler
          </div>
          <div
            className={cn(
              'rounded-full bg-sky-100 font-bold text-sky-900',
              isMinimal ? 'px-1 py-0.5 text-[9px]' : density === 'compact' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
            )}
          >
            {chips.length}
          </div>
        </div>
        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto overscroll-contain',
            isMinimal ? 'p-1' : density === 'compact' ? 'p-1.5' : 'p-2',
          )}
        >
          <div className={cn('space-y-1.5', (isMinimal || density === 'compact') && 'space-y-1')}>
            {chips.map((c, idx) => (
              <div
                key={c.id}
                className={cn(
                  'flex min-w-0 items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50/70 text-sky-950',
                  isMinimal
                    ? 'px-1.5 py-0.5 text-[10px]'
                    : density === 'compact'
                      ? 'px-2 py-1 text-[10px]'
                      : 'px-2.5 py-1.5 text-[11px]',
                )}
                title={c.secondary}
              >
                <div className="min-w-0">
                  <div
                    className={cn(
                      'flex items-center gap-1.5 font-bold',
                      (isMinimal || density === 'compact') && 'gap-1',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center justify-center rounded-full bg-sky-600 text-white',
                        isMinimal
                          ? 'h-3 w-3 text-[7px]'
                          : density === 'compact'
                            ? 'h-3.5 w-3.5 text-[8px]'
                            : 'h-4 w-4 text-[9px]',
                      )}
                    >
                      {idx + 1}
                    </span>
                    <span className="pr-mono truncate">{c.primary}</span>
                  </div>
                  {c.secondary && !isMinimal ? (
                    <div
                      className={cn(
                        'truncate font-medium text-sky-800',
                        density === 'compact' ? 'mt-0.5 text-[9px]' : 'mt-0.5 text-[10px]',
                      )}
                    >
                      {c.secondary}
                    </div>
                  ) : null}
                </div>
                {onRemoveChip && !removeDisabled ? (
                  <button
                    type="button"
                    className={cn(
                      'shrink-0 rounded-md border border-sky-200 bg-white font-bold text-sky-800 hover:border-sky-300 hover:bg-sky-50',
                      isMinimal ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-1 text-[10px]',
                    )}
                    onClick={() => onRemoveChip(c.id)}
                    aria-label={`${c.primary} seçimini kaldır`}
                  >
                    Kaldır
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    ) : null;

  const labelEl = (
    <label className={cn('pr-field-label flex items-center gap-1', isCompactBand && 'mb-1 text-[11px]')}>{label}</label>
  );

  const infoBandEl =
    density === 'comfortable' ? (
      <div className="mb-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2 text-[11px] leading-relaxed text-sky-950">
        <span className="font-bold">Çoklu seçim ekranı.</span>{' '}
        Butona basın, açılan listede belgeleri işaretleyin ve tek seferde uygulayın.
      </div>
    ) : density === 'compact' ? (
      <div className="mb-1.5 rounded-lg border border-sky-200/90 bg-sky-50/70 px-2.5 py-1.5 text-[10px] leading-snug text-sky-950">
        <span className="font-semibold">Liste modali.</span> İşaretleyip uygulayın.
      </div>
    ) : null;

  const disabledHintEl =
    disabledHint && pickerDisabled ? (
      <p className={cn('text-[11px] text-[var(--pr-ink-3)]', isCompactBand ? 'mb-1.5' : 'mb-2')}>{disabledHint}</p>
    ) : null;

  const pickButtonEl = (
    <button
      type="button"
      className={cn(
        'flex w-full items-center justify-between rounded-xl border px-3 text-left shadow-sm transition',
        isCompactBand ? 'h-9 rounded-lg px-2.5 text-[13px]' : 'h-11 text-sm',
        pickerDisabled
          ? 'cursor-not-allowed border-[var(--pr-line)] bg-[var(--pr-paper)] text-[var(--pr-ink-3)]'
          : 'border-sky-300 bg-white text-[var(--pr-ink)] hover:border-sky-500 hover:bg-sky-50',
      )}
      onClick={onOpenPicker}
      disabled={pickerDisabled}
      aria-label="Çoklu belge seçimi aç"
    >
      <span className="min-w-0 pr-2">
        <span className={cn('block truncate font-bold', isCompactBand && 'font-semibold')}>{buttonTitle}</span>
        <span
          className={cn(
            'block truncate text-[var(--pr-ink-3)]',
            isCompactBand ? 'text-[10px] leading-tight' : 'text-[11px]',
          )}
        >
          {buttonSubtitle}
        </span>
      </span>
      <span
        className={cn(
          'ml-auto inline-flex shrink-0 items-center rounded-lg bg-sky-600 font-bold text-white',
          isCompactBand ? 'gap-1 px-2 py-1 text-[10px]' : 'gap-1.5 px-2.5 py-1.5 text-xs',
        )}
      >
        <ListChecks className={isCompactBand ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden />
        {badgeLabelShort}
      </span>
    </button>
  );

  const pickerStack = (
    <>
      {labelEl}
      {infoBandEl}
      {disabledHintEl}
      {pickButtonEl}
    </>
  );

  return (
    <div className={cn('pr-invoice-field min-w-0', !beside && isCompactBand && 'flex flex-col')}>
      {beside ? (
        <>
          {labelEl}
          {infoBandEl}
          {disabledHintEl}
          <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:items-start lg:gap-x-4 lg:gap-y-0">
            <div className="min-w-0">{pickButtonEl}</div>
            {chipPanel ? <div className="min-h-0 min-w-0">{chipPanel}</div> : null}
          </div>
        </>
      ) : (
        <>
          {pickerStack}
          {chipPanel}
        </>
      )}
      {footerHelp ? (
        <div
          className={cn(
            'pr-invoice-field-help leading-snug text-[var(--pr-ink-3)]',
            isCompactBand ? 'mt-1 text-[10px]' : 'mt-1 text-[11px]',
          )}
        >
          {footerHelp}
        </div>
      ) : null}
    </div>
  );
}

export type ProcurementMultiBelgePickModalShellProps = {
  open: boolean;
  onClose: () => void;
  eyebrow: string;
  title: string;
  description: string;
  searchPlaceholder: string;
  searchValue: string;
  onSearchChange: (v: string) => void;
  draftCount: number;
  onClearDraft: () => void;
  scopeHint?: ReactNode;
  footerHint: string;
  applyLabel: string;
  onApply: () => void | Promise<void>;
  applyDisabled: boolean;
  children: ReactNode;
};

/**
 * MAK çoklu seçim modalının iskelesi: degrade başlık, arama şeridi, `bg-slate-50/70` liste alanı, alt çubuk butonları.
 */
export function ProcurementMultiBelgePickModalShell({
  open,
  onClose,
  eyebrow,
  title,
  description,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  draftCount,
  onClearDraft,
  scopeHint,
  footerHint,
  applyLabel,
  onApply,
  applyDisabled,
  children,
}: ProcurementMultiBelgePickModalShellProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
      <div className="flex max-h-[88vh] min-h-0 w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-sky-50 to-white px-4 py-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wide text-sky-700">{eyebrow}</div>
            <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">{title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--pr-ink-3)]">{description}</p>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-800"
            onClick={onClose}
            aria-label="Çoklu seçim penceresini kapat"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                type="text"
                value={searchValue}
                onChange={(e) => onSearchChange(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none ring-sky-500/15 transition focus:border-sky-400 focus:ring-4"
                placeholder={searchPlaceholder}
                autoFocus
              />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="rounded-full bg-sky-100 px-3 py-1.5 text-xs font-bold text-sky-900">{draftCount} seçildi</span>
              {draftCount > 0 ? (
                <button
                  type="button"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  onClick={onClearDraft}
                >
                  Temizle
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50/70 p-3">
          {scopeHint ? (
            <div className="mb-3 text-[11px] font-medium leading-relaxed text-[var(--pr-ink-3)]">{scopeHint}</div>
          ) : null}
          {children}
        </div>
        <div className="flex shrink-0 flex-col gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-[var(--pr-ink-3)]">{footerHint}</div>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
              onClick={onClose}
            >
              Vazgeç
            </button>
            <button
              type="button"
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
              onClick={() => void onApply()}
              disabled={applyDisabled}
            >
              {applyLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export type ProcurementMultiPickToggleRowProps = {
  selected: boolean;
  onToggle: () => void;
  primaryLeft: ReactNode;
  badges?: ReactNode;
  tertiary: ReactNode;
};

/** Fatura ekranındaki MAK kart satırı görünümü (checkbox kutusu yerine sol kare işaretli). */
export function ProcurementMultiPickToggleRow({
  selected,
  onToggle,
  primaryLeft,
  badges,
  tertiary,
}: ProcurementMultiPickToggleRowProps) {
  return (
    <button
      type="button"
      className={cn(
        'flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left shadow-sm transition',
        selected ? 'border-sky-400 bg-sky-50 ring-2 ring-sky-500/15' : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/60',
      )}
      onClick={onToggle}
      aria-pressed={selected}
    >
      <span
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-white',
          selected ? 'border-sky-600 bg-sky-600' : 'border-slate-300 bg-white',
        )}
        aria-hidden
      >
        {selected ? <Check className="h-4 w-4" strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {primaryLeft}
          {badges}
        </span>
        <span className="mt-1 block truncate text-xs text-[var(--pr-ink-3)]">{tertiary}</span>
      </span>
      <span className={cn('shrink-0 text-xs font-bold', selected ? 'text-sky-700' : 'text-slate-400')}>
        {selected ? 'Seçildi' : 'Seç'}
      </span>
    </button>
  );
}
