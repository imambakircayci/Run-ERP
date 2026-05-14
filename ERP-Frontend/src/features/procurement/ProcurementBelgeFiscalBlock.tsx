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

const inpReadonly = cn(
  'm-0 w-full min-w-0 cursor-default border-0 bg-transparent p-0 pr-mono text-[0.8125rem] font-semibold',
  'leading-snug text-[var(--pr-ink)] shadow-none outline-none',
  'focus:ring-0 read-only:opacity-100',
);

const microLabel = 'mb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--pr-ink-4)]';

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
      <div className="pr-bf-inp-ro" title={has ? String(value) : undefined}>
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
    </div>
  );
}

function BlockHeader({ layout }: { layout: 'sidebar' | 'page' }) {
  if (layout === 'page') {
    return (
      <div className={cn('pr-bf-shell-hd pr-bf-shell-hd-page gap-3 px-3 py-2.5 sm:px-4 sm:py-3')}>
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--pr-blue)] to-[var(--pr-blue-dk)] text-white shadow-sm ring-2 ring-white/70">
          <FileStack className="h-4 w-4" strokeWidth={2.25} aria-hidden />
        </div>
        <div className="min-w-0 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[0.85rem] font-semibold leading-tight text-[var(--pr-ink)]">Belge & mali yıl</h3>
            <span className="rounded-full border border-sky-200/90 bg-sky-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-900">
              Özet
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--pr-ink-3)]">
            Sistem atadığı numara ve mali yıl; kayıt anında netleşir.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="pr-bf-shell-hd">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--pr-blue)] to-[var(--pr-blue-dk)] text-white shadow-sm">
        <FileStack className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[0.7rem] font-semibold leading-tight text-[var(--pr-ink)]">Belge & mali yıl</p>
        <p className="mt-0.5 line-clamp-1 text-[10px] font-medium text-[var(--pr-ink-3)]">Sistem numarası · mali dönem</p>
      </div>
      <span className="hidden rounded-full border border-sky-200/90 bg-sky-50/95 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-900 sm:inline-block">
        Özet
      </span>
    </div>
  );
}

function FiscalYearBox({
  fiscalYear,
  hiddenId,
  compact,
}: {
  fiscalYear: number;
  hiddenId: string;
  compact: boolean;
}) {
  return (
    <div>
      <p className={microLabel}>Mali yıl</p>
      {compact ? (
        <div
          className="flex items-center justify-between gap-2"
          title="Mali yıl, belge numarasından veya takvim yılından türetilir"
        >
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-slate-900/[0.05]">
              <CalendarDays className="h-4 w-4 text-[var(--pr-blue)]" strokeWidth={2} aria-hidden />
            </div>
          </div>
          <div className="pr-bf-fiscal-pill" aria-label={`Mali yıl ${fiscalYear}`}>
            <span className="pr-mono text-base font-extrabold tabular-nums text-[var(--pr-blue-dk)]">{fiscalYear}</span>
          </div>
        </div>
      ) : (
        <div
          className="flex min-h-[2.625rem] items-center justify-center gap-2.5"
          title="Mali yıl, belge numarasından veya takvim yılından türetilir"
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-[var(--pr-blue)]" strokeWidth={2} aria-hidden />
          <span className="pr-mono text-xl font-bold tabular-nums text-[var(--pr-ink)]">{fiscalYear}</span>
        </div>
      )}
      <input type="hidden" name="pr-bf-fiscal" value={String(fiscalYear)} id={hiddenId} />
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
        <div className="pr-bf-shell w-full min-w-0 overflow-hidden">
          <BlockHeader layout="page" />
          <div className="flex flex-col gap-3 px-3 py-3.5 sm:px-4 min-[500px]:flex-row min-[500px]:items-stretch min-[500px]:gap-4">
            <div className="pr-bf-kutu min-w-0 flex-1">
              <BelgeReadonlyField
                id={`${idBelge}-page`}
                name="pr-bf-belge"
                value={belgeValue}
                isUnassigned={isUnassigned}
              />
            </div>
            <div className="pr-bf-kutu w-full shrink-0 min-[500px]:w-[9rem]">
              <FiscalYearBox fiscalYear={fiscalYear} hiddenId={idFiscalHidden} compact={false} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('w-full min-w-0', className)}>
      <div className="pr-bf-shell w-full min-w-0 overflow-hidden">
        <BlockHeader layout="sidebar" />

        <div className="space-y-2.5 p-3 sm:p-3.5">
          <div className="pr-bf-kutu">
            <BelgeReadonlyField id={`${idBelge}-side`} name="pr-bf-belge" value={belgeValue} isUnassigned={isUnassigned} />
          </div>

          <div className="pr-bf-kutu">
            <FiscalYearBox fiscalYear={fiscalYear} hiddenId={`${idFiscalHidden}-side`} compact />
          </div>
        </div>
      </div>
    </div>
  );
}
