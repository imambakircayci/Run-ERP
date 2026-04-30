'use client';

import { useMemo, useId } from 'react';
import { CalendarDays, FileStack } from 'lucide-react';
import { cn } from '@/utils/cn';
import { currentCalendarYear, extractFiscalYearFromDocumentNo } from '@/features/procurement/procurementBelgeFiscalUtil';

type ProcurementBelgeFiscalBlockProps = {
  belgeValue: string;
  /** Yeni / henüz numarasız kayıt — placeholder farkı */
  isUnassigned: boolean;
  /** `sidebar`: sağ sütun / özet üstü, kompakt. `page`: nadir tam genişlik. */
  layout?: 'sidebar' | 'page';
  className?: string;
};

const shell = cn(
  'w-full min-w-0 overflow-hidden rounded-2xl border border-[var(--pr-line)]/90',
  'bg-gradient-to-b from-white via-white to-[var(--pr-paper)]/55',
  'shadow-[var(--pr-shadow-sm)] ring-1 ring-slate-900/[0.04]',
);

const inpReadonly = cn(
  'm-0 w-full min-w-0 cursor-default border-0 bg-transparent p-0 pr-mono text-[0.8125rem] font-semibold',
  'leading-snug text-[var(--pr-ink)] shadow-none outline-none',
  'focus:ring-0 read-only:opacity-100',
);

const microLabel = 'mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--pr-ink-4)]';

type BelgeReadonlyFieldProps = {
  id: string;
  name: string;
  value: string;
  isUnassigned: boolean;
  'aria-label'?: string;
};

function BelgeReadonlyField(p: BelgeReadonlyFieldProps) {
  const { id, name, value, isUnassigned, 'aria-label': ariaLabel = 'Belge numarası' } = p;
  const has = Boolean(String(value).trim());
  const a11yLabel = !has && isUnassigned ? 'Belge numarası; kayıtla atanacak' : has ? `${ariaLabel}: ${String(value).trim()}` : ariaLabel;
  return (
    <div>
      <p className={microLabel}>Belge no</p>
      <div
        className={cn(
          'relative rounded-xl bg-gradient-to-br from-[var(--pr-blue-bg)]/50 via-white to-white p-px',
          'shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] ring-1 ring-[var(--pr-blue)]/10',
        )}
      >
        <div
          className="flex min-h-[2.625rem] items-center rounded-[11px] bg-white/95 px-3 py-2.5"
          title={has ? String(value) : undefined}
        >
          <input
            id={id}
            name={name}
            type="text"
            readOnly
            tabIndex={-1}
            className={cn(inpReadonly, !has && 'text-[var(--pr-ink-4)]')}
            value={value}
            placeholder=""
            aria-label={a11yLabel}
          />
        </div>
        <div
          className="pointer-events-none absolute inset-x-3 bottom-0 h-px bg-gradient-to-r from-transparent via-[var(--pr-blue)]/20 to-transparent"
          aria-hidden
        />
      </div>
    </div>
  );
}

function BlockHeader() {
  return (
    <div className="flex items-center gap-2.5 border-b border-[var(--pr-line)]/70 bg-gradient-to-r from-[var(--pr-blue-bg)]/45 via-white to-slate-50/25 px-3 py-2.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--pr-blue)] to-[var(--pr-blue-dk)] text-white shadow-sm">
        <FileStack className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[0.7rem] font-semibold leading-tight text-[var(--pr-ink)]">Belge & mali yıl</p>
        <p className="mt-0.5 line-clamp-1 text-[10px] font-medium text-[var(--pr-ink-3)]">Sistem numarası · mali dönem</p>
      </div>
    </div>
  );
}

/**
 * Satınalma ekranları: read-only belge + mali yıl (belge no’dan yıl varsa mali yılda; yoksa takvim yılı).
 */
export function ProcurementBelgeFiscalBlock({
  belgeValue,
  isUnassigned,
  layout = 'sidebar',
  className,
}: ProcurementBelgeFiscalBlockProps) {
  const uid = useId();
  const idBelge = `pr-bf-belge-${uid}`;
  const idFiscalHidden = `pr-bf-fiscal-${uid}`;

  const fiscalYear = useMemo(
    () => extractFiscalYearFromDocumentNo(belgeValue) ?? currentCalendarYear(),
    [belgeValue],
  );

  if (layout === 'page') {
    return (
      <div className={cn('mb-3 w-full max-w-2xl', className)}>
        <div className={shell}>
          <div className="flex items-start gap-3 border-b border-[var(--pr-line)]/80 bg-gradient-to-r from-[var(--pr-blue-bg)]/55 via-white to-amber-50/[0.12] px-3 py-2.5 sm:px-4 sm:py-3.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--pr-blue)] to-[var(--pr-blue-dk)] text-white shadow-sm ring-2 ring-white/70">
              <FileStack className="h-4 w-4" strokeWidth={2.25} aria-hidden />
            </div>
            <div className="min-w-0 pt-0.5">
              <h3 className="text-[0.85rem] font-semibold leading-tight text-[var(--pr-ink)]">Belge & mali yıl</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--pr-ink-3)]">
                Sistem atadığı belge numarası ve mali yıl; kayıt anında netleşir.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-3 px-3 py-3.5 sm:px-4 min-[500px]:flex-row min-[500px]:items-end min-[500px]:gap-5">
            <div className="min-w-0 flex-1">
              <BelgeReadonlyField
                id={`${idBelge}-page`}
                name="pr-bf-belge"
                value={belgeValue}
                isUnassigned={isUnassigned}
              />
            </div>
            <div className="shrink-0 min-[500px]:w-[7.5rem]">
              <p className={microLabel}>Mali yıl</p>
              <div
                className={cn(
                  'flex min-h-[2.625rem] items-center justify-center gap-2 rounded-xl',
                  'border border-[var(--pr-line)]/80 bg-gradient-to-b from-slate-50/95 to-white',
                  'px-3 py-2 shadow-sm ring-1 ring-slate-900/[0.04]',
                )}
                title="Mali yıl, belge numarasından veya takvim yılından türetilir"
              >
                <CalendarDays className="h-4 w-4 shrink-0 text-[var(--pr-blue)]" strokeWidth={2} aria-hidden />
                <span className="pr-mono text-lg font-bold tabular-nums text-[var(--pr-ink)]">{fiscalYear}</span>
              </div>
              <input type="hidden" name="pr-bf-fiscal" value={String(fiscalYear)} id={idFiscalHidden} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className={shell}>
        <BlockHeader />

        <div className="space-y-3 p-3">
          <BelgeReadonlyField
            id={`${idBelge}-side`}
            name="pr-bf-belge"
            value={belgeValue}
            isUnassigned={isUnassigned}
          />

          <div
            className={cn(
              'flex min-h-[3.25rem] items-center justify-between gap-2 rounded-xl border border-[var(--pr-line)]/65',
              'bg-gradient-to-r from-slate-50/50 via-white to-[var(--pr-blue-bg)]/20 px-2.5 py-2',
            )}
            title="Mali yıl, belge numarasından veya takvim yılından türetilir"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-slate-900/[0.05]">
                <CalendarDays className="h-4 w-4 text-[var(--pr-blue)]" strokeWidth={2} aria-hidden />
              </div>
              <p className="text-[9px] font-bold uppercase leading-none tracking-[0.2em] text-[var(--pr-ink-3)]">Mali yıl</p>
            </div>
            <div
              className="flex min-w-[4rem] items-center justify-center rounded-xl bg-gradient-to-b from-white to-slate-50/95 px-3.5 py-1.5 shadow-sm ring-1 ring-[var(--pr-blue)]/8"
              aria-label={`Mali yıl ${fiscalYear}`}
            >
              <span className="pr-mono text-base font-extrabold tabular-nums text-[var(--pr-blue-dk)]">{fiscalYear}</span>
            </div>
          </div>

          <input type="hidden" name="pr-bf-fiscal" value={String(fiscalYear)} id={`${idFiscalHidden}-side`} />
        </div>
      </div>
    </div>
  );
}
